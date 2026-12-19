import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createCipheriv, createDecipheriv, getDiffieHellman, hkdfSync, randomBytes } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BusConnection, DBusError, MessageStream, MessageType, Variant, busSocketPath, decodeMessage, encodeMessage, unixPathAddress,
  type DBusMessage, type DBusValue,
} from './dbus-wire.js';
import { KeyringRelay, backendEnvironment, dhServerKey, relayEnvironment, useKeyringRelay } from './keyring-relay.js';

const SECRETS = 'org.freedesktop.secrets', BUS = 'org.freedesktop.DBus';
const SERVICE = 'org.freedesktop.Secret.Service', ITEM = 'org.freedesktop.Secret.Item', COLLECTION = 'org.freedesktop.Secret.Collection';
const PROMPT = 'org.freedesktop.Secret.Prompt', PROPERTIES = 'org.freedesktop.DBus.Properties';
const uid = process.getuid?.() ?? 0;

describe('D-Bus wire format', () => {
  it('round-trips the Secret Service shapes', () => {
    const message: DBusMessage = {
      type: MessageType.Call, serial: 7, path: '/org/freedesktop/secrets/collection/login', interface: COLLECTION, member: 'CreateItem', destination: SECRETS,
      signature: 'a{sv}(oayays)bxtd', body: [
        [['org.freedesktop.Secret.Item.Label', new Variant('s', 'Xodus')], ['org.freedesktop.Secret.Item.Attributes', new Variant('a{ss}', [['service', 'Xodus Service'], ['username', 'user-tokens']])]],
        ['/org/freedesktop/secrets/session/1', Buffer.from([1, 2, 3]), Buffer.from('secret'), 'text/plain'],
        true, -5n, 2n ** 63n, 1.5,
      ],
    };
    const decoded = decodeMessage(encodeMessage(message));
    expect(decoded).toMatchObject({ type: 1, serial: 7, path: message.path, interface: COLLECTION, member: 'CreateItem', destination: SECRETS, signature: message.signature });
    expect(decoded.body).toEqual(message.body);
  });

  it('reads big-endian messages and splits a stream at message boundaries', () => {
    // A big-endian method return from a real bus: reply serial 1, body "s" ":1.42".
    const fields = Buffer.from([
      0x00, 0x00, 0x00, 0x00,
      0x05, 0x01, 0x75, 0x00, 0x00, 0x00, 0x00, 0x01, // REPLY_SERIAL u 1
      0x08, 0x01, 0x67, 0x00, 0x01, 0x73, 0x00, 0x00, // SIGNATURE g "s"
    ]);
    fields.writeUInt32BE(15, 0); // Two (yv) structs: 8 + 7 bytes; the last byte pads the header.
    const header = Buffer.concat([Buffer.from([0x42, 2, 0, 1, 0, 0, 0, 10, 0, 0, 0, 3]), fields]);
    const padded = Buffer.concat([header, Buffer.alloc((8 - header.length % 8) % 8)]);
    const big = Buffer.concat([padded, Buffer.from([0, 0, 0, 5]), Buffer.from(':1.42\0')]);
    const stream = new MessageStream();
    const both = Buffer.concat([big, encodeMessage({ type: MessageType.Signal, serial: 9, path: '/a', interface: 'a.b', member: 'C' })]);
    expect(stream.push(both.subarray(0, 21))).toEqual([]);
    const messages = stream.push(both.subarray(21));
    expect(messages.map(entry => [entry.type, entry.replySerial ?? entry.member])).toEqual([[2, 1], [4, 'C']]);
    expect(messages[0].body).toEqual([':1.42']);
  });

  it('rejects malformed input instead of guessing', () => {
    expect(() => encodeMessage({ type: 1, serial: 1, path: '/', member: 'X', signature: 'u', body: ['nope'] })).toThrow(DBusError);
    const bytes = encodeMessage({ type: 1, serial: 1, path: '/', member: 'X', signature: 's', body: ['hello'] });
    expect(() => decodeMessage(bytes.subarray(0, bytes.length - 2))).toThrow(DBusError);
    expect(() => new MessageStream().push(Buffer.from('not a d-bus message, really'))).toThrow(DBusError);
  });

  it('parses session bus addresses', () => {
    expect(busSocketPath('unix:path=/run/user/1000/bus')).toBe('/run/user/1000/bus');
    expect(busSocketPath('tcp:host=x,port=1;unix:abstract=/tmp/dbus-AbC,guid=1')).toBe('\0/tmp/dbus-AbC');
    expect(busSocketPath('unix:runtime=yes', '/run/user/7')).toBe('/run/user/7/bus');
    expect(busSocketPath('unix:path=/tmp/a%20b')).toBe('/tmp/a b');
    expect(busSocketPath(undefined)).toBeUndefined();
    expect(unixPathAddress('/tmp/a b/c')).toBe('unix:path=/tmp/a%20b/c');
  });
});

