import { constants, createWriteStream, promises as fs } from 'node:fs';
import { saveDownload } from './transfer-progress.js';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { RuntimeChannel, RuntimeStatus } from '../shared/types.js';
import { run } from './process.js';

const REPOSITORY = 'xodus-gaming/Proton';
const BRANCH = 'xodus/bleeding-edge';
const REPOSITORY_URL = 'https://github.com/xodus-gaming/Proton.git';
/** Stable runtime releases: Nexus K's own first, then the original Xodus Nexus ones. */
export const STABLE_REPOSITORIES = ['BounciestSky152/xodus-nexus-k', 'domsvoboda/xodus-nexus'] as const;
/** Repositories whose GitHub prereleases form the Experimental channel: Nexus K's own builds first, then upstream's. */
export const EXPERIMENTAL_REPOSITORIES = ['BounciestSky152/xodus-nexus-k', 'domsvoboda/nexus-runtime'] as const;

type StableRuntime = { version: string; archive: { name: string; url: string }; checksum: { name: string; url: string } };
type GithubRelease = { tag_name?: unknown; published_at?: unknown; draft?: boolean; prerelease?: boolean; assets?: Array<{ name?: unknown; browser_download_url?: unknown }> };
/** Newest experimental prerelease with one x64 archive, its SHA-512 file and candidate.json, all on the given repository. */
export function pickExperimentalRuntime(releases: GithubRelease[], repository: string = EXPERIMENTAL_REPOSITORIES[0]): { version: string; published: number; archive: { name: string; url: string }; checksum: { name: string; url: string }; candidateUrl: string } | undefined {
  let best: ReturnType<typeof pickExperimentalRuntime>, newest = -Infinity;
  for (const release of releases) {
    if (release.draft || release.prerelease !== true) continue;
    const tag = typeof release.tag_name === 'string' ? release.tag_name : '';
    if (!/^runtime-[A-Za-z0-9._-]+-g[a-f0-9]{8,40}$/.test(tag) || tag.includes('..')) continue;
    const base = `https://github.com/${repository}/releases/download/${tag}/`;
    const assets = (release.assets ?? []).map(asset => ({ name: typeof asset.name === 'string' ? asset.name : '', url: typeof asset.browser_download_url === 'string' ? asset.browser_download_url : '' }))
      .filter(asset => asset.url === base + asset.name);
    const archives = assets.filter(asset => /^nexus-runtime-[0-9][A-Za-z0-9._-]*-g[a-f0-9]{8,40}-x86_64\.tar\.xz$/.test(asset.name));
    if (archives.length !== 1) continue;
    const archive = archives[0];
    const checksum = assets.find(asset => asset.name === archive.name.replace(/\.tar\.xz$/, '.sha512sum'));
    const candidate = assets.find(asset => asset.name === 'candidate.json');
    if (!checksum || !candidate) continue;
    const published = typeof release.published_at === 'string' ? Date.parse(release.published_at) : NaN;
    const when = Number.isFinite(published) ? published : -Infinity;
    if (!best || when > newest) { best = { version: tag, published: when, archive, checksum, candidateUrl: candidate.url }; newest = when; }
  }
  return best;
}
/**
 * Experimental prereleases read from a repository's releases.atom feed, for when the GitHub API refuses
 * (signed-out apps get 60 API requests an hour). Asset names follow the tag, so the usual checks still apply.
 */
