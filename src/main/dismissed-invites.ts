import { chmod, lstat, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Party invites the user dismissed, kept in a private file in the temp folder so they stay
 * dismissed across restarts but are gone after a reboot. Each entry lasts until its invite expires.
 */
export class DismissedInvites {
  private readonly entries = new Map<string, number>();
  private loaded?: Promise<void>;
  private writing: Promise<void> = Promise.resolve();
  constructor(private readonly file?: string) {}

  load(): Promise<void> {
    this.loaded ??= (async () => {
      if (!this.file) return;
      try {
        const info = await lstat(path.dirname(this.file));
        if (!info.isDirectory() || (process.getuid && info.uid !== process.getuid())) return;
        const value = JSON.parse(await readFile(this.file, 'utf8'));
        const now = Date.now();
        if (value && typeof value === 'object' && !Array.isArray(value)) for (const [id, until] of Object.entries(value).slice(0, 500))
          if (id.length <= 300 && typeof until === 'number' && until > now && !this.entries.has(id)) this.entries.set(id, until);
      } catch { /* No file yet, or an unreadable one: start empty. */ }
    })();
    return this.loaded;
  }

  has(id: string): boolean { this.prune(); return this.entries.has(id); }

  async add(id: string, until: number): Promise<void> {
    await this.load();
    this.entries.set(id, until);
    this.prune();
    await this.save();
  }

  private prune(): void {
    const now = Date.now();
    for (const [id, until] of this.entries) if (until <= now) this.entries.delete(id);
    while (this.entries.size > 500) this.entries.delete(this.entries.keys().next().value as string);
  }

  private save(): Promise<void> {
    const file = this.file;
    if (!file) return Promise.resolve();
    const job = this.writing.then(async () => {
      const directory = path.dirname(file);
      await mkdir(directory, { recursive: true, mode: 0o700 });
      // The temp folder is shared: use the folder only if it is a real one that this user owns.
      const info = await lstat(directory);
      if (!info.isDirectory() || (process.getuid && info.uid !== process.getuid())) throw Error('The dismissed-invites folder is not private.');
      await chmod(directory, 0o700);
      const temporary = `${file}.${process.pid}.tmp`;
      await writeFile(temporary, JSON.stringify(Object.fromEntries(this.entries)), { mode: 0o600 });
      await rename(temporary, file);
    });
    this.writing = job.catch(() => {});
    return job;
  }
}
