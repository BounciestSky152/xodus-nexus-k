import net from 'node:net';
import { credentialEnvironment, credentialStore } from './credential-store.js';
import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import {
  BusConnection, DBusError, MessageStream, MessageType, NO_REPLY_EXPECTED, Variant, busSocketPath, encodeMessage, unixPathAddress,
  type DBusMessage, type DBusValue,
} from './dbus-wire.js';

/**
 * KeePassXC remembers "Allow All & Future" per D-Bus connection, and every Xodus command is a new
 * process with a new connection, so each one asked again. The relay is a private bus that only
 * Nexus K's own Xodus processes are pointed at. It answers as the Secret Service and passes their
 * requests to the real keyring over one long-lived connection, so one approval lasts until Nexus K
 * quits. It only relays Xodus's own entries (attribute `service` = "Xodus Service"); every other
 * entry in the keyring stays out of reach.
 */

const BUS = 'org.freedesktop.DBus';
const SECRETS = 'org.freedesktop.secrets';
const RELAY_NAME = ':1.0';
const SERVICE_PATH = '/org/freedesktop/secrets';
const SERVICE = 'org.freedesktop.Secret.Service';
const COLLECTION = 'org.freedesktop.Secret.Collection';
const ITEM = 'org.freedesktop.Secret.Item';
const SESSION = 'org.freedesktop.Secret.Session';
const PROMPT = 'org.freedesktop.Secret.Prompt';
const PROPERTIES = 'org.freedesktop.DBus.Properties';
const XODUS_SERVICE = 'Xodus Service';
const DH = 'dh-ietf1024-sha256-aes128-cbc-pkcs7';
const ACTIVATABLE = new Set([SECRETS, 'org.kde.secretservicecompat']);
const COLLECTION_PATH = /^\/org\/freedesktop\/secrets\/(?:collection|aliases)\/[A-Za-z0-9_]+$/;
const MAX_PEERS = 64;
const MAX_ITEMS = 4096;

/** RFC 2409's 1024-bit MODP group, the one the Secret Service specification names. */
const PRIME = BigInt('0xFFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD129024E088A67CC74020BBEA63B139B22514A08798E3404DDEF9519B3CD3A431B302B0A6DF25F14374FE1356D6D51C245E485B576625E7EC6F44C42E9A637ED6B0BFF5CB6F406B7EDEE386BFB5A899FA5AE9F24117C4B1FE649286651ECE65381FFFFFFFFFFFFFFFF');

function modPow(base: bigint, exponent: bigint, modulus: bigint): bigint {
  let result = 1n;
  base %= modulus;
  while (exponent > 0n) {
    if (exponent & 1n) result = (result * base) % modulus;
    exponent >>= 1n;
    base = (base * base) % modulus;
  }
  return result;
}
const bigFrom = (bytes: Buffer) => BigInt(`0x${bytes.toString('hex') || '0'}`);
const bytesFrom = (value: bigint) => Buffer.from(value.toString(16).padStart(256, '0'), 'hex');

/** The server half of `dh-ietf1024-sha256-aes128-cbc-pkcs7`: our public key and the shared AES key. */
export function dhServerKey(clientPublic: Buffer, privateBytes = randomBytes(128)): { serverPublic: Buffer; key: Buffer } {
  const peer = bigFrom(clientPublic);
  if (clientPublic.length > 128 || peer <= 1n || peer >= PRIME - 1n) throw new DBusError('org.freedesktop.DBus.Error.InvalidArgs', 'Invalid session key.');
  const secret = (bigFrom(privateBytes) % (PRIME - 3n)) + 2n;
  const shared = bytesFrom(modPow(peer, secret, PRIME));
  // HKDF-SHA256 without salt or info, 16 bytes: one HMAC to extract, one to expand.
  const prk = createHmac('sha256', Buffer.alloc(32)).update(shared).digest();
  return { serverPublic: bytesFrom(modPow(2n, secret, PRIME)), key: createHmac('sha256', prk).update(Buffer.from([1])).digest().subarray(0, 16) };
}

