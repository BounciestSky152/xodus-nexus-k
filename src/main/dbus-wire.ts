import net from 'node:net';

/**
 * A small D-Bus wire-protocol implementation: just what the keyring relay needs to serve the Secret
 * Service to Xodus processes and to talk to the desktop session bus. Messages are always written
 * little-endian; both byte orders are read. Unix file-descriptor passing is not supported.
 * Specification: https://dbus.freedesktop.org/doc/dbus-specification.html
 */

/** A value of any D-Bus type. Byte arrays (`ay`) are Buffers, dict entries are `[key, value]` pairs. */
export type DBusValue = number | bigint | boolean | string | Buffer | Variant | readonly DBusValue[];

export class Variant {
  constructor(readonly signature: string, readonly value: DBusValue) {}
}

export const MessageType = { Call: 1, Return: 2, Error: 3, Signal: 4 } as const;
export const NO_REPLY_EXPECTED = 0x1;

export interface DBusMessage {
  type: number;
  flags?: number;
  serial: number;
  path?: string;
  interface?: string;
  member?: string;
  errorName?: string;
  replySerial?: number;
  destination?: string;
  sender?: string;
  signature?: string;
  body?: DBusValue[];
}

/** An error reply from the other side, or one to send back. */
export class DBusError extends Error {
  constructor(readonly errorName: string, message: string) { super(message); }
}

const MAX_MESSAGE = 32 * 1024 * 1024;
const MAX_ARRAY = 16 * 1024 * 1024;
const MAX_DEPTH = 32;
const ALIGN: Record<string, number> = { y: 1, b: 4, n: 2, q: 2, i: 4, u: 4, x: 8, t: 8, d: 8, s: 4, o: 4, g: 1, a: 4, '(': 8, '{': 8, v: 1, h: 4 };

/** Splits a signature into its complete types: `a{sv}(oayays)b` → `a{sv}`, `(oayays)`, `b`. */
export function splitSignature(signature: string): string[] {
  const types: string[] = [];
  for (let index = 0; index < signature.length;) {
    const end = typeEnd(signature, index, 0);
    types.push(signature.slice(index, end));
    index = end;
  }
  return types;
}

function typeEnd(signature: string, start: number, depth: number): number {
  if (depth > MAX_DEPTH) throw new DBusError('org.freedesktop.DBus.Error.InvalidSignature', 'The D-Bus signature nests too deeply.');
  const code = signature[start];
  if (code === undefined) throw new DBusError('org.freedesktop.DBus.Error.InvalidSignature', 'The D-Bus signature ends early.');
  if ('ybnqiuxtdsogvh'.includes(code)) return start + 1;
  if (code === 'a') return typeEnd(signature, start + 1, depth + 1);
  if (code === '(' || code === '{') {
    const close = code === '(' ? ')' : '}';
    let index = start + 1, count = 0;
    while (signature[index] !== close) {
      if (index >= signature.length) throw new DBusError('org.freedesktop.DBus.Error.InvalidSignature', 'The D-Bus signature has an unclosed container.');
      if (code === '{' && count === 0 && !'ybnqiuxtdsogh'.includes(signature[index])) throw new DBusError('org.freedesktop.DBus.Error.InvalidSignature', 'A D-Bus dictionary key must be a basic type.');
      index = typeEnd(signature, index, depth + 1);
      count++;
    }
    if (count === 0 || (code === '{' && count !== 2)) throw new DBusError('org.freedesktop.DBus.Error.InvalidSignature', 'The D-Bus signature has an invalid container.');
    return index + 1;
  }
  throw new DBusError('org.freedesktop.DBus.Error.InvalidSignature', `Unsupported D-Bus type "${code}".`);
}

const fail = (message: string): never => { throw new DBusError('org.freedesktop.DBus.Error.InvalidArgs', message); };

class Writer {
  private buffer = Buffer.alloc(256);
  length = 0;

  private reserve(size: number): void {
    if (this.length + size <= this.buffer.length) return;
    if (this.length + size > MAX_MESSAGE) fail('The D-Bus message is too large.');
    const next = Buffer.alloc(Math.max(this.buffer.length * 2, this.length + size));
    this.buffer.copy(next, 0, 0, this.length);
    this.buffer = next;
  }
  align(size: number): void {
    const pad = (size - (this.length % size)) % size;
    this.reserve(pad);
    this.buffer.fill(0, this.length, this.length + pad);
    this.length += pad;
  }
  bytes(value: Buffer): void { this.reserve(value.length); value.copy(this.buffer, this.length); this.length += value.length; }
  u8(value: number): void { this.reserve(1); this.buffer.writeUInt8(value, this.length); this.length += 1; }
  u32(value: number): void { this.align(4); this.reserve(4); this.buffer.writeUInt32LE(value, this.length); this.length += 4; }
  patch32(offset: number, value: number): void { this.buffer.writeUInt32LE(value, offset); }
  result(): Buffer { return Buffer.from(this.buffer.subarray(0, this.length)); }

