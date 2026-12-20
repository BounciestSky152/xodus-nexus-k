import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

export type CustomSound = { id: string; name: string };
type Entry = CustomSound & { file: string };
export const SOUND_LIMIT = 5_000_000, SOUND_COUNT = 24;
const EXTENSIONS = ['mp3', 'ogg', 'oga', 'opus', 'wav', 'flac', 'm4a', 'aac', 'webm'];

/** Whether the bytes start like an audio file Chromium can decode. */
export function audioFile(bytes: Uint8Array): boolean {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  return ascii(0, 3) === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) // MP3 or ADTS AAC
    || ascii(0, 4) === 'OggS' || ascii(0, 4) === 'fLaC' || (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE')
    || ascii(4, 8) === 'ftyp' || (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3);
}

/** Sounds the user added to the party soundboard, kept in the app's data folder. */
export class Soundboard {
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private readonly directory: string) {}
  private get index() { return path.join(this.directory, 'sounds.json'); }
  private async entries(): Promise<Entry[]> {
    try {
      const value = JSON.parse(await readFile(this.index, 'utf8'));
      return Array.isArray(value?.sounds) ? value.sounds.filter((entry: any) => typeof entry?.id === 'string' && /^[a-f0-9-]{36}$/.test(entry.id)
        && typeof entry.name === 'string' && entry.name.length <= 64 && typeof entry.file === 'string' && /^[a-f0-9-]{36}\.[a-z0-9]{1,5}$/.test(entry.file)).slice(0, SOUND_COUNT) : [];
    } catch { return []; }
  }
  private async save(entries: Entry[]) {
    await mkdir(this.directory, { recursive: true });
    const temporary = `${this.index}.${process.pid}.tmp`;
    await writeFile(temporary, JSON.stringify({ sounds: entries }, null, 2));
    await rename(temporary, this.index);
  }
  private serial<T>(job: () => Promise<T>): Promise<T> { const next = this.queue.then(job, job); this.queue = next.catch(() => {}); return next; }
  async list(): Promise<CustomSound[]> { return (await this.entries()).map(({ id, name }) => ({ id, name })); }
  add(source: string): Promise<CustomSound> {
    return this.serial(async () => {
      const entries = await this.entries();
      if (entries.length >= SOUND_COUNT) throw Error(`The soundboard holds up to ${SOUND_COUNT} of your sounds. Remove one first.`);
      const extension = path.extname(source).slice(1).toLowerCase();
      if (!EXTENSIONS.includes(extension)) throw Error('Choose an MP3, OGG, Opus, WAV, FLAC, M4A, AAC or WebM sound.');
      if ((await stat(source)).size > SOUND_LIMIT) throw Error('Sounds must be 5 MB or smaller.');
      const bytes = await readFile(source);
      if (bytes.length > SOUND_LIMIT) throw Error('Sounds must be 5 MB or smaller.');
      if (!audioFile(bytes)) throw Error('That file does not look like a sound.');
      const id = randomUUID(), file = `${id}.${extension}`;
      const name = path.basename(source, path.extname(source)).replace(/[\x00-\x1f\x7f]/g, ' ').replace(/[_-]+/g, ' ').trim().slice(0, 40) || 'Sound';
      await mkdir(this.directory, { recursive: true });
      await writeFile(path.join(this.directory, file), bytes);
      try { await this.save([...entries, { id, name, file }]); } catch (error) { await rm(path.join(this.directory, file), { force: true }); throw error; }
      return { id, name };
    });
  }
  remove(id: string): Promise<void> {
    return this.serial(async () => {
      const entries = await this.entries(), entry = entries.find(item => item.id === id);
      if (!entry) return;
      await this.save(entries.filter(item => item !== entry));
      await rm(path.join(this.directory, entry.file), { force: true });
    });
  }
  /** The sound's file as base64, for the party media host. */
  async read(id: string): Promise<string> {
    const entry = (await this.entries()).find(item => item.id === id);
    if (!entry) throw Error('That sound was removed.');
    const bytes = await readFile(path.join(this.directory, entry.file));
    if (bytes.length > SOUND_LIMIT) throw Error('That sound is too large.');
    return bytes.toString('base64');
  }
}