interface ClientSession { path: string; key?: Buffer }
type Answer = { signature?: string; body?: DBusValue[] };
const denied = (message = 'Nexus K relays only Xodus keyring entries.') => new DBusError('org.freedesktop.DBus.Error.AccessDenied', message);
const invalid = () => new DBusError('org.freedesktop.DBus.Error.InvalidArgs', 'Unexpected arguments.');

function isXodus(attributes: DBusValue): boolean {
  return Array.isArray(attributes) && attributes.some(pair => Array.isArray(pair) && pair[0] === 'service' && pair[1] === XODUS_SERVICE);
}

class RelayPeer {
  readonly sessions = new Map<string, ClientSession>();
  private readonly stream = new MessageStream();
  private stage: 'greeting' | 'auth' | 'messages' = 'greeting';
  private authenticated = false;
  private text = '';
  private serial = 0;
  closed = false;

  constructor(readonly name: string, private readonly socket: net.Socket, private readonly relay: KeyringRelay, private readonly uid: number) {
    socket.on('data', chunk => this.receive(chunk));
    socket.on('close', () => this.close());
    socket.on('error', () => this.close());
  }

  session(sessionPath: DBusValue): ClientSession {
    const session = typeof sessionPath === 'string' ? this.sessions.get(sessionPath) : undefined;
    if (!session) throw new DBusError('org.freedesktop.Secret.Error.NoSession', 'The session does not exist.');
    return session;
  }

  send(message: Omit<DBusMessage, 'serial'>): void {
    if (this.closed) return;
    this.serial = this.serial >= 0xfffffff0 ? 1 : this.serial + 1;
    try { this.socket.write(encodeMessage({ ...message, serial: this.serial, destination: this.name })); } catch { this.close(); }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.socket.destroy();
    this.relay.forget(this);
  }

  private receive(chunk: Buffer): void {
    if (this.stage !== 'messages') {
      this.text += chunk.toString('latin1');
      if (this.text.length > 16_384) { this.close(); return; }
      if (this.stage === 'greeting') {
        if (this.text[0] !== '\0') { this.close(); return; }
        this.text = this.text.slice(1);
        this.stage = 'auth';
      }
      let end: number;
      while (!this.ready() && (end = this.text.indexOf('\r\n')) >= 0) {
        const line = this.text.slice(0, end);
        this.text = this.text.slice(end + 2);
        this.authenticate(line);
      }
      if (!this.ready() || !this.text) return;
      chunk = Buffer.from(this.text, 'latin1');
      this.text = '';
    }
    let messages: DBusMessage[];
    try { messages = this.stream.push(chunk); } catch { this.close(); return; }
    for (const message of messages) {
      if (message.type === MessageType.Call) void this.relay.dispatch(this, message);
    }
  }

  private ready(): boolean { return this.stage === 'messages'; }

  /** SASL: EXTERNAL only. The socket lives in a directory only this user can open. */
  private authenticate(line: string): void {
    const write = (reply: string) => this.socket.write(`${reply}\r\n`, 'latin1');
    const [command, mechanism, response] = line.split(' ');
    if (command === 'AUTH' && mechanism === 'EXTERNAL') {
      if (response === undefined) { write('DATA'); return; }
      this.accept(response, write);
    } else if (command === 'DATA') this.accept(mechanism ?? '', write);
    else if (command === 'NEGOTIATE_UNIX_FD') write('ERROR "File descriptors are not supported."');
    else if (command === 'BEGIN' && this.authenticated) this.stage = 'messages';
    else if (command === 'BEGIN' || command === 'AUTH' || command === 'CANCEL' || command === 'ERROR') write('REJECTED EXTERNAL');
    else write('ERROR "Unknown command."');
  }

  private accept(hex: string, write: (reply: string) => void): void {
    const claimed = hex ? Buffer.from(hex, 'hex').toString('latin1') : String(this.uid);
    if (claimed !== String(this.uid)) { write('REJECTED EXTERNAL'); return; }
    this.authenticated = true;
    write(`OK ${this.relay.guid}`);
  }
}