describe('Secret Service session encryption', () => {
  it('derives the same AES key as a dh-ietf1024-sha256-aes128-cbc-pkcs7 client', () => {
    // Node's modp2 group is RFC 2409's 1024-bit group: the client side, as libsecret and the Rust crate do it.
    const client = getDiffieHellman('modp2');
    client.generateKeys();
    const { serverPublic, key } = dhServerKey(client.getPublicKey());
    const shared = client.computeSecret(serverPublic);
    const padded = Buffer.concat([Buffer.alloc(128 - shared.length), shared]);
    expect(Buffer.from(hkdfSync('sha256', padded, Buffer.alloc(0), Buffer.alloc(0), 16))).toEqual(key);
  });

  it('refuses degenerate public keys', () => {
    expect(() => dhServerKey(Buffer.from([1]))).toThrow(DBusError);
    expect(() => dhServerKey(Buffer.alloc(129, 0xff))).toThrow(DBusError);
  });
});

/** A stand-in for KeePassXC: it remembers "Allow All & Future" per bus connection, as KeePassXC does. */
async function fakeKeePassXC(socket: string) {
  const bus = await BusConnection.connect(socket, uid);
  await bus.call({ destination: BUS, path: '/org/freedesktop/DBus', interface: BUS, member: 'RequestName', signature: 'su', body: [SECRETS, 4] });
  const items = new Map<string, { attributes: Array<[string, string]>; value: Buffer }>();
  const authorized = new Set<string>(), prompts = new Map<string, { sender: string; objects: DBusValue[] }>();
  const sessions = new Map<string, Buffer | undefined>();
  const seal = (session: DBusValue, value: Buffer): DBusValue[] => {
    const key = sessions.get(session as string);
    if (!key) return [session, Buffer.alloc(0), value, 'application/octet-stream'];
    const iv = randomBytes(16), cipher = createCipheriv('aes-128-cbc', key, iv);
    return [session, iv, Buffer.concat([cipher.update(value), cipher.final()]), 'application/octet-stream'];
  };
  const open = (secret: DBusValue): Buffer => {
    const [session, iv, value] = secret as [string, Buffer, Buffer];
    const key = sessions.get(session);
    if (!key) return value;
    const decipher = createDecipheriv('aes-128-cbc', key, iv);
    return Buffer.concat([decipher.update(value), decipher.final()]);
  };
  const state = { shown: 0, clients: new Set<string>(), next: 1 };
  const collection = '/org/freedesktop/secrets/collection/login';
  const matches = (wanted: DBusValue[], attributes: Array<[string, string]>) => wanted.every(pair => attributes.some(([key, value]) => key === (pair as string[])[0] && value === (pair as string[])[1]));
  const locked = (sender: string) => !authorized.has(sender);
  const handle = (message: DBusMessage, sender: string): { signature?: string; body?: DBusValue[] } => {
    const body = message.body ?? [];
    switch (`${message.interface}.${message.member}`) {
      case `${SERVICE}.OpenSession`: {
        const where = `/org/freedesktop/secrets/session/s${state.next++}`;
        if (body[0] === 'plain') { sessions.set(where, undefined); return { signature: 'vo', body: [new Variant('s', ''), where] }; }
        const { serverPublic, key } = dhServerKey((body[1] as Variant).value as Buffer);
        sessions.set(where, key);
        return { signature: 'vo', body: [new Variant('ay', serverPublic), where] };
      }
      case `${SERVICE}.SearchItems`: {
        const found = [...items].filter(([, item]) => matches(body[0] as DBusValue[], item.attributes)).map(([where]) => where);
        return { signature: 'aoao', body: locked(sender) ? [[], found] : [found, []] };
      }
      case `${SERVICE}.Unlock`: {
        if (!locked(sender)) return { signature: 'aoo', body: [body[0], '/'] };
        const prompt = `/org/freedesktop/secrets/prompt/p${state.next++}`;
        prompts.set(prompt, { sender, objects: body[0] as DBusValue[] });
        return { signature: 'aoo', body: [[], prompt] };
      }
      case `${PROMPT}.Prompt`: {
        const waiting = prompts.get(message.path!);
        if (!waiting || waiting.sender !== sender) throw new DBusError('org.freedesktop.DBus.Error.UnknownObject', 'no prompt');
        prompts.delete(message.path!);
        // The user picks "Allow All & Future": this connection is trusted until it disconnects.
        setImmediate(() => {
          state.shown++;
          authorized.add(sender);
          bus.send({ type: MessageType.Signal, path: message.path, interface: PROMPT, member: 'Completed', signature: 'bv', body: [false, new Variant('ao', waiting.objects)] });
        });
        return {};
      }
      case `${ITEM}.GetSecret`: {
        const item = items.get(message.path!);
        if (!item) throw new DBusError('org.freedesktop.Secret.Error.NoSuchObject', 'gone');
        if (locked(sender)) throw new DBusError('org.freedesktop.Secret.Error.IsLocked', 'locked');
        return { signature: '(oayays)', body: [seal(body[0], item.value)] };
      }
      case `${ITEM}.SetSecret`: {
        if (locked(sender)) throw new DBusError('org.freedesktop.Secret.Error.IsLocked', 'locked');
        items.get(message.path!)!.value = open(body[0]);
        return {};
      }
      case `${ITEM}.Delete`:
        if (locked(sender)) throw new DBusError('org.freedesktop.Secret.Error.IsLocked', 'locked');
        items.delete(message.path!);
        return { signature: 'o', body: ['/'] };
      case `${SERVICE}.ReadAlias`: return { signature: 'o', body: [collection] };
      case `${PROPERTIES}.Get`: {
        const [iface, property] = body as [string, string];
        if (iface === COLLECTION && property === 'Locked') return { signature: 'v', body: [new Variant('b', false)] };
        const item = items.get(message.path!);
        if (item && property === 'Attributes') return { signature: 'v', body: [new Variant('a{ss}', item.attributes)] };
        if (item && property === 'Locked') return { signature: 'v', body: [new Variant('b', locked(sender))] };
        if (item && property === 'Label') return { signature: 'v', body: [new Variant('s', 'Xodus')] };
        throw new DBusError('org.freedesktop.DBus.Error.UnknownProperty', property);
      }
      case `${COLLECTION}.CreateItem`: {
        const properties = body[0] as Array<[string, Variant]>;
        const attributes = (properties.find(([key]) => key === 'org.freedesktop.Secret.Item.Attributes')?.[1].value ?? []) as Array<[string, string]>;
        const existing = [...items].find(([, item]) => matches(attributes, item.attributes) && item.attributes.length === attributes.length);
        const where = existing?.[0] ?? `${collection}/i${state.next++}`;
        items.set(where, { attributes, value: open(body[1]) });
        return { signature: 'oo', body: [where, '/'] };
      }
      default: throw new DBusError('org.freedesktop.DBus.Error.UnknownMethod', `${message.interface}.${message.member}`);
    }
  };
  bus.onCall = message => {
    const sender = message.sender ?? '';
    state.clients.add(sender);
    try {
      const answer = handle(message, sender);
      bus.send({ type: MessageType.Return, replySerial: message.serial, destination: sender, signature: answer.signature ?? '', body: answer.body ?? [] });
    } catch (error) {
      const failure = error as DBusError;
      bus.send({ type: MessageType.Error, replySerial: message.serial, destination: sender, errorName: failure.errorName, signature: 's', body: [failure.message] });
    }
  };
  return { bus, items, state };
}