  write(type: string, value: DBusValue, depth = 0): void {
    if (depth > MAX_DEPTH * 2) fail('The D-Bus value nests too deeply.');
    const code = type[0];
    const number = () => typeof value === 'number' && Number.isInteger(value) ? value : fail(`Expected an integer for D-Bus type ${type}.`);
    const text = () => typeof value === 'string' ? value : fail(`Expected a string for D-Bus type ${type}.`);
    switch (code) {
      case 'y': this.u8(number() & 0xff); return;
      case 'b': this.u32(value === true ? 1 : value === false ? 0 : fail('Expected a boolean.')); return;
      case 'n': this.align(2); this.reserve(2); this.buffer.writeInt16LE(number(), this.length); this.length += 2; return;
      case 'q': this.align(2); this.reserve(2); this.buffer.writeUInt16LE(number(), this.length); this.length += 2; return;
      case 'i': this.align(4); this.reserve(4); this.buffer.writeInt32LE(number(), this.length); this.length += 4; return;
      case 'u': case 'h': this.u32(number()); return;
      case 'x': case 't': {
        const big = typeof value === 'bigint' ? value : BigInt(number());
        this.align(8); this.reserve(8);
        if (code === 'x') this.buffer.writeBigInt64LE(big, this.length); else this.buffer.writeBigUInt64LE(big, this.length);
        this.length += 8; return;
      }
      case 'd': this.align(8); this.reserve(8); this.buffer.writeDoubleLE(typeof value === 'number' ? value : fail('Expected a number.'), this.length); this.length += 8; return;
      case 's': case 'o': { const bytes = Buffer.from(text(), 'utf8'); this.u32(bytes.length); this.bytes(bytes); this.u8(0); return; }
      case 'g': { const bytes = Buffer.from(text(), 'utf8'); if (bytes.length > 255) fail('The D-Bus signature is too long.'); this.u8(bytes.length); this.bytes(bytes); this.u8(0); return; }
      case 'v': {
        if (!(value instanceof Variant)) fail('Expected a D-Bus variant.');
        const variant = value as Variant;
        if (splitSignature(variant.signature).length !== 1) fail('A variant holds exactly one value.');
        this.write('g', variant.signature, depth + 1);
        this.write(variant.signature, variant.value, depth + 1);
        return;
      }
      case 'a': {
        const element = type.slice(1);
        this.u32(0);
        const lengthAt = this.length - 4;
        this.align(ALIGN[element[0]]);
        const start = this.length;
        if (element === 'y') {
          if (!Buffer.isBuffer(value)) fail('Expected a byte array.');
          this.bytes(value as Buffer);
        } else {
          if (!Array.isArray(value)) fail(`Expected an array for D-Bus type ${type}.`);
          for (const item of value as readonly DBusValue[]) this.write(element, item, depth + 1);
        }
        if (this.length - start > MAX_ARRAY) fail('The D-Bus array is too large.');
        this.patch32(lengthAt, this.length - start);
        return;
      }
      case '(': case '{': {
        const fields = splitSignature(type.slice(1, -1));
        if (!Array.isArray(value) || value.length !== fields.length) fail(`Expected ${fields.length} fields for D-Bus type ${type}.`);
        this.align(8);
        fields.forEach((field, index) => this.write(field, (value as readonly DBusValue[])[index], depth + 1));
        return;
      }
      default: fail(`Unsupported D-Bus type "${type}".`);
    }
  }
}

class Reader {
  constructor(private readonly buffer: Buffer, public offset: number, private readonly little: boolean) {}

  private need(size: number): void {
    if (size < 0 || this.offset + size > this.buffer.length) fail('The D-Bus message is truncated.');
  }
  align(size: number): void {
    const next = Math.ceil(this.offset / size) * size;
    this.need(next - this.offset);
    this.offset = next;
  }
  u8(): number { this.need(1); return this.buffer.readUInt8(this.offset++); }
  u32(): number {
    this.align(4); this.need(4);
    const value = this.little ? this.buffer.readUInt32LE(this.offset) : this.buffer.readUInt32BE(this.offset);
    this.offset += 4;
    return value;
  }