export class KeyringRelay {
  readonly guid = randomBytes(16).toString('hex');
  readonly address: string;
  closed = false;
  private readonly peers = new Set<RelayPeer>();
  private readonly items = new Set<string>();
  private readonly prompts = new Map<string, { peer: RelayPeer; creates: boolean }>();
  private bus?: Promise<BusConnection>;
  private realSession?: Promise<string>;
  private nextPeer = 1;
  private nextSession = 1;

  private constructor(
    private readonly server: net.Server,
    readonly socketPath: string,
    private readonly realSocket: string,
    /** The desktop bus address, handed back to games so they never see the relay. */
    readonly realAddress: string,
    private readonly uid: number,
    connection: BusConnection,
  ) {
    this.address = unixPathAddress(socketPath);
    this.adopt(connection);
    server.on('connection', socket => this.accept(socket));
  }

  /**
   * Starts the relay. Resolves undefined when there is no reachable session bus (or no Unix user),
   * in which case Xodus keeps talking to the keyring directly, exactly as before.
   */
  static async start(options: { env?: NodeJS.ProcessEnv; directory?: string; uid?: number; log?: (line: string) => void } = {}): Promise<KeyringRelay | undefined> {
    const env = options.env ?? process.env, uid = options.uid ?? process.getuid?.();
    if (env.XODUS_NEXUS_KEYRING_RELAY === '0') { options.log?.('Keyring relay is off (XODUS_NEXUS_KEYRING_RELAY=0).'); return undefined; }
    const runtime = env.XDG_RUNTIME_DIR;
    const realAddress = env.DBUS_SESSION_BUS_ADDRESS || (runtime ? unixPathAddress(path.join(runtime, 'bus')) : '');
    const realSocket = busSocketPath(realAddress, runtime);
    if (uid === undefined || !realSocket) return undefined;
    let connection: BusConnection;
    try { connection = await BusConnection.connect(realSocket, uid); }
    catch (error) { options.log?.(`Keyring relay is off: ${(error as Error).message}`); return undefined; }
    try {
      const directory = await privateDirectory(options.directory ?? (runtime ? path.join(runtime, 'xodus-nexus-k') : undefined), uid);
      const socketPath = path.join(directory, `keyring-${process.pid}.sock`);
      await removeStaleSockets(directory);
      await fs.rm(socketPath, { force: true });
      const server = net.createServer();
      await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(socketPath, () => { server.off('error', reject); resolve(); }); });
      await fs.chmod(socketPath, 0o600);
      return new KeyringRelay(server, socketPath, realSocket, realAddress, uid, connection);
    } catch (error) {
      connection.close();
      options.log?.(`Keyring relay is off: ${(error as Error).message}`);
      return undefined;
    }
  }

  /** The environment for an Xodus process: the relay as its session bus, the real one remembered. */
  environment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
    return { ...env, DBUS_SESSION_BUS_ADDRESS: this.address, XODUS_NEXUS_SESSION_BUS: this.realAddress };
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    for (const peer of [...this.peers]) peer.close();
    this.server.close();
    void this.bus?.then(connection => connection.close(), () => undefined);
    await fs.rm(this.socketPath, { force: true }).catch(() => undefined);
  }

  forget(peer: RelayPeer): void {
    this.peers.delete(peer);
    for (const [prompt, waiter] of this.prompts) if (waiter.peer === peer) this.prompts.delete(prompt);
  }

  async dispatch(peer: RelayPeer, message: DBusMessage): Promise<void> {
    let answer: Answer | DBusError;
    try { answer = await this.answer(peer, message); }
    catch (error) { answer = error instanceof DBusError ? error : new DBusError('org.freedesktop.DBus.Error.Failed', 'The keyring request failed.'); }
    if ((message.flags ?? 0) & NO_REPLY_EXPECTED) return;
    const sender = message.destination === BUS ? BUS : RELAY_NAME;
    if (answer instanceof DBusError) peer.send({ type: MessageType.Error, replySerial: message.serial, sender, errorName: answer.errorName, signature: 's', body: [answer.message] });
    else peer.send({ type: MessageType.Return, replySerial: message.serial, sender, signature: answer.signature ?? '', body: answer.body ?? [] });
  }

  private accept(socket: net.Socket): void {
    if (this.closed || this.peers.size >= MAX_PEERS) { socket.destroy(); return; }
    this.peers.add(new RelayPeer(`:1.${this.nextPeer++}`, socket, this, this.uid));
  }

  private adopt(connection: BusConnection): void {
    this.bus = Promise.resolve(connection);
    connection.onSignal = message => this.signal(message);
    connection.onClose = () => { this.bus = undefined; this.realSession = undefined; };
    void connection.call({ destination: BUS, path: '/org/freedesktop/DBus', interface: BUS, member: 'AddMatch', signature: 's',
      body: [`type='signal',sender='${SECRETS}',interface='${PROMPT}',member='Completed'`] }).catch(() => undefined);
  }

  private connection(): Promise<BusConnection> {
    if (this.closed) return Promise.reject(new DBusError('org.freedesktop.DBus.Error.Disconnected', 'Nexus K is closing.'));
    this.bus ??= BusConnection.connect(this.realSocket, this.uid).then(connection => { this.adopt(connection); return connection; });
    return this.bus.catch(error => { this.bus = undefined; throw error; });
  }

  /** A forwarded call to the real Secret Service; error replies come back as DBusError. */
  private async forward(message: DBusMessage, body = message.body ?? []): Promise<DBusValue[]> {
    const bus = await this.connection();
    const reply = await bus.call({ destination: SECRETS, path: message.path, interface: message.interface, member: message.member, signature: message.signature, body }, 120_000);
    return reply.body ?? [];
  }

  /** Our one plain session with the real keyring. Secrets only travel over the local bus there. */
  private session(): Promise<string> {
    this.realSession ??= this.connection()
      .then(bus => bus.call({ destination: SECRETS, path: SERVICE_PATH, interface: SERVICE, member: 'OpenSession', signature: 'sv', body: ['plain', new Variant('s', '')] }))
      .then(reply => String(reply.body?.[1] ?? ''));
    return this.realSession.catch(error => { this.realSession = undefined; throw error; });
  }

  /** Forwards a call that names our real session, reopening that session once if the keyring dropped it. */
  private async forwardWithSession(message: DBusMessage, body: (session: string) => DBusValue[]): Promise<DBusValue[]> {
    for (let attempt = 0; ; attempt++) {
      const session = await this.session();
      try { return await this.forward(message, body(session)); }
      catch (error) {
        if (attempt || !(error instanceof DBusError) || error.errorName !== 'org.freedesktop.Secret.Error.NoSession') throw error;
        this.realSession = undefined;
      }
    }
  }

  private allow(paths: DBusValue): void {
    if (!Array.isArray(paths)) return;
    for (const item of paths) if (typeof item === 'string' && item !== '/' && this.items.size < MAX_ITEMS) this.items.add(item);
  }

  private watch(peer: RelayPeer, prompt: DBusValue, creates: boolean): void {
    if (typeof prompt === 'string' && prompt !== '/') this.prompts.set(prompt, { peer, creates });
  }

  private signal(message: DBusMessage): void {
    if (message.interface !== PROMPT || message.member !== 'Completed' || !message.path) return;
    const waiter = this.prompts.get(message.path);
    if (!waiter) return;
    this.prompts.delete(message.path);
    const [dismissed, result] = message.body ?? [];
    if (waiter.creates && dismissed === false && result instanceof Variant && result.signature === 'o') this.allow([result.value]);
    waiter.peer.send({ type: MessageType.Signal, sender: RELAY_NAME, path: message.path, interface: PROMPT, member: 'Completed', signature: message.signature, body: message.body });
  }

  private wrap(session: ClientSession, secret: DBusValue): DBusValue[] {
    const [, , value, contentType] = secret as [string, Buffer, Buffer, string];
    if (!Buffer.isBuffer(value) || typeof contentType !== 'string') throw invalid();
    if (!session.key) return [session.path, Buffer.alloc(0), value, contentType];
    const iv = randomBytes(16), cipher = createCipheriv('aes-128-cbc', session.key, iv);
    return [session.path, iv, Buffer.concat([cipher.update(value), cipher.final()]), contentType];
  }

  private unwrap(peer: RelayPeer, secret: DBusValue, realSession: string): DBusValue[] {
    const [sessionPath, parameters, value, contentType] = secret as [string, Buffer, Buffer, string];
    const session = peer.session(sessionPath);
    if (!Buffer.isBuffer(parameters) || !Buffer.isBuffer(value) || typeof contentType !== 'string') throw invalid();
    if (!session.key) return [realSession, Buffer.alloc(0), value, contentType];
    if (parameters.length !== 16) throw invalid();
    try {
      const decipher = createDecipheriv('aes-128-cbc', session.key, parameters);
      return [realSession, Buffer.alloc(0), Buffer.concat([decipher.update(value), decipher.final()]), contentType];
    } catch { throw invalid(); }
  }

  private answer(peer: RelayPeer, message: DBusMessage): Promise<Answer> | Answer {
    if (message.destination === BUS) return this.busMethod(peer, message);
    if (message.destination !== SECRETS && message.destination !== RELAY_NAME) {
      throw new DBusError('org.freedesktop.DBus.Error.ServiceUnknown', `The name ${message.destination ?? '(none)'} is not provided here.`);
    }
    return this.secrets(peer, message);
  }

  /** The few message-bus methods libdbus and Xodus's keyring activation use. */
  private async busMethod(peer: RelayPeer, message: DBusMessage): Promise<Answer> {
    const name = typeof message.body?.[0] === 'string' ? message.body[0] : '';
    const owned = async () => Boolean((await (await this.connection()).call({ destination: BUS, path: '/org/freedesktop/DBus', interface: BUS, member: 'NameHasOwner', signature: 's', body: [SECRETS] })).body?.[0]);
    if (message.interface === 'org.freedesktop.DBus.Peer' && message.member === 'Ping') return {};
    switch (message.member) {
      case 'Hello': return { signature: 's', body: [peer.name] };
      case 'AddMatch': case 'RemoveMatch': return {};
      case 'GetId': return { signature: 's', body: [this.guid] };
      case 'NameHasOwner': return { signature: 'b', body: [name === BUS || name === RELAY_NAME || name === peer.name || (name === SECRETS && await owned())] };
      case 'GetNameOwner':
        if (name === BUS || name === peer.name) return { signature: 's', body: [name] };
        if (name === RELAY_NAME || (name === SECRETS && await owned())) return { signature: 's', body: [RELAY_NAME] };
        throw new DBusError('org.freedesktop.DBus.Error.NameHasNoOwner', `The name ${name} has no owner.`);
      case 'ListNames': return { signature: 'as', body: [[BUS, RELAY_NAME, peer.name, ...(await owned() ? [SECRETS] : [])]] };
      case 'ListActivatableNames': {
        const reply = await (await this.connection()).call({ destination: BUS, path: '/org/freedesktop/DBus', interface: BUS, member: 'ListActivatableNames' });
        const names = Array.isArray(reply.body?.[0]) ? reply.body[0] as DBusValue[] : [];
        return { signature: 'as', body: [names.filter(entry => typeof entry === 'string' && ACTIVATABLE.has(entry))] };
      }
      case 'StartServiceByName': {
        if (!ACTIVATABLE.has(name) || message.signature !== 'su') throw new DBusError('org.freedesktop.DBus.Error.ServiceUnknown', `Nexus K does not start ${name}.`);
        const reply = await (await this.connection()).call({ destination: BUS, path: '/org/freedesktop/DBus', interface: BUS, member: 'StartServiceByName', signature: 'su', body: message.body ?? [] }, 30_000);
        return { signature: 'u', body: reply.body ?? [1] };
      }
      default: throw new DBusError('org.freedesktop.DBus.Error.UnknownMethod', `${message.member} is not available on the keyring relay.`);
    }
  }

  private async secrets(peer: RelayPeer, message: DBusMessage): Promise<Answer> {
    const target = message.path ?? '', body = message.body ?? [], signature = message.signature ?? '';
    const expect = (wanted: string, where?: (target: string) => boolean) => {
      if (signature !== wanted) throw invalid();
      if (where && !where(target)) throw denied();
    };
    const service = (path: string) => path === SERVICE_PATH;
    const collection = (path: string) => COLLECTION_PATH.test(path);
    const item = (path: string) => this.items.has(path);
    const pass = (values: DBusValue[], replySignature: string): Answer => ({ signature: replySignature, body: values });
    switch (`${message.interface}.${message.member}`) {
      case 'org.freedesktop.DBus.Peer.Ping': return {};
      case `${SERVICE}.OpenSession`: {
        expect('sv', service);
        const [algorithm, input] = body as [string, Variant];
        const sessionPath = `${SERVICE_PATH}/session/relay${this.nextSession++}`;
        if (algorithm === 'plain') {
          peer.sessions.set(sessionPath, { path: sessionPath });
          return { signature: 'vo', body: [new Variant('s', ''), sessionPath] };
        }
        if (algorithm !== DH || !(input instanceof Variant) || input.signature !== 'ay' || !Buffer.isBuffer(input.value)) {
          throw new DBusError('org.freedesktop.DBus.Error.NotSupported', 'Unsupported session algorithm.');
        }
        if (peer.sessions.size >= 16) throw denied('Too many sessions.');
        const { serverPublic, key } = dhServerKey(input.value);
        peer.sessions.set(sessionPath, { path: sessionPath, key });
        return { signature: 'vo', body: [new Variant('ay', serverPublic), sessionPath] };
      }
      case `${SESSION}.Close`:
        if (!peer.sessions.delete(target)) throw new DBusError('org.freedesktop.Secret.Error.NoSession', 'The session does not exist.');
        return {};
      case `${SERVICE}.SearchItems`: {
        expect('a{ss}', service);
        if (!isXodus(body[0])) throw denied();
        const reply = await this.forward(message);
        this.allow(reply[0]); this.allow(reply[1]);
        return pass(reply, 'aoao');
      }
      case `${COLLECTION}.SearchItems`: {
        expect('a{ss}', collection);
        if (!isXodus(body[0])) throw denied();
        const reply = await this.forward(message);
        this.allow(reply[0]);
        return pass(reply, 'ao');
      }
      case `${SERVICE}.Unlock`: {
        expect('ao', service);
        const objects = body[0] as DBusValue[];
        if (!objects.every(entry => typeof entry === 'string' && (item(entry) || collection(entry)))) throw denied();
        const reply = await this.forward(message);
        this.watch(peer, reply[1], false);
        return pass(reply, 'aoo');
      }
      case `${SERVICE}.ReadAlias`: expect('s', service); return pass(await this.forward(message), 'o');
      case `${SERVICE}.GetSecrets`: {
        expect('aoo', service);
        const items = body[0] as DBusValue[];
        if (!items.every(entry => typeof entry === 'string' && item(entry))) throw denied();
        const session = peer.session(body[1]);
        const reply = await this.forwardWithSession(message, real => [items, real]);
        const secrets = (reply[0] as DBusValue[]).map(entry => { const [where, secret] = entry as [string, DBusValue]; return [where, this.wrap(session, secret)]; });
        return pass([secrets], 'a{o(oayays)}');
      }
      case `${COLLECTION}.CreateItem`: {
        expect('a{sv}(oayays)b', collection);
        const attributes = (body[0] as DBusValue[]).find(entry => (entry as DBusValue[])[0] === 'org.freedesktop.Secret.Item.Attributes') as [string, Variant] | undefined;
        if (!attributes || !(attributes[1] instanceof Variant) || !isXodus(attributes[1].value)) throw denied();
        peer.session((body[1] as DBusValue[])[0]);
        const reply = await this.forwardWithSession(message, real => [body[0], this.unwrap(peer, body[1], real), body[2]]);
        this.allow([reply[0]]);
        this.watch(peer, reply[1], true);
        return pass(reply, 'oo');
      }
      case `${ITEM}.GetSecret`: {
        expect('o', item);
        const session = peer.session(body[0]);
        const reply = await this.forwardWithSession(message, real => [real]);
        return pass([this.wrap(session, reply[0])], '(oayays)');
      }
      case `${ITEM}.SetSecret`: {
        expect('(oayays)', item);
        peer.session((body[0] as DBusValue[])[0]);
        await this.forwardWithSession(message, real => [this.unwrap(peer, body[0], real)]);
        return {};
      }
      case `${ITEM}.Delete`: {
        expect('', item);
        const reply = await this.forward(message);
        this.watch(peer, reply[0], false);
        return pass(reply, 'o');
      }
      case `${PROMPT}.Prompt`: case `${PROMPT}.Dismiss`:
        if (this.prompts.get(target)?.peer !== peer) throw denied();
        await this.forward(message);
        return {};
      case `${PROPERTIES}.Get`: {
        expect('ss');
        const [iface, property] = body as [string, string];
        const readable = (service(target) && iface === SERVICE && property === 'Collections')
          || (collection(target) && iface === COLLECTION && ['Label', 'Locked', 'Created', 'Modified'].includes(property))
          || (item(target) && iface === ITEM);
        if (!readable) throw denied();
        return pass(await this.forward(message), 'v');
      }
      case `${PROPERTIES}.GetAll`:
        expect('s', item);
        if (body[0] !== ITEM) throw denied();
        return pass(await this.forward(message), 'a{sv}');
      case `${PROPERTIES}.Set`: {
        expect('ssv', item);
        const [iface, property, value] = body as [string, string, Variant];
        if (iface !== ITEM || !(property === 'Label' || (property === 'Attributes' && isXodus(value.value)))) throw denied();
        await this.forward(message);
        return {};
      }
      default: throw denied();
    }
  }
}

