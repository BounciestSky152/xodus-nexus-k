import { constants, promises as fs } from 'node:fs';
import { contentLength, progressReporter } from './transfer-progress.js';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { run } from './process.js';
import {
  BACKEND_REPOSITORY, backendPackageName, backendAssetUrl, compareVersions, minimumBackendVersion, supportedRunPatches,
  validateBackendManifest, validateBackendArchive, type BackendPackageManifest,
} from './backend-package.js';

export interface BackendArtifact { tag: string; manifest: BackendPackageManifest; archiveUrl: string }

// GitHub's release CDN sometimes answers 5xx or 429 for a moment; retry those briefly.
const retryStatuses = new Set([429, 500, 502, 503, 504]);
export async function fetchWithRetry(url: string, fetcher: typeof fetch, timeoutMs: number,
  delays: number[] = [1_000, 3_000]): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    let response: Response | undefined;
    try { response = await fetcher(url, { signal: AbortSignal.timeout(timeoutMs) }); }
    catch (error) { if (attempt >= delays.length) throw error; }
    if (response && (!retryStatuses.has(response.status) || attempt >= delays.length)) return response;
    await response?.body?.cancel().catch(() => undefined);
    await new Promise(resolve => setTimeout(resolve, delays[attempt]));
  }
}

async function bytes(url: string, fetcher: typeof fetch, limit: number): Promise<Buffer> {
  const response = await fetchWithRetry(url, fetcher, 60_000);
  if (!response.ok || !response.body) throw new Error(`Backend download failed (HTTP ${response.status}).`);
  const parts: Uint8Array[] = [];
  const reader = response.body.getReader();
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.length;
      if (size > limit) throw new Error('Backend metadata exceeds the download limit.');
      parts.push(chunk.value);
    }
  } finally { await reader.cancel(); }
  return Buffer.concat(parts);
}

export async function discoverBackend(fetcher: typeof fetch): Promise<BackendArtifact> {
  const releases = JSON.parse((await bytes(`https://api.github.com/repos/${BACKEND_REPOSITORY}/releases?per_page=100`, fetcher, 2_000_000)).toString()) as Array<{
    tag_name?: string; draft?: boolean; prerelease?: boolean;
    assets?: Array<{ name?: string; browser_download_url?: string }>;
  }>;
  if (!Array.isArray(releases)) throw new Error('Invalid backend release list.');
  // The Electron-hosted backend requires the updated launcher. Take the newest
  // release whose launch protocol this launcher supports.
  const candidates = releases.flatMap(item => {
    const match = /^backend-v(\d+\.\d+\.\d+)$/.exec(item.tag_name ?? '');
    return !item.draft && !item.prerelease && match && compareVersions(match[1], minimumBackendVersion) >= 0
      ? [{ tag: item.tag_name!, version: match[1], release: item }] : [];
  }).sort((a, b) => compareVersions(b.version, a.version));
  if (!candidates.length) throw new Error('No compatible Nexus backend release has been published yet.');
  for (const selected of candidates.slice(0, 8)) {
    const tag = selected.tag;
    const packageName = backendPackageName(selected.version);
    const asset = (name: string) => backendAssetUrl(tag, name, selected.release.assets?.find(item => item.name === name)?.browser_download_url);
    const archive = `${packageName}.tar.xz`;
    const manifest = validateBackendManifest(JSON.parse((await bytes(asset(`${packageName}.manifest.json`), fetcher, 100_000)).toString()));
    if (manifest.version !== selected.version) throw new Error('The backend release does not match its manifest.');
    if (!supportedRunPatches.has(manifest.compatibility)) continue;
    const checksum = (await bytes(asset(`${packageName}.sha512sum`), fetcher, 1000)).toString().trim();
    if (checksum !== `${manifest.archiveSha512}  ${archive}`) throw new Error('Backend SHA-512 manifest mismatch.');
    // Distribution must include the matching corresponding source, not just binaries.
    asset(`${packageName}-source.tar.xz`);
    asset(`${packageName}-source.sha512sum`);
    return { tag, manifest, archiveUrl: asset(archive) };
  }
  throw new Error('No compatible Nexus backend release has been published yet. Newer backends need a launcher update.');
}