  read(type: string, depth = 0): DBusValue {
    if (depth > MAX_DEPTH * 2) fail('The D-Bus value nests too deeply.');
    const code = type[0], buffer = this.buffer, little = this.little;
    const fixed = (size: number, read: (offset: number) => number | bigint) => {
      this.align(size); this.need(size);
      const value = read(this.offset);
      this.offset += size;
      return value;
    };
    switch (code) {
      case 'y': return this.u8();
      case 'b': { const value = this.u32(); if (value > 1) fail('Invalid D-Bus boolean.'); return value === 1; }
      case 'n': return fixed(2, offset => little ? buffer.readInt16LE(offset) : buffer.readInt16BE(offset));
      case 'q': return fixed(2, offset => little ? buffer.readUInt16LE(offset) : buffer.readUInt16BE(offset));
      case 'i': return fixed(4, offset => little ? buffer.readInt32LE(offset) : buffer.readInt32BE(offset));
      case 'u': case 'h': return this.u32();
      case 'x': return fixed(8, offset => little ? buffer.readBigInt64LE(offset) : buffer.readBigInt64BE(offset));
      case 't': return fixed(8, offset => little ? buffer.readBigUInt64LE(offset) : buffer.readBigUInt64BE(offset));
      case 'd': return fixed(8, offset => little ? buffer.readDoubleLE(offset) : buffer.readDoubleBE(offset));
      case 's': case 'o': {
        const length = this.u32();
        this.need(length + 1);
        const value = buffer.toString('utf8', this.offset, this.offset + length);
        if (buffer[this.offset + length] !== 0) fail('A D-Bus string is not terminated.');
        this.offset += length + 1;
        return value;
      }
      case 'g': {
        const length = this.u8();
        this.need(length + 1);
        const value = buffer.toString('utf8', this.offset, this.offset + length);
        this.offset += length + 1;
        return value;
      }
      case 'v': {
        const signature = this.read('g', depth + 1) as string;
        if (splitSignature(signature).length !== 1) fail('A D-Bus variant must hold one value.');
        return new Variant(signature, this.read(signature, depth + 1));
      }
      case 'a': {
        const element = type.slice(1), length = this.u32();
        if (length > MAX_ARRAY) fail('The D-Bus array is too large.');
        this.align(ALIGN[element[0]]);
        this.need(length);
        const end = this.offset + length;
        if (element === 'y') { const bytes = Buffer.from(buffer.subarray(this.offset, end)); this.offset = end; return bytes; }
        const items: DBusValue[] = [];
        while (this.offset < end) items.push(this.read(element, depth + 1));
        if (this.offset !== end) fail('A D-Bus array has the wrong length.');
        return items;
      }
      case '(': case '{': {
        this.align(8);
        return splitSignature(type.slice(1, -1)).map(field => this.read(field, depth + 1));
      }
      default: return fail(`Unsupported D-Bus type "${type}".`);
    }
  }
}

const FIELDS: Array<[number, keyof DBusMessage, string]> = [
  [1, 'path', 'o'], [2, 'interface', 's'], [3, 'member', 's'], [4, 'errorName', 's'],
  [5, 'replySerial', 'u'], [6, 'destination', 's'], [7, 'sender', 's'], [8, 'signature', 'g'],
];

/** Encodes one message (little-endian). */
export function encodeMessage(message: DBusMessage): Buffer {
  const signature = message.signature ?? '', values = message.body ?? [], types = splitSignature(signature);
  if (types.length !== values.length) fail('The D-Bus body does not match its signature.');
  const body = new Writer();
  types.forEach((type, index) => body.write(type, values[index]));
  const fields: DBusValue[] = [];
  for (const [code, key, type] of FIELDS) {
    const value = message[key];
    if (value !== undefined && value !== '') fields.push([code, new Variant(type, value as DBusValue)]);
  }
  const header = new Writer();
  header.u8(0x6c); header.u8(message.type); header.u8(message.flags ?? 0); header.u8(1);
  header.u32(body.length); header.u32(message.serial);
  header.write('a(yv)', fields);
  header.align(8);
  return Buffer.concat([header.result(), body.result()]);
}

