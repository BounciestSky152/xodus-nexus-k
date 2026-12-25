import { constants, createReadStream, createWriteStream, promises as fs } from 'node:fs';
import { saveDownload } from './transfer-progress.js';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ExperimentalUwpStatus } from '../shared/types.js';
import { run } from './process.js';

/**
 * Experimental UWP Mode: wine-pogue (https://github.com/geoffwoollams/wine-pogue),
 * a patched Wine that hosts older UWP and Windows 8 apps. Its runner is
 * downloaded from the project's own latest release, checked against the
 * release's SHA-256 file, and kept under the launcher's data folder.
 */
export const POGUE_RUNNER_URL = 'https://github.com/geoffwoollams/wine-pogue/releases/latest/download/wine-pogue-runner-x86_64.tar.xz';
const ARCHIVE = 'wine-pogue-runner-x86_64.tar.xz';

/** Checks every archive member sits in one `wine-*` folder with no unsafe paths; returns that folder. */
export function pogueArchiveRoot(entries: string[]): string {
  const list = entries.map(entry => entry.trim()).filter(Boolean);
  if (!list.length || list.some(entry => path.isAbsolute(entry) || entry.split('/').includes('..'))) throw Error('The wine-pogue archive contains unsafe paths.');
  const top = list[0].split('/')[0];
  if (!/^wine-[\w.+-]+$/.test(top) || list.some(entry => entry.split('/')[0] !== top)) throw Error('Unexpected wine-pogue archive layout.');
  return top;
}

/** Reads `<sha256>  <name>` for the runner archive. */
export function pogueChecksum(text: string): string {
  const match = /^([a-f0-9]{64})[ \t]+\*?(\S+)\s*$/im.exec(text.trim());
  if (!match || match[2] !== ARCHIVE) throw Error('The wine-pogue checksum file does not name the runner archive.');
  return match[1].toLowerCase();
}

/** Package files wine-pogue's uwptool can unpack. Encrypted Store downloads (.eappx, .emsix) can't run. */
export function uwpPackageKind(file: string): 'package' | 'encrypted' | undefined {
  const name = file.toLowerCase();
  if (/\.e(appx|msix)(bundle)?$/.test(name)) return 'encrypted';
  return /\.(appx|msix)(bundle)?$/.test(name) ? 'package' : undefined;
}

/** The folder uwptool prints last; it must lie inside the target folder. */
export function extractedPackageFolder(output: string, parent: string): string | undefined {
  const lines = output.split('\n').map(line => line.trim()).filter(Boolean).reverse();
  for (const line of lines) {
    const resolved = path.resolve(parent, line);
    const relative = path.relative(parent, resolved);
    if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) return resolved;
  }
  return undefined;
}

export class ExperimentalUwp {
  private state: ExperimentalUwpStatus = { installed: false, installing: false };
  constructor(private readonly root: string, private readonly fetcher: typeof fetch = fetch) {}

  get status(): ExperimentalUwpStatus { return { ...this.state }; }

  /** The newest installed runner's wine, if it is executable. */
  async wine(): Promise<string | undefined> {
    const folders = (await fs.readdir(this.root).catch(() => [] as string[])).filter(name => name.startsWith('wine-')).sort().reverse();
    for (const folder of folders) {
      const wine = path.join(this.root, folder, 'bin', 'wine');
      try { await fs.access(wine, constants.X_OK); return wine; } catch { /* try the next one */ }
    }
    return undefined;
  }

  async refresh(): Promise<ExperimentalUwpStatus> {
    const wine = await this.wine();
    this.state = { ...this.state, installed: Boolean(wine), version: wine ? path.basename(path.dirname(path.dirname(wine))) : undefined };
    return this.status;
  }