/** What one Xodus command does: a DH session, a search, an unlock prompt when needed, then the secret. */
async function readXodusSecret(socket: string, username: string): Promise<string> {
  const bus = await BusConnection.connect(socket, uid);
  try {
    const client = getDiffieHellman('modp2');
    client.generateKeys();
    const opened = await bus.call({ destination: SECRETS, path: '/org/freedesktop/secrets', interface: SERVICE, member: 'OpenSession', signature: 'sv', body: ['dh-ietf1024-sha256-aes128-cbc-pkcs7', new Variant('ay', client.getPublicKey())] });
    const [output, session] = opened.body as [Variant, string];
    const shared = client.computeSecret(output.value as Buffer);
    const key = Buffer.from(hkdfSync('sha256', Buffer.concat([Buffer.alloc(128 - shared.length), shared]), Buffer.alloc(0), Buffer.alloc(0), 16));
    const search = await bus.call({ destination: SECRETS, path: '/org/freedesktop/secrets', interface: SERVICE, member: 'SearchItems', signature: 'a{ss}', body: [[['service', 'Xodus Service'], ['username', username]]] });
    const [unlocked, lockedItems] = search.body as [string[], string[]];
    if (lockedItems.length) {
      await bus.call({ destination: BUS, path: '/org/freedesktop/DBus', interface: BUS, member: 'AddMatch', signature: 's', body: [`type='signal',interface='${PROMPT}',member='Completed'`] });
      const unlock = await bus.call({ destination: SECRETS, path: '/org/freedesktop/secrets', interface: SERVICE, member: 'Unlock', signature: 'ao', body: [lockedItems] });
      const prompt = unlock.body![1] as string;
      const completed = new Promise<DBusMessage>(resolve => { bus.onSignal = signal => { if (signal.path === prompt && signal.member === 'Completed') resolve(signal); }; });
      await bus.call({ destination: SECRETS, path: prompt, interface: PROMPT, member: 'Prompt', signature: 's', body: [''] });
      expect((await completed).body?.[0]).toBe(false);
    }
    const target = [...unlocked, ...lockedItems][0];
    const reply = await bus.call({ destination: SECRETS, path: target, interface: ITEM, member: 'GetSecret', signature: 'o', body: [session] });
    const [replySession, iv, value] = (reply.body![0] as DBusValue[]) as [string, Buffer, Buffer];
    expect(replySession).toBe(session);
    const decipher = createDecipheriv('aes-128-cbc', key, iv);
    return Buffer.concat([decipher.update(value), decipher.final()]).toString();
  } finally { bus.close(); }
}