/** Decodes one complete message. */
export function decodeMessage(bytes: Buffer): DBusMessage {
  const little = bytes[0] === 0x6c;
  if (!little && bytes[0] !== 0x42) fail('Unknown D-Bus byte order.');
  if (bytes[3] !== 1) fail('Unsupported D-Bus protocol version.');
  const reader = new Reader(bytes, 4, little);
  const bodyLength = reader.u32(), serial = reader.u32();
  const message: DBusMessage = { type: bytes[1], flags: bytes[2], serial };
  for (const entry of reader.read('a(yv)') as DBusValue[][]) {
    const [code, variant] = entry as [number, Variant];
    if (code === 9 && Number(variant.value) > 0) fail('Nexus K does not accept file descriptors over D-Bus.');
    const known = FIELDS.find(([id]) => id === code);
    if (known && variant.signature === known[2]) (message as unknown as Record<string, unknown>)[known[1]] = variant.value;
  }
  reader.align(8);
  const start = reader.offset;
  message.body = splitSignature(message.signature ?? '').map(type => reader.read(type));
  if (reader.offset - start !== bodyLength || reader.offset !== bytes.length) fail('The D-Bus body has the wrong length.');
  if (!serial) fail('A D-Bus message needs a serial number.');
  if (message.type === MessageType.Call && (!message.path || !message.member)) fail('A D-Bus call needs a path and a member.');
  if (message.type === MessageType.Signal && (!message.path || !message.interface || !message.member)) fail('A D-Bus signal needs a path, interface and member.');
  if ((message.type === MessageType.Return || message.type === MessageType.Error) && !message.replySerial) fail('A D-Bus reply needs a reply serial.');
  if (message.type === MessageType.Error && !message.errorName) fail('A D-Bus error needs a name.');
  return message;
}

/** Splits a byte stream into messages. */
export class MessageStream {
  private pending: Buffer = Buffer.alloc(0);

  push(chunk: Buffer): DBusMessage[] {
    this.pending = this.pending.length ? Buffer.concat([this.pending, chunk]) : chunk;
    const messages: DBusMessage[] = [];
    while (this.pending.length >= 16) {
      const little = this.pending[0] === 0x6c;
      if (!little && this.pending[0] !== 0x42) fail('Unknown D-Bus byte order.');
      const bodyLength = little ? this.pending.readUInt32LE(4) : this.pending.readUInt32BE(4);
      const fieldsLength = little ? this.pending.readUInt32LE(12) : this.pending.readUInt32BE(12);
      const bodyStart = Math.ceil((16 + fieldsLength) / 8) * 8, total = bodyStart + bodyLength;
      if (fieldsLength > 1024 * 1024 || total > MAX_MESSAGE) fail('The D-Bus message is too large.');
      if (this.pending.length < total) break;
      messages.push(decodeMessage(Buffer.from(this.pending.subarray(0, total))));
      this.pending = this.pending.subarray(total);
    }
    return messages;
  }
}

/**
 * The socket a bus address points to: `unix:path=`, `unix:abstract=` (returned with a leading NUL,
 * as Node expects) or `unix:runtime=yes`. Other transports are not supported.
 */
export function busSocketPath(address: string | undefined, runtimeDirectory?: string): string | undefined {
  for (const entry of (address ?? '').split(';')) {
    const colon = entry.indexOf(':');
    if (colon < 0 || entry.slice(0, colon) !== 'unix') continue;
    const options = new Map<string, string>();
    for (const pair of entry.slice(colon + 1).split(',')) {
      const equals = pair.indexOf('=');
      if (equals > 0) {
        try { options.set(pair.slice(0, equals), decodeURIComponent(pair.slice(equals + 1))); } catch { /* Skip an invalid escape. */ }
      }
    }
    if (options.get('path')) return options.get('path');
    if (options.get('abstract')) return `\0${options.get('abstract')}`;
    if (options.get('runtime') === 'yes' && runtimeDirectory) return `${runtimeDirectory}/bus`;
  }
  return undefined;
}

/** A `unix:path=` address with the path escaped as the specification requires. */
export function unixPathAddress(socketPath: string): string {
  return `unix:path=${[...Buffer.from(socketPath, 'utf8')].map(byte => /[-0-9A-Za-z_/.\\*]/.test(String.fromCharCode(byte)) ? String.fromCharCode(byte) : `%${byte.toString(16).padStart(2, '0')}`).join('')}`;
}

export const hexText = (value: string) => Buffer.from(value, 'utf8').toString('hex');