  async install(onStatus: (status: ExperimentalUwpStatus) => void): Promise<ExperimentalUwpStatus> {
    if (this.state.installing) throw Error('wine-pogue is already being installed.');
    const phase = (text: string) => { this.state = { ...this.state, phase: text }; onStatus(this.status); };
    this.state = { ...this.state, installing: true, error: undefined };
    const staging = path.join(this.root, `.staging-${randomUUID()}`);
    try {
      await fs.mkdir(staging, { recursive: true });
      const archive = path.join(staging, ARCHIVE);
      phase('Downloading wine-pogue (about 160 MB)…');
      await this.download(POGUE_RUNNER_URL, archive, phase);
      phase('Verifying the SHA-256 checksum…');
      await this.download(`${POGUE_RUNNER_URL}.sha256`, `${archive}.sha256`);
      const expected = pogueChecksum(await fs.readFile(`${archive}.sha256`, 'utf8'));
      const hash = createHash('sha256');
      await pipeline(createReadStream(archive), hash);
      if (hash.digest('hex') !== expected) throw Error('wine-pogue failed SHA-256 verification.');
      const listing = await run('tar', ['-tJf', archive], { maxOutput: 50_000_000, stdoutOnly: true });
      if (listing.code !== 0) throw Error('The wine-pogue download is not a valid tar.xz archive.');
      const top = pogueArchiveRoot(listing.output.split('\n'));
      phase('Extracting wine-pogue…');
      const extracted = path.join(staging, 'extracted');
      await fs.mkdir(extracted);
      if ((await run('tar', ['-xJf', archive, '-C', extracted], { maxOutput: 1_000_000 })).code !== 0) throw Error('wine-pogue extraction failed.');
      const wine = path.join(extracted, top, 'bin', 'wine');
      const version = await run(wine, ['--version'], { maxOutput: 10_000, stdoutOnly: true });
      if (version.code !== 0) throw Error('The downloaded wine-pogue did not start (wine --version failed).');
      const target = path.join(this.root, top);
      await fs.rm(target, { recursive: true, force: true });
      await fs.rename(path.join(extracted, top), target);
      for (const name of await fs.readdir(this.root)) {
        if (name.startsWith('wine-') && name !== top) await fs.rm(path.join(this.root, name), { recursive: true, force: true });
      }
      this.state = { installed: true, installing: false, version: top };
      return this.status;
    } catch (error) {
      this.state = { ...this.state, installing: false, phase: undefined, error: (error as Error).message };
      await this.refresh();
      throw error;
    } finally {
      this.state = { ...this.state, installing: false, phase: undefined };
      await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
      onStatus(this.status);
    }
  }

  /** Unpacks an .appx/.msix (or bundle) with the runner's own uwptool into `parent`; returns the app folder. */
  async extractPackage(file: string, parent: string): Promise<string> {
    const kind = uwpPackageKind(file);
    if (kind === 'encrypted') throw Error('This is an encrypted Store download (.eappx/.emsix). wine-pogue can only use unencrypted .appx/.msix packages.');
    if (!kind) throw Error('Choose an .appx, .msix, .appxbundle or .msixbundle package.');
    const wine = await this.wine();
    if (!wine) throw Error('wine-pogue is not installed. Turn Experimental UWP Mode on again in Settings.');
    const tool = path.join(path.dirname(path.dirname(wine)), 'share', 'wine', 'uwp', 'uwptool.py');
    await fs.access(tool, constants.R_OK).catch(() => { throw Error('This wine-pogue build has no uwptool.py to unpack packages.'); });
    await fs.mkdir(parent, { recursive: true });
    const result = await run('python3', [tool, 'extract-package', file, parent], { maxOutput: 2_000_000, stdoutOnly: true });
    if (result.code !== 0) throw Error(`wine-pogue could not unpack this package (uwptool exited with ${result.code}). python3 is required.`);
    const folder = extractedPackageFolder(result.output, parent);
    if (!folder) throw Error('wine-pogue unpacked the package but did not report its folder.');
    return folder;
  }

  /** Deletes the runner. Game prefixes are kept so saves made under it survive. */
  async remove(): Promise<ExperimentalUwpStatus> {
    if (this.state.installing) throw Error('Wait for the wine-pogue installation to finish.');
    for (const name of await fs.readdir(this.root).catch(() => [] as string[])) {
      if (name.startsWith('wine-') || name.startsWith('.staging-')) await fs.rm(path.join(this.root, name), { recursive: true, force: true });
    }
    this.state = { installed: false, installing: false };
    return this.status;
  }

  private async download(url: string, target: string, phase?: (text: string) => void): Promise<void> {
    const response = await this.fetcher(url, { signal: AbortSignal.timeout(900_000) });
    if (!response.ok || !response.body) throw Error(`wine-pogue download failed with HTTP ${response.status}.`);
    if (phase) await saveDownload(response, target, 'Downloading wine-pogue…', phase);
    else await pipeline(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream), createWriteStream(target));
  }
}
