import { execFile } from 'node:child_process';
import { constants, promises as fs } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import type { LauncherUpdate } from '../shared/types.js';
import { isNewerVersion } from '../shared/utils.js';

const REPO = 'BounciestSky152/xodus-nexus-k';
const API = `https://api.github.com/repos/${REPO}/releases?per_page=100`;
const INSTALLER_MAGIC = '#!/bin/sh\n# Xodus Nexus K ';
interface Asset { name: string; browser_download_url: string; size: number }
interface Release { tag_name: string; name?: string | null; draft?: boolean; prerelease?: boolean; assets: Asset[] }
export interface LauncherCandidate { version: string; installer: Asset; checksum: Asset; releaseUrl: string }
/** Runs a verified installer; resolves when it exits successfully. */
export type RunInstaller = (file: string) => Promise<void>;

export const installerName = (version: string) => `Xodus-Nexus-K-${version}-x86_64.sh`;
export const defaultInstallRoot = () => path.join(os.homedir(), '.local', 'opt', 'xodus-nexus-k');

function assetUrl(url: string, tag: string, name: string): boolean {
  return url === `https://github.com/${REPO}/releases/download/${tag}/${name}`;
}
export function launcherCandidate(releases: Release[], current: string): LauncherCandidate | undefined {
  // A "(bridge)" release only exists to move launchers that predate four-part
  // versions (such as 0.0.50) onto them; newer launchers already have its app.
  const stable = releases.filter(r => !r.draft && !r.prerelease && !/\(bridge\)/i.test(r.name ?? '') && /^v\d+\.\d+\.\d+(?:\.\d+)?$/.test(r.tag_name));
  stable.sort((a, b) => isNewerVersion(a.tag_name, b.tag_name) ? -1 : isNewerVersion(b.tag_name, a.tag_name) ? 1 : 0);
  for (const r of stable) {
    if (!isNewerVersion(r.tag_name, current)) continue;
    const name = installerName(r.tag_name.slice(1));
    const installer = r.assets?.find(a => a.name === name);
    const checksum = r.assets?.find(a => a.name === `${name}.sha512sum`);
    if (!installer || !checksum || !assetUrl(installer.browser_download_url, r.tag_name, installer.name) ||
        !assetUrl(checksum.browser_download_url, r.tag_name, checksum.name) ||
        !Number.isSafeInteger(installer.size) || installer.size < 64 || installer.size > 1024 ** 3 ||
        !Number.isSafeInteger(checksum.size) || checksum.size < 1 || checksum.size > 4096) continue;
    return { version: r.tag_name.slice(1), installer, checksum, releaseUrl: `https://github.com/${REPO}/releases/tag/${r.tag_name}` };
  }
  return undefined;
}

const runShell: RunInstaller = file => new Promise((resolve, reject) => {
  execFile('/bin/sh', [file, '--no-launch'], { timeout: 600_000, maxBuffer: 1024 * 1024 }, (error, _stdout, stderr) => {
    if (error) reject(new Error(stderr.trim().split('\n').pop() || 'The launcher installer failed. Your current launcher was kept.'));
    else resolve();
  });
});