/** A client connection to a message bus (SASL EXTERNAL, then Hello). */
export class BusConnection {
  private readonly stream = new MessageStream();
  private readonly pending = new Map<number, { resolve: (reply: DBusMessage) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  private serial = 0;
  uniqueName = '';
  closed = false;
  onSignal?: (message: DBusMessage) => void;
  /** Incoming method calls; without a handler they are answered with UnknownMethod. */
  onCall?: (message: DBusMessage) => void;
  onClose?: () => void;

  private constructor(private readonly socket: net.Socket) {
    socket.on('data', chunk => {
      let messages: DBusMessage[];
      try { messages = this.stream.push(chunk); } catch { this.close(); return; }
      for (const message of messages) this.receive(message);
    });
    socket.on('close', () => this.close());
    socket.on('error', () => this.close());
  }

  static connect(socketPath: string, uid: number, timeoutMs = 3000): Promise<BusConnection> {
    return new Promise((resolve, reject) => {
      const socket = net.connect({ path: socketPath });
      let text = '', settled = false;
      const timer = setTimeout(() => stop(new Error('The session bus did not answer in time.')), timeoutMs);
      const stop = (error: Error) => { if (settled) return; settled = true; clearTimeout(timer); socket.destroy(); reject(error); };
      const onData = (chunk: Buffer) => {
        text += chunk.toString('latin1');
        const end = text.indexOf('\r\n');
        if (end < 0) { if (text.length > 4096) stop(new Error('The session bus sent an invalid greeting.')); return; }
        const line = text.slice(0, end);
        if (!/^OK [0-9a-f]{32}$/i.test(line)) { stop(new Error(`The session bus refused the connection (${line.slice(0, 80)}).`)); return; }
        socket.off('data', onData);
        socket.off('error', onError);
        socket.write('BEGIN\r\n');
        const connection = new BusConnection(socket);
        connection.call({ destination: 'org.freedesktop.DBus', path: '/org/freedesktop/DBus', interface: 'org.freedesktop.DBus', member: 'Hello' }, timeoutMs)
          .then(reply => {
            if (settled) return;
            settled = true; clearTimeout(timer);
            connection.uniqueName = String(reply.body?.[0] ?? '');
            resolve(connection);
          }, error => { connection.close(); stop(error as Error); });
      };
      const onError = (error: Error) => stop(error);
      socket.on('data', onData);
      socket.on('error', onError);
      socket.on('connect', () => socket.write(`\0AUTH EXTERNAL ${hexText(String(uid))}\r\n`, 'latin1'));
    });
  }

  /** Sends a call and resolves with its reply, a method return or an error message. */
  request(message: Omit<DBusMessage, 'type' | 'serial'>, timeoutMs = 60_000): Promise<DBusMessage> {
    if (this.closed) return Promise.reject(new DBusError('org.freedesktop.DBus.Error.Disconnected', 'The session bus connection is closed.'));
    const serial = this.next();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(serial);
        reject(new DBusError('org.freedesktop.DBus.Error.NoReply', 'The keyring did not answer in time.'));
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(serial, { resolve, reject, timer });
      try { this.socket.write(encodeMessage({ ...message, type: MessageType.Call, serial })); }
      catch (error) { clearTimeout(timer); this.pending.delete(serial); reject(error as Error); }
    });
  }

  /** Like request, but an error reply rejects with a DBusError. */
  async call(message: Omit<DBusMessage, 'type' | 'serial'>, timeoutMs?: number): Promise<DBusMessage> {
    const reply = await this.request(message, timeoutMs);
    if (reply.type === MessageType.Error) throw new DBusError(reply.errorName ?? 'org.freedesktop.DBus.Error.Failed', typeof reply.body?.[0] === 'string' ? reply.body[0] : 'The call failed.');
    return reply;
  }

  /** Sends a reply or signal (anything that is not a call waiting for an answer). */
  send(message: Omit<DBusMessage, 'serial'>): void {
    if (!this.closed) this.socket.write(encodeMessage({ ...message, serial: this.next() }));
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.socket.destroy();
    for (const [, waiter] of this.pending) { clearTimeout(waiter.timer); waiter.reject(new DBusError('org.freedesktop.DBus.Error.Disconnected', 'The session bus connection closed.')); }
    this.pending.clear();
    this.onClose?.();
  }

  private next(): number { this.serial = this.serial >= 0xfffffff0 ? 1 : this.serial + 1; return this.serial; }

  private receive(message: DBusMessage): void {
    if (message.type === MessageType.Return || message.type === MessageType.Error) {
      const waiter = this.pending.get(message.replySerial ?? 0);
      if (!waiter) return;
      this.pending.delete(message.replySerial!);
      clearTimeout(waiter.timer);
      waiter.resolve(message);
    } else if (message.type === MessageType.Signal) this.onSignal?.(message);
    else if (message.type === MessageType.Call && this.onCall) this.onCall(message);
    else if (message.type === MessageType.Call && !((message.flags ?? 0) & NO_REPLY_EXPECTED)) {
      this.socket.write(encodeMessage({ type: MessageType.Error, serial: this.next(), replySerial: message.serial, destination: message.sender,
        errorName: 'org.freedesktop.DBus.Error.UnknownMethod', signature: 's', body: ['Nexus K exports no objects.'] }));
    }
  }
}