export function experimentalReleasesFromFeed(feed: string, repository: string): GithubRelease[] {
  const releases: GithubRelease[] = [];
  for (const entry of feed.split('<entry>').slice(1)) {
    const tag = entry.match(/\/releases\/tag\/([A-Za-z0-9._-]+)"/)?.[1] ?? '';
    if (!/^runtime-[A-Za-z0-9._-]*experimental[A-Za-z0-9._-]*-g[a-f0-9]{8,40}$/.test(tag)) continue;
    const base = `https://github.com/${repository}/releases/download/${tag}/`;
    const archive = `nexus-runtime-${tag.slice('runtime-'.length)}-x86_64`;
    releases.push({ tag_name: tag, published_at: entry.match(/<updated>([^<]+)<\/updated>/)?.[1], draft: false, prerelease: true,
      assets: [`${archive}.tar.xz`, `${archive}.sha512sum`, 'candidate.json'].map(name => ({ name, browser_download_url: base + name })) });
  }
  return releases;
}
const versionParts = (value: string) => value.split(/[.+-]/).slice(0, 3).map(part => Number(part) || 0);
/** True when `have` is at least `need` (major.minor.patch). */
export function versionAtLeastText(have: string, need: string): boolean {
  const a = versionParts(have), b = versionParts(need);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return true;
}

interface RuntimePointer {
  name: string;
  winePath: string;
  commit: string;
  installedAt: string;
}

interface ArtifactInfo {
  runId: number;
  commit: string;
  name: string;
  checksumName: string;
  expiresAt: string;
}

interface NexusArtifact {
  version: string;
  name: string;
  url: string;
  checksumName: string;
  checksumUrl: string;
}

// Release directories carry simple, user-facing version names; patch
// provenance lives in current.json and the release notes, not in the path.
// Upstream Proton describe style: <wine>-<yyyymmdd>-g<sha> (e.g.
// 11.0-20261011-g3fd4ae10), so the version says which Wine it is.
export function canonicalSnapshotName(commit: string): string {
  return `xodus-proton-${commit.slice(0, 8)}`;
}

export function nexusReleaseName(archiveAssetName: string): string {
  return archiveAssetName.replace(/-x86_64\.tar\.xz$/, '');
}

export function previewBaseRelease(name: string): string | null {
  const match = name.match(/^(proton-xodus-[A-Za-z0-9._-]+)-xgamesave-pr28-[0-9a-f]{10}(?:-bridge-v1(?:-userstate-v1(?:-userguest-v1)?)?)?(?:-locale-v1)?$/);
  return match?.[1] ?? null;
}

export class RuntimeManager {
  private status: RuntimeStatus;
  private emitLog: (scope: string, line: string) => void;
  private isOperationActive: () => boolean;
  private latestArtifact?: ArtifactInfo;
  private nexusArtifact?: NexusArtifact;
  private readonly fetcher: typeof fetch;
  private channel: RuntimeChannel = 'stable';
  /** Newest published (non-pre) runtime release on one repository, or undefined when it has none. */
  private async stableRuntimeFrom(repository: string): Promise<StableRuntime | undefined> {
    const response = await this.fetcher(`https://api.github.com/repos/${repository}/releases?per_page=100`, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error('The Xodus Nexus release list could not be read.');
    const releases = await response.json() as Array<{ tag_name?: unknown; published_at?: unknown; draft?: boolean; prerelease?: boolean; assets?: Array<{ name?: unknown; browser_download_url?: unknown }> }>;
    let found: StableRuntime | undefined;
    let newestPublication = -Infinity;
    for (const release of releases) {
      if (release.draft || release.prerelease) continue;
      const version = typeof release.tag_name === 'string' && release.tag_name.trim() ? release.tag_name.trim() : '';
      const assets = (release.assets ?? []).map((asset) => ({
        name: typeof asset.name === 'string' ? asset.name : '',
        url: typeof asset.browser_download_url === 'string' ? asset.browser_download_url : '',
      }));
      const archive = assets.find((asset) => /^xodus-nexus-runtime-[A-Za-z0-9._-]+-x86_64\.tar\.xz$/.test(asset.name) &&
        /^https:\/\//.test(asset.url) && assets.some((sum) => sum.name === asset.name.replace(/\.tar\.xz$/, '.sha512sum') && /^https:\/\//.test(sum.url)));
      const checksum = archive && assets.find((asset) => asset.name === archive.name.replace(/\.tar\.xz$/, '.sha512sum'));
      if (archive && checksum) {
        // GitHub's list order is not necessarily publication order, and the
        // commit suffix in runtime tags is not a sortable version number.
        const parsed = typeof release.published_at === 'string' ? Date.parse(release.published_at) : NaN;
        const publication = Number.isFinite(parsed) ? parsed : -Infinity;
        // Keep an undated fallback only when no dated candidate is available.
        if (!found || publication > newestPublication) {
          found = { version, archive, checksum };
          newestPublication = publication;
        }
      }
    }
    return found;
  }
  /** The installed backend's version, for runtimes that require a newer one. */
  backendVersion: () => string | undefined = () => undefined;

  constructor(runtimeRoot: string, emitLog: (scope: string, line: string) => void, isOperationActive: () => boolean, fetcher: typeof fetch = fetch) {
    this.emitLog = emitLog;
    this.isOperationActive = isOperationActive;
    this.fetcher = fetcher;
    this.status = {
      installed: false,
      checking: false,
      updating: false,
      runtimeRoot,
      artifactAvailable: false,
      prerequisites: { gh: false, authenticated: false, tar: false, sha512sum: false },
    };
  }

  get current(): RuntimeStatus { return structuredClone(this.status); }
  setRoot(root: string): void { this.status.runtimeRoot = root; }

  private async commandOk(command: string, args: string[]): Promise<boolean> {
    try { return (await run(command, args, { maxOutput: 30_000 })).code === 0; } catch { return false; }
  }

  private pointerFile(): string { return path.join(this.status.runtimeRoot, 'current.json'); }

  private async readPointer(): Promise<RuntimePointer | null> {
    try { return JSON.parse(await fs.readFile(this.pointerFile(), 'utf8')) as RuntimePointer; } catch { return null; }
  }

  private async validateWine(winePath: string): Promise<boolean> {
    try {
      await fs.access(winePath, constants.X_OK);
      const result = await run(winePath, ['--version'], { maxOutput: 30_000 });
      return result.code === 0 && /wine/i.test(result.output);
    } catch { return false; }
  }

  async refresh(): Promise<RuntimeStatus> {
    const [gh, authenticated, tar, sha512sum] = await Promise.all([
      this.commandOk('gh', ['--version']),
      this.commandOk('gh', ['auth', 'status', '--hostname', 'github.com']),
      this.commandOk('tar', ['--version']),
      this.commandOk('sha512sum', ['--version']),
    ]);
    this.status.prerequisites = { gh, authenticated, tar, sha512sum };
    const pointer = await this.readPointer();
    if (pointer && await this.validateWine(pointer.winePath)) {
      Object.assign(this.status, {
        installed: true,
        name: pointer.name,
        winePath: pointer.winePath,
        commit: pointer.commit,
        error: undefined,
      });
    } else {
      Object.assign(this.status, { installed: false, name: undefined, winePath: undefined, commit: undefined });
    }
    return this.current;
  }

  private async discoverArtifact(): Promise<ArtifactInfo> {
    const remote = await run('git', ['ls-remote', REPOSITORY_URL, `refs/heads/${BRANCH}`], { maxOutput: 30_000 });
    if (remote.code !== 0) throw new Error('Could not resolve the Xodus Proton branch HEAD.');
    const upstreamCommit = remote.output.trim().split(/\s+/)[0];
    this.status.upstreamCommit = upstreamCommit;

    const runs = await run('gh', [
      'api', '--method', 'GET', `repos/${REPOSITORY}/actions/runs`,
      '-f', `branch=${BRANCH}`, '-f', 'status=success', '-f', 'per_page=20',
    ], { maxOutput: 2_000_000 });
    if (runs.code !== 0) throw new Error('GitHub Actions runs are unavailable. Is gh authenticated?');
    const parsedRuns = JSON.parse(runs.output) as { workflow_runs?: Array<{ id: number; name: string; head_sha: string }> };
    const matchingRun = parsedRuns.workflow_runs?.find((entry) => entry.name === 'Snapshot' && entry.head_sha === upstreamCommit)
      ?? parsedRuns.workflow_runs?.find((entry) => entry.name === 'Snapshot');
    if (!matchingRun) throw new Error('No successful Xodus Proton snapshot was found.');

    const artifactsResult = await run('gh', ['api', `repos/${REPOSITORY}/actions/runs/${matchingRun.id}/artifacts`], { maxOutput: 2_000_000 });
    if (artifactsResult.code !== 0) throw new Error('Could not load Xodus Proton snapshot artifacts.');
    const parsedArtifacts = JSON.parse(artifactsResult.output) as { artifacts?: Array<{ name: string; expired: boolean; expires_at: string }> };
    const archive = parsedArtifacts.artifacts?.find((entry) => !entry.expired && entry.name.endsWith('-x86_64.tar.xz'));
    const checksum = parsedArtifacts.artifacts?.find((entry) => !entry.expired && entry.name.endsWith('-x86_64.sha512sum'));
    if (!archive || !checksum) throw new Error('The x86_64 snapshot is missing or has expired.');
    return {
      runId: matchingRun.id,
      commit: matchingRun.head_sha,
      name: archive.name,
      checksumName: checksum.name,
      expiresAt: archive.expires_at,
    };
  }

  async check(): Promise<RuntimeStatus> {
    this.status.checking = true;
    this.status.error = undefined;
    try {
      if (!this.status.prerequisites.gh || !this.status.prerequisites.authenticated) {
        await this.refresh();
      }
      if (!this.status.prerequisites.gh) throw new Error('GitHub CLI (gh) is missing.');
      if (!this.status.prerequisites.authenticated) throw new Error('GitHub CLI is not authenticated; run gh auth login.');
      this.latestArtifact = await this.discoverArtifact();
      Object.assign(this.status, {
        artifactAvailable: true,
        artifactName: this.latestArtifact.name,
        artifactExpiresAt: this.latestArtifact.expiresAt,
      });
    } catch (error) {
      this.latestArtifact = undefined;
      this.status.artifactAvailable = false;
      this.status.error = (error as Error).message;
    } finally { this.status.checking = false; }
    return this.current;
  }

  private setPhase(phase: string, onStatus: () => void): void {
    this.status.phase = phase;
    this.emitLog('runtime', phase);
    onStatus();
  }

  async install(onStatus: () => void): Promise<string> {
    if (this.isOperationActive()) throw new Error('The runtime cannot be changed while a Xodus operation is active.');
    if (!this.latestArtifact) await this.check();
    const artifact = this.latestArtifact;
    if (!artifact) throw new Error(this.status.error ?? 'The current snapshot is unavailable.');
    if (!this.status.prerequisites.tar || !this.status.prerequisites.sha512sum) throw new Error('tar or sha512sum is missing.');

    this.status.updating = true;
    this.status.error = undefined;
    onStatus();
    const staging = path.join(this.status.runtimeRoot, `.staging-${randomUUID()}`);
    const downloads = path.join(staging, 'downloads');
    try {
      await fs.mkdir(downloads, { recursive: true });
      this.setPhase('Downloading the official x86_64 snapshot from GitHub Actions…', onStatus);
      let result = await run('gh', ['run', 'download', String(artifact.runId), '--repo', REPOSITORY, '--name', artifact.name, '--dir', downloads], {
        onLine: (line) => this.emitLog('runtime', line), maxOutput: 1_000_000,
      });
      if (result.code !== 0) throw new Error(`Runtime download failed (gh code ${result.code}).`);
      result = await run('gh', ['run', 'download', String(artifact.runId), '--repo', REPOSITORY, '--name', artifact.checksumName, '--dir', downloads], {
        onLine: (line) => this.emitLog('runtime', line), maxOutput: 100_000,
      });
      if (result.code !== 0) throw new Error('Checksum download failed.');

      this.setPhase('Verifying the SHA-512 checksum…', onStatus);
      result = await run('sha512sum', ['-c', artifact.checksumName], { cwd: downloads, maxOutput: 100_000 });
      if (result.code !== 0) throw new Error('Snapshot SHA-512 verification failed.');

      return await this.activateArchive(downloads, artifact.name, artifact.commit, onStatus, canonicalSnapshotName(artifact.commit));
    } catch (error) {
      this.status.error = (error as Error).message;
      throw error;
    } finally {
      this.status.updating = false;
      await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
      onStatus();
    }
  }

  // Shared tail of both install paths: verify the archive structure, extract,
  // validate Wine and atomically switch the active runtime pointer. The
  // release directory uses the simple canonical name (releaseName); what the
  // archive calls its top-level folder is only provenance, kept in current.json.
  private async activateArchive(downloads: string, archiveName: string, commit: string, onStatus: () => void, releaseName: string): Promise<string> {
    const staging = path.join(this.status.runtimeRoot, `.staging-${randomUUID()}`);
    const extracted = path.join(staging, 'extracted');
    const archivePath = path.join(downloads, archiveName);
    try {
      // Only tar's stdout contains paths. Loader/overlay warnings on stderr
      // must not become archive members, even when tar itself exits successfully.
      const listing = await run('tar', ['-tJf', archivePath], { maxOutput: 20_000_000, stdoutOnly: true });
      if (listing.code !== 0) throw new Error('The runtime is not a valid tar.xz archive.');
      const entries = listing.output.split('\n').filter(Boolean);
      if (entries.length === 0 || entries.some((entry) => path.isAbsolute(entry) || entry.split('/').includes('..'))) {
        throw new Error('The archive contains unsafe paths.');
      }
      const top = entries[0].split('/')[0];
      if (!/^(proton-xodus-|xodus-nexus-runtime-|nexus-runtime-)/.test(top) || entries.some((entry) => entry.split('/')[0] !== top)) {
        throw new Error('Unexpected Xodus Proton runtime structure.');
      }

      this.setPhase('Extracting approximately 1.4 GB of runtime files…', onStatus);
      await fs.mkdir(extracted, { recursive: true });
      let result = await run('tar', ['-xJf', archivePath, '-C', extracted], { onLine: (line) => this.emitLog('runtime', line), maxOutput: 1_000_000 });
      if (result.code !== 0) throw new Error('Runtime extraction failed.');
      const candidateRoot = path.join(extracted, top);
      const candidateWine = path.join(candidateRoot, 'files', 'bin', 'wine');
      if (!await this.validateWine(candidateWine)) throw new Error('The downloaded Wine failed --version validation.');
      if (this.isOperationActive()) throw new Error('Another operation started during installation; the runtime was not activated.');

      const releases = path.join(this.status.runtimeRoot, 'releases');
      const releaseRoot = path.join(releases, releaseName);
      await fs.mkdir(releases, { recursive: true });
      try {
        await fs.access(releaseRoot);
      } catch {
        await fs.rename(candidateRoot, releaseRoot);
      }
      const winePath = path.join(releaseRoot, 'files', 'bin', 'wine');
      if (!await this.validateWine(winePath)) throw new Error('The activated runtime is not executable.');
      const pointer: RuntimePointer = { name: releaseName, winePath, commit, installedAt: new Date().toISOString() };
      await fs.mkdir(this.status.runtimeRoot, { recursive: true });
      const pointerTmp = `${this.pointerFile()}.tmp`;
      await fs.writeFile(pointerTmp, JSON.stringify(pointer, null, 2), { mode: 0o600 });
      await fs.rename(pointerTmp, this.pointerFile());
      Object.assign(this.status, { installed: true, name: releaseName, winePath, commit, phase: 'Runtime is ready.', error: undefined });
      this.emitLog('runtime', `Active Wine: ${winePath}`);
      return winePath;
    } finally {
      await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  // The Nexus runtime is the official Proton snapshot with our
  // xgameruntime compatibility patches, published as a release asset. It is
  // a plain HTTPS download; no GitHub CLI authentication is needed. Launcher
  // AppImage releases share the same repository, so the newest release
  // carrying a runtime archive wins, not the overall latest release.
  setChannel(channel: RuntimeChannel): void {
    if (channel === this.channel) return;
    this.channel = channel;
    this.nexusArtifact = undefined;
    Object.assign(this.status, { channel, nexusAvailable: false, nexusName: undefined, nexusVersion: undefined, nexusError: undefined });
  }

  private async checkExperimental(): Promise<void> {
    let found: ReturnType<typeof pickExperimentalRuntime>, listed = false;
    const problems: string[] = [];
    const token = await this.githubToken();
    for (const repository of EXPERIMENTAL_REPOSITORIES) {
      let releases: GithubRelease[] | undefined;
      try {
        const response = await this.fetcher(`https://api.github.com/repos/${repository}/releases?per_page=30`, {
          headers: { Accept: 'application/vnd.github+json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, signal: AbortSignal.timeout(20_000) });
        if (response.ok) releases = await response.json() as GithubRelease[];
        else if ((response.status === 403 || response.status === 429) && response.headers.get('x-ratelimit-remaining') === '0') {
          const reset = Number(response.headers.get('x-ratelimit-reset'));
          problems.push(`GitHub's hourly API limit is used up${Number.isFinite(reset) && reset > 0 ? ` until ${new Date(reset * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}`);
        } else problems.push(`${repository}: HTTP ${response.status}`);
      } catch (error) { problems.push(`${repository}: ${(error as Error).message}`); }
      if (!releases) {
        // The release feed isn't counted against the API limit.
        try {
          const feed = await this.fetcher(`https://github.com/${repository}/releases.atom`, { signal: AbortSignal.timeout(20_000) });
          if (feed.ok) releases = experimentalReleasesFromFeed(await feed.text(), repository);
        } catch { /* Reported through problems. */ }
      }
      if (!releases) continue;
      listed = true;
      const pick = pickExperimentalRuntime(releases, repository);
      if (pick && (!found || pick.published > found.published)) found = pick;
    }
    if (!listed) throw new Error(`The experimental runtime list could not be read (${[...new Set(problems)].join('; ') || 'no response'}). Check your connection${token ? '' : ', or sign in with `gh auth login` to lift GitHub\'s limit'}, then try again.`);
    if (!found) throw new Error('No experimental Nexus runtime has been published yet.');
    const candidateResponse = await this.fetcher(found.candidateUrl, { signal: AbortSignal.timeout(20_000) });
    if (!candidateResponse.ok) throw new Error('The experimental runtime description could not be read.');
    const candidate = await candidateResponse.json() as { requiresBackendVersion?: unknown; files?: Array<{ name?: unknown }> };
    if (!Array.isArray(candidate.files) || !candidate.files.some(file => file.name === found.archive.name)) throw new Error('The experimental runtime description does not list its archive.');
    const need = typeof candidate.requiresBackendVersion === 'string' ? candidate.requiresBackendVersion : undefined;
    const have = this.backendVersion();
    if (need && have && !versionAtLeastText(have, need)) throw new Error(`The experimental runtime ${found.version} needs Nexus backend ${need} or newer (installed: ${have}). Update the backend first.`);
    this.nexusArtifact = { version: found.version, name: found.archive.name, url: found.archive.url, checksumName: found.checksum.name, checksumUrl: found.checksum.url };
    Object.assign(this.status, { nexusAvailable: true, nexusName: found.archive.name, nexusVersion: found.version, nexusError: undefined });
  }

  /** A GitHub token from the environment or a signed-in gh CLI, so API requests get the signed-in limit. */
  private async githubToken(): Promise<string | undefined> {
    const env = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
    if (env) return env;
    if (this.cachedGithubToken !== undefined) return this.cachedGithubToken || undefined;
    try {
      const result = await run('gh', ['auth', 'token', '--hostname', 'github.com'], { maxOutput: 10_000, stdoutOnly: true });
      const token = result.code === 0 ? result.output.trim() : '';
      this.cachedGithubToken = /^[A-Za-z0-9_]{20,255}$/.test(token) ? token : '';
    } catch { this.cachedGithubToken = ''; }
    return this.cachedGithubToken || undefined;
  }
  private cachedGithubToken: string | undefined;

  async checkNexus(): Promise<RuntimeStatus> {
    this.status.nexusChecking = true;
    this.status.nexusError = undefined;
    this.status.channel = this.channel;
    if (this.channel === 'experimental') {
      try { await this.checkExperimental(); }
      catch (error) {
        this.nexusArtifact = undefined;
        Object.assign(this.status, { nexusAvailable: false, nexusName: undefined, nexusVersion: undefined, nexusError: (error as Error).message });
      } finally { this.status.nexusChecking = false; }
      return this.current;
    }
    try {
      let found: StableRuntime | undefined, failure: Error | undefined;
      for (const repository of STABLE_REPOSITORIES) {
        try { found = await this.stableRuntimeFrom(repository); } catch (error) { failure = error as Error; }
        if (found) break;
      }
      if (!found && failure) throw failure;
      if (!found) throw new Error('No Nexus runtime release has been published yet.');
      this.nexusArtifact = {
        version: found.version,
        name: found.archive.name,
        url: found.archive.url,
        checksumName: found.checksum.name,
        checksumUrl: found.checksum.url,
      };
      Object.assign(this.status, { nexusAvailable: true, nexusName: found.archive.name, nexusVersion: found.version, nexusError: undefined });
    } catch (error) {
      this.nexusArtifact = undefined;
      Object.assign(this.status, { nexusAvailable: false, nexusName: undefined, nexusVersion: undefined, nexusError: (error as Error).message });
    } finally {
      this.status.nexusChecking = false;
    }
    return this.current;
  }

  private async downloadFile(url: string, target: string, progress?: { label: string; onStatus: () => void }): Promise<void> {
    const response = await this.fetcher(url, { signal: AbortSignal.timeout(600_000) });
    if (!response.ok || !response.body) throw new Error(`Download failed with HTTP ${response.status}.`);
    if (progress) await saveDownload(response, target, progress.label, text => { this.status.phase = text; progress.onStatus(); });
    else await pipeline(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream), createWriteStream(target));
  }

  async installNexus(onStatus: () => void): Promise<string> {
    if (this.isOperationActive()) throw new Error('The runtime cannot be changed while a Xodus operation is active.');
    if (!this.nexusArtifact) await this.checkNexus();
    const artifact = this.nexusArtifact;
    if (!artifact) throw new Error(this.status.nexusError ?? 'No Nexus runtime is available.');
    if (!this.status.prerequisites.tar || !this.status.prerequisites.sha512sum) throw new Error('tar or sha512sum is missing.');

    this.status.updating = true;
    this.status.error = undefined;
    onStatus();
    const staging = path.join(this.status.runtimeRoot, `.staging-${randomUUID()}`);
    const downloads = path.join(staging, 'downloads');
    try {
      await fs.mkdir(downloads, { recursive: true });
      this.setPhase(`Downloading the Nexus runtime ${artifact.version}…`, onStatus);
      await this.downloadFile(artifact.url, path.join(downloads, artifact.name), { label: `Downloading the Nexus runtime ${artifact.version}…`, onStatus });
      this.setPhase('Verifying the SHA-512 checksum…', onStatus);
      await this.downloadFile(artifact.checksumUrl, path.join(downloads, artifact.checksumName));
      const checksum = (await fs.readFile(path.join(downloads, artifact.checksumName), 'utf8')).trim().match(/^([a-f0-9]{128})[ \t]+\*?([^\r\n]+)$/i);
      if (!checksum || checksum[2] !== artifact.name) throw new Error('The SHA-512 file does not identify this Nexus runtime archive.');
      const result = await run('sha512sum', ['-c', artifact.checksumName], { cwd: downloads, maxOutput: 100_000 });
      if (result.code !== 0) throw new Error('Nexus runtime SHA-512 verification failed.');

      return await this.activateArchive(downloads, artifact.name, artifact.version, onStatus, nexusReleaseName(artifact.name));
    } catch (error) {
      this.status.error = (error as Error).message;
      throw error;
    } finally {
      this.status.updating = false;
      await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
      onStatus();
    }
  }

  async rollbackCloudSavePreview(onStatus: () => void): Promise<string> {
    if (this.isOperationActive()) throw new Error('The runtime cannot be changed while a Xodus operation is active.');
    const current = await this.readPointer();
    const baseName = current ? previewBaseRelease(current.name) : null;
    if (!current || !baseName) throw new Error('No cloud-save preview is active.');
    const winePath = path.join(this.status.runtimeRoot, 'releases', baseName, 'files', 'bin', 'wine');
    if (!await this.validateWine(winePath)) throw new Error('The previous runtime is missing or failed validation. The preview remains active.');
    this.status.updating = true;
    onStatus();
    try {
      const pointer: RuntimePointer = { ...current, name: baseName, winePath, installedAt: new Date().toISOString() };
      const temporary = `${this.pointerFile()}.tmp-${randomUUID()}`;
      await fs.writeFile(temporary, JSON.stringify(pointer, null, 2), { mode: 0o600 });
      await fs.rename(temporary, this.pointerFile());
      Object.assign(this.status, { name: baseName, winePath, phase: 'Previous runtime restored.', error: undefined });
      this.emitLog('runtime', `Restored Wine: ${winePath}`);
      return winePath;
    } finally {
      this.status.updating = false;
      onStatus();
    }
  }
}