export async function installBackend(
  managedRoot: string, artifact: BackendArtifact, fetcher: typeof fetch,
  validate: (cli: string) => Promise<void>, assertIdle: () => Promise<void>,
  phase: (message: string) => void, runner: typeof run = run,
  progress: (message: string) => void = phase,
): Promise<string> {
  if (process.platform !== 'linux' || process.arch !== 'x64') throw new Error('The prebuilt backend currently supports x86_64 Linux only.');
  await assertIdle();
  const manifest = validateBackendManifest(artifact.manifest);
  const staging = path.join(managedRoot, `.download-${randomUUID()}`);
  await fs.mkdir(staging, { recursive: true });
  try {
    phase('Downloading the Nexus backend…');
    const archive = path.join(staging, manifest.archive);
    const response = await fetchWithRetry(artifact.archiveUrl, fetcher, 300_000);
    if (!response.ok || !response.body) throw new Error(`Backend download failed (HTTP ${response.status}).`);
    const reader = response.body.getReader();
    const file = await fs.open(archive, 'wx');
    const hash = createHash('sha512');
    let size = 0;
    const report = progressReporter('Downloading the Nexus backend…', contentLength(response), progress);
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.length;
        if (size > 256 * 1024 * 1024) throw new Error('Backend archive exceeds the download limit.');
        hash.update(chunk.value);
        await file.writeFile(chunk.value);
        report(size);
      }
    } finally { await file.close(); await reader.cancel(); }
    phase('Verifying the backend checksum and archive…');
    if (hash.digest('hex') !== manifest.archiveSha512) throw new Error('Backend SHA-512 verification failed.');
    const listing = await runner('tar', ['-tJf', archive], { maxOutput: 100_000 });
    const verbose = await runner('tar', ['-tvJf', archive], { maxOutput: 100_000 });
    if (listing.code !== 0 || verbose.code !== 0) throw new Error('The backend archive is invalid.');
    const packageName = backendPackageName(manifest.version);
    validateBackendArchive(listing.output.trimEnd().split('\n'), verbose.output.trimEnd().split('\n'), packageName);
    const extracted = path.join(staging, 'extracted');
    await fs.mkdir(extracted);
    const result = await runner('tar', ['-xJf', archive, '--no-same-owner', '--no-same-permissions', '-C', extracted]);
    if (result.code !== 0) throw new Error('Backend extraction failed.');
    const candidate = path.join(extracted, packageName);
    const verifyFiles = async (root: string) => {
      for (const [name, expected] of Object.entries(manifest.files)) {
        const target = path.join(root, name);
        if (!(await fs.lstat(target)).isFile() || createHash('sha256').update(await fs.readFile(target)).digest('hex') !== expected) {
          throw new Error(`Backend file verification failed: ${name}`);
        }
      }
      for (const name of ['xodus-cli', 'xodus-service']) {
        const header = await fs.readFile(path.join(root, name));
        if (header.length < 64 || header.subarray(0, 4).toString('hex') !== '7f454c46' || header[4] !== 2 || header[5] !== 1 || header.readUInt16LE(18) !== 62) {
          throw new Error('The backend binary is not a Linux x86_64 ELF executable.');
        }
        await fs.chmod(path.join(root, name), 0o755);
        await fs.access(path.join(root, name), constants.X_OK);
      }
      // Never execute xodus-service --help: it starts keychain/device auth.
      await validate(path.join(root, 'xodus-cli'));
    };
    phase('Checking backend commands and runtime libraries…');
    await verifyFiles(candidate);
    await assertIdle();
    const release = path.join(managedRoot, 'releases', `${packageName}-${manifest.archiveSha512.slice(0, 16)}`);
    await fs.mkdir(path.dirname(release), { recursive: true });
    try { await fs.rename(candidate, release); }
    catch (error) {
      if (!['EEXIST', 'ENOTEMPTY'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
      await verifyFiles(release);
    }
    await fs.writeFile(path.join(release, 'metadata.json'), JSON.stringify(manifest, null, 2));
    return path.join(release, 'xodus-cli');
  } finally { await fs.rm(staging, { recursive: true, force: true }); }
}