/** previous: the "versions/<v>" link target that was current before the update, if any. */
interface Journal { previous?: string; previousVersion: string; version: string }
export class LauncherUpdater {
  readonly state: LauncherUpdate;
  targetPath?: string;
  private candidate?: LauncherCandidate;
  private journal?: Journal;
  private checking?: Promise<void>;
  private controller?: AbortController;
  cancel(): void { this.controller?.abort(); }
  constructor(private version: string, private enabled: boolean, private userData: string,
    private changed: () => void, private fetcher: typeof fetch = fetch,
    private installRoot: string = defaultInstallRoot(), private runInstaller: RunInstaller = runShell) {
    this.state = { currentVersion: version, checking: false, canInstall: false };
  }
  private get journalFile() { return path.join(this.userData, 'launcher-update.json'); }
  private get current() { return path.join(this.installRoot, 'current'); }
  private async safeRoot(): Promise<void> {
    await fs.mkdir(this.installRoot, { recursive: true, mode: 0o755 });
    const stat = await fs.lstat(this.installRoot);
    if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o022)) {
      throw new Error(`${this.installRoot} must be a folder owned and writable only by your user.`);
    }
  }
  async initialize(): Promise<void> {
    this.state.canInstall = this.enabled && process.platform === 'linux';
    try {
      const j = JSON.parse(await fs.readFile(this.journalFile, 'utf8')) as Journal;
      if (j.previous && /^versions\/\d+\.\d+\.\d+(?:\.\d+)?$/.test(j.previous) && (await fs.lstat(path.join(this.installRoot, j.previous))).isDirectory()) {
        this.journal = j; this.state.canRollback = true;
      }
    } catch { /* No previous in-app update. */ }
  }
  async check(): Promise<void> {
    if (this.state.updating || this.state.restartRequired) return;
    if (this.checking) return this.checking;
    this.checking = this.performCheck().finally(() => { this.checking = undefined; });
    return this.checking;
  }
  private async performCheck(): Promise<void> {
    this.state.checking = true; this.state.error = undefined; this.changed();
    try {
      const response = await this.fetcher(API, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15_000) });
      if (!response.ok) throw new Error(`GitHub update check returned HTTP ${response.status}.`);
      const releases = await response.json() as Release[];
      if (!Array.isArray(releases)) throw new Error('Invalid GitHub release list.');
      this.candidate = launcherCandidate(releases, this.version);
      this.state.latestVersion = this.candidate?.version;
      this.state.releaseUrl = this.candidate?.releaseUrl;
    } catch (error) { this.state.error = (error as Error).message; }
    finally { this.state.checking = false; this.state.checkedAt = new Date().toISOString(); this.changed(); }
  }
  async install(): Promise<void> {
    if (this.state.updating || this.state.restartRequired) throw new Error('A launcher update is already pending.');
    if (!this.state.canInstall) throw new Error('In-app updates need the installed Linux build. Download the installer from the release page.');
    if (!this.candidate) throw new Error('Check for a newer launcher release first.');
    const candidate = this.candidate;
    await this.safeRoot();
    await fs.mkdir(this.userData, { recursive: true });
    const file = path.join(this.userData, `launcher-update-${randomUUID()}.sh`);
    this.controller = new AbortController();
    this.state.updating = true; this.state.error = undefined; this.state.progress = 0; this.state.phase = 'Downloading launcher update… 0%'; this.changed();
    try {
      const checksumResponse = await this.fetcher(candidate.checksum.browser_download_url, { signal: AbortSignal.any([this.controller.signal, AbortSignal.timeout(15_000)]) });
      if (!checksumResponse.ok || candidate.checksum.size > 4096) throw new Error('Could not download the launcher checksum.');
      const match = (await checksumResponse.text()).trim().match(/^([a-f0-9]{128})  ([A-Za-z0-9._-]+)$/i);
      if (!match || match[2] !== candidate.installer.name) throw new Error('Invalid launcher checksum file.');
      const response = await this.fetcher(candidate.installer.browser_download_url, { signal: AbortSignal.any([this.controller.signal, AbortSignal.timeout(600_000)]) });
      if (!response.ok || !response.body) throw new Error('Could not download the launcher installer.');
      const handle = await fs.open(file, 'wx', 0o700);
      const hash = createHash('sha512'); let bytes = 0; let header = Buffer.alloc(0);
      try {
        for await (const chunk of response.body) {
          bytes += chunk.length;
          if (bytes > candidate.installer.size) throw new Error('Launcher download exceeded its published size.');
          if (header.length < INSTALLER_MAGIC.length) header = Buffer.concat([header, chunk]).subarray(0, INSTALLER_MAGIC.length);
          hash.update(chunk); await handle.writeFile(chunk);
          const progress = Math.floor(bytes / candidate.installer.size * 100);
          if (progress !== this.state.progress) { this.state.progress = progress; this.state.phase = `Downloading launcher update… ${progress}%`; this.changed(); }
        }
        await handle.sync();
      } finally { await handle.close(); }
      if (bytes !== candidate.installer.size || hash.digest('hex') !== match[1].toLowerCase()) throw new Error('Launcher SHA-512 verification failed. Your current launcher was kept.');
      if (header.toString('utf8') !== INSTALLER_MAGIC) throw new Error('The update is not a Xodus Nexus K installer.');
      this.controller.signal.throwIfAborted();
      this.state.phase = 'Installing verified launcher…'; this.changed();
      const previous = await fs.readlink(this.current).catch(() => undefined);
      await this.runInstaller(file);
      if (await fs.readlink(this.current) !== `versions/${candidate.version}`) throw new Error('The installer did not activate the new version.');
      await fs.access(path.join(this.current, 'xodus-nexus'), constants.X_OK);
      const j: Journal = { previous: previous && previous !== `versions/${candidate.version}` ? previous : undefined, previousVersion: this.version, version: candidate.version };
      const journalTemp = `${this.journalFile}.${randomUUID()}`;
      try { await fs.writeFile(journalTemp, JSON.stringify(j), { flag: 'wx', mode: 0o600 }); await fs.rename(journalTemp, this.journalFile); }
      finally { await fs.rm(journalTemp, { force: true }); }
      this.journal = j; this.targetPath = path.join(this.current, 'xodus-nexus');
      this.state.restartRequired = true; this.state.canRollback = Boolean(j.previous);
      this.state.phase = 'Update installed. Restart to use it.';
    } catch (error) {
      this.state.error = (error as Error).message; throw error;
    } finally {
      await fs.rm(file, { force: true });
      this.state.updating = false; this.controller = undefined; this.changed();
    }
  }
  async rollback(): Promise<void> {
    if (this.state.updating || !this.journal?.previous) throw new Error('No previous launcher version is available.');
    await this.safeRoot();
    const previous = path.join(this.installRoot, this.journal.previous);
    await fs.access(path.join(previous, 'xodus-nexus'), constants.X_OK);
    const link = `${this.current}.${randomUUID()}`;
    await fs.symlink(this.journal.previous, link);
    await fs.rename(link, this.current);
    await fs.rm(this.journalFile, { force: true });
    this.targetPath = path.join(this.current, 'xodus-nexus');
    this.state.canRollback = false; this.state.restartRequired = true; this.state.phase = 'Previous launcher restored. Restart to use it.';
    this.journal = undefined; this.changed();
  }
}