const hasDbusDaemon = spawnSync('dbus-daemon', ['--version']).status === 0;

describe.skipIf(!hasDbusDaemon)('keyring relay on a private bus', () => {
  let directory: string, daemon: ChildProcess, busSocket: string, relay: KeyringRelay, keyring: Awaited<ReturnType<typeof fakeKeePassXC>>;

  beforeAll(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), 'nexus-relay-test-'));
    busSocket = path.join(directory, 'bus');
    const config = path.join(directory, 'bus.conf');
    await writeFile(config, `<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN" "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig><type>session</type><listen>unix:path=${busSocket}</listen><auth>EXTERNAL</auth>
<policy context="default"><allow send_destination="*" eavesdrop="true"/><allow eavesdrop="true"/><allow own="*"/></policy></busconfig>`);
    daemon = spawn('dbus-daemon', ['--config-file', config, '--nofork', '--print-address'], { stdio: ['ignore', 'pipe', 'inherit'] });
    await new Promise<void>(resolve => daemon.stdout!.once('data', () => resolve()));
    keyring = await fakeKeePassXC(busSocket);
    keyring.items.set('/org/freedesktop/secrets/collection/login/xodus', { attributes: [['service', 'Xodus Service'], ['username', 'user-tokens']], value: Buffer.from('token-123') });
    keyring.items.set('/org/freedesktop/secrets/collection/login/bank', { attributes: [['service', 'Bank'], ['username', 'me']], value: Buffer.from('hunter2') });
    relay = (await KeyringRelay.start({ env: { DBUS_SESSION_BUS_ADDRESS: unixPathAddress(busSocket) }, directory: path.join(directory, 'relay') }))!;
    expect(relay).toBeDefined();
  });

  afterAll(async () => {
    useKeyringRelay(undefined);
    await relay?.close();
    keyring?.bus.close();
    daemon?.kill();
    await rm(directory, { recursive: true, force: true });
  });

  it('asks once for every Xodus process that goes through it, where direct processes each ask', async () => {
    expect(await readXodusSecret(busSocket, 'user-tokens')).toBe('token-123');
    expect(await readXodusSecret(busSocket, 'user-tokens')).toBe('token-123');
    expect(keyring.state.shown).toBe(2); // Without the relay: one approval per process.
    for (let index = 0; index < 3; index++) expect(await readXodusSecret(relay.socketPath, 'user-tokens')).toBe('token-123');
    expect(keyring.state.shown).toBe(3); // Through the relay: one approval for all three.
  });

  it('keeps every other keyring entry out of reach', async () => {
    const bus = await BusConnection.connect(relay.socketPath, uid);
    try {
      const search = (attributes: Array<[string, string]>) => bus.call({ destination: SECRETS, path: '/org/freedesktop/secrets', interface: SERVICE, member: 'SearchItems', signature: 'a{ss}', body: [attributes] });
      await expect(search([['service', 'Bank']])).rejects.toMatchObject({ errorName: 'org.freedesktop.DBus.Error.AccessDenied' });
      await expect(search([])).rejects.toMatchObject({ errorName: 'org.freedesktop.DBus.Error.AccessDenied' });
      const session = (await bus.call({ destination: SECRETS, path: '/org/freedesktop/secrets', interface: SERVICE, member: 'OpenSession', signature: 'sv', body: ['plain', new Variant('s', '')] })).body![1];
      await expect(bus.call({ destination: SECRETS, path: '/org/freedesktop/secrets/collection/login/bank', interface: ITEM, member: 'GetSecret', signature: 'o', body: [session] }))
        .rejects.toMatchObject({ errorName: 'org.freedesktop.DBus.Error.AccessDenied' });
      await expect(bus.call({ destination: 'org.example.Other', path: '/', interface: 'org.example', member: 'X' })).rejects.toMatchObject({ errorName: 'org.freedesktop.DBus.Error.ServiceUnknown' });
      await expect(bus.call({ destination: SECRETS, path: '/org/freedesktop/secrets/collection/login', interface: PROPERTIES, member: 'Get', signature: 'ss', body: [COLLECTION, 'Items'] }))
        .rejects.toMatchObject({ errorName: 'org.freedesktop.DBus.Error.AccessDenied' });
    } finally { bus.close(); }
  });

  it('stores new Xodus secrets through the relay, decrypting the client session', async () => {
    const bus = await BusConnection.connect(relay.socketPath, uid);
    try {
      const client = getDiffieHellman('modp2');
      client.generateKeys();
      const [output, session] = (await bus.call({ destination: SECRETS, path: '/org/freedesktop/secrets', interface: SERVICE, member: 'OpenSession', signature: 'sv', body: ['dh-ietf1024-sha256-aes128-cbc-pkcs7', new Variant('ay', client.getPublicKey())] })).body as [Variant, string];
      const shared = client.computeSecret(output.value as Buffer);
      const key = Buffer.from(hkdfSync('sha256', Buffer.concat([Buffer.alloc(128 - shared.length), shared]), Buffer.alloc(0), Buffer.alloc(0), 16));
      const iv = randomBytes(16), cipher = createCipheriv('aes-128-cbc', key, iv);
      const attributes = new Variant('a{ss}', [['service', 'Xodus Service'], ['username', 'device-tokens']]);
      const created = await bus.call({ destination: SECRETS, path: '/org/freedesktop/secrets/collection/login', interface: COLLECTION, member: 'CreateItem', signature: 'a{sv}(oayays)b',
        body: [[['org.freedesktop.Secret.Item.Attributes', attributes]], [session, iv, Buffer.concat([cipher.update('fresh-device'), cipher.final()]), 'text/plain'], true] });
      expect(keyring.items.get(created.body![0] as string)?.value.toString()).toBe('fresh-device');
      await expect(bus.call({ destination: SECRETS, path: '/org/freedesktop/secrets/collection/login', interface: COLLECTION, member: 'CreateItem', signature: 'a{sv}(oayays)b',
        body: [[['org.freedesktop.Secret.Item.Attributes', new Variant('a{ss}', [['service', 'Bank']])]], [session, iv, Buffer.alloc(16), 'text/plain'], true] }))
        .rejects.toMatchObject({ errorName: 'org.freedesktop.DBus.Error.AccessDenied' });
    } finally { bus.close(); }
  });

  it('can be turned off', async () => {
    expect(await KeyringRelay.start({ env: { DBUS_SESSION_BUS_ADDRESS: unixPathAddress(busSocket), XODUS_NEXUS_KEYRING_RELAY: '0' }, directory: path.join(directory, 'off') })).toBeUndefined();
  });

  it('gives only Xodus backend commands the relay, and games their real bus back', () => {
    useKeyringRelay(relay);
    const base = { DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/1/bus', PATH: '/usr/bin' };
    expect(backendEnvironment('/opt/k/xodus-cli', ['achievements', '1', '--json'], base)).toMatchObject({ DBUS_SESSION_BUS_ADDRESS: relay.address, XODUS_NEXUS_SESSION_BUS: relay.realAddress });
    expect(backendEnvironment('/opt/k/xodus-service', [], base).DBUS_SESSION_BUS_ADDRESS).toBe(relay.address);
    expect(backendEnvironment('/opt/k/xodus-cli', ['run', '/games/x'], base)).toBe(base);
    expect(backendEnvironment('/usr/bin/steam', ['-silent'], base)).toBe(base);
    expect(relayEnvironment(base).XODUS_NEXUS_SESSION_BUS).toBe(relay.realAddress);
    const script = 'if [ -n "${XODUS_NEXUS_SESSION_BUS:-}" ]; then export DBUS_SESSION_BUS_ADDRESS="$XODUS_NEXUS_SESSION_BUS"; fi\nunset XODUS_NEXUS_SESSION_BUS\necho "$DBUS_SESSION_BUS_ADDRESS|${XODUS_NEXUS_SESSION_BUS-unset}"';
    const restored = spawnSync('sh', ['-c', script], { env: relayEnvironment(base), encoding: 'utf8' }).stdout.trim();
    expect(restored).toBe(`${relay.realAddress}|unset`);
  });

  // Run with KEYRING_RELAY_RUST_CLIENT=<binary> to check the real Rust keyring crates Xodus uses.
  it.skipIf(!process.env.KEYRING_RELAY_RUST_CLIENT)('works with the Rust keyring crates Xodus uses', async () => {
    const run = (action: string, address: string) => new Promise<{ code: number | null; output: string }>(resolve => {
      const child = spawn(process.env.KEYRING_RELAY_RUST_CLIENT!, [action], { env: { ...process.env, DBUS_SESSION_BUS_ADDRESS: address } });
      let output = '';
      child.stdout.on('data', chunk => { output += chunk; });
      child.stderr.on('data', chunk => { output += chunk; });
      child.on('close', code => resolve({ code, output: output.trim() }));
    });
    const before = keyring.state.shown;
    expect(await run('set', relay.address)).toMatchObject({ code: 0 });
    expect(await run('get', relay.address)).toEqual({ code: 0, output: 'rust-secret' });
    expect(await run('get', relay.address)).toEqual({ code: 0, output: 'rust-secret' });
    expect((await run('other', relay.address)).output).toMatch(/denied|AccessDenied|relays only/i);
    expect(keyring.state.shown - before).toBeLessThanOrEqual(1);
    // A relay whose connection the keyring has never seen: the crate's own prompt handling runs once, then never again.
    const fresh = (await KeyringRelay.start({ env: { DBUS_SESSION_BUS_ADDRESS: unixPathAddress(busSocket) }, directory: path.join(directory, 'fresh') }))!;
    try {
      const start = keyring.state.shown;
      expect(await run('get', fresh.address)).toEqual({ code: 0, output: 'rust-secret' });
      expect(await run('get', fresh.address)).toEqual({ code: 0, output: 'rust-secret' });
      expect(keyring.state.shown - start).toBe(1);
    } finally { await fresh.close(); }
    // The same crate straight to the keyring: every process is a new client and asks again.
    const direct = keyring.state.shown;
    expect(await run('get', unixPathAddress(busSocket))).toEqual({ code: 0, output: 'rust-secret' });
    expect(await run('get', unixPathAddress(busSocket))).toEqual({ code: 0, output: 'rust-secret' });
    expect(keyring.state.shown - direct).toBe(2);
    expect(await run('delete', relay.address)).toMatchObject({ code: 0 });
  });
});