/** A directory only this user can enter: the preferred one when it is safe, else a fresh temporary one. */
async function privateDirectory(preferred: string | undefined, uid: number): Promise<string> {
  if (preferred) {
    try {
      await fs.mkdir(preferred, { recursive: true, mode: 0o700 });
      const stat = await fs.lstat(preferred);
      if (stat.isDirectory() && stat.uid === uid) { await fs.chmod(preferred, 0o700); return preferred; }
    } catch { /* Fall back to a temporary directory. */ }
  }
  return fs.mkdtemp(path.join(os.tmpdir(), 'xodus-nexus-k-'));
}

/** Sockets left by Nexus K sessions that ended without cleaning up (a crash, a power cut). */
async function removeStaleSockets(directory: string): Promise<void> {
  for (const name of await fs.readdir(directory).catch(() => [] as string[])) {
    const pid = Number(/^keyring-(\d+)\.sock$/.exec(name)?.[1]);
    if (!pid || pid === process.pid) continue;
    try { process.kill(pid, 0); } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ESRCH') await fs.rm(path.join(directory, name), { force: true }).catch(() => undefined);
    }
  }
}

let active: KeyringRelay | undefined;
export function useKeyringRelay(relay: KeyringRelay | undefined): void { active = relay; }

/**
 * The environment for a process Nexus K starts. Xodus backend commands get the relay; everything
 * else, and `xodus run` (whose game must keep the real desktop bus), is left alone unless the caller
 * opted in already (see the Proton runner script, which hands the game the real bus back).
 */
export function backendEnvironment(command: string, args: readonly string[], env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  env = credentialEnvironment(command, env);
  // The portable profile never reaches the keyring, so it needs no relay.
  if (credentialStore() === 'portable' || !active || active.closed || env.XODUS_NEXUS_SESSION_BUS !== undefined || args[0] === 'run') return env;
  return /^xodus-(?:cli|service)$/.test(path.basename(command)) ? active.environment(env) : env;
}

/** Opts a game launch into the relay; only for launch chains that restore the real bus for the game. */
export function relayEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return active && !active.closed && env.XODUS_NEXUS_SESSION_BUS === undefined ? active.environment(env) : env;
}
