import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Upstream stopped publishing backends at 0.2.14. Nexus K builds the same recipe plus its own
// patches (party visibility) and publishes backend-v* releases from this repository.
export const BACKEND_REPOSITORY = 'BounciestSky152/xodus-nexus-k';
export const backendAssets = fileURLToPath(new URL('../../assets/', import.meta.url));
const lockBytes = readFileSync(new URL('../../assets/backend-source.lock.json', import.meta.url));
export const backendLock = JSON.parse(lockBytes.toString()) as {
  schema: number; version: string; repository: string; commit: string; rust: string;
  cargoLockSha256: string; patchId: string; compatibility: string;
  patches: Array<{ file: string; sha256: string }>;
};
export const backendRecipeSha256 = createHash('sha256').update(lockBytes).digest('hex');
// The launcher accepts any stable backend release at or above this version, so
// backend updates no longer require a new launcher release. This fork builds its
// backend source ahead of upstream's published releases, so the floor is the
// oldest published release on the same compatibility line, not backendLock.version.
export const minimumBackendVersion = '0.2.9';
// Launch protocols this launcher can Play with: the v25 line that both upstream's
// last releases and this fork's builds use. Releases on any other protocol are
// skipped instead of installed.
export const supportedRunPatches: ReadonlySet<string> = new Set([backendLock.compatibility, 'linux-run-v25']);
export const backendPackageName = (version: string) => `xodus-nexus-backend-${version}-linux-x86_64`;

export function compareVersions(a: string, b: string): number {
  const [aMajor, aMinor, aPatch] = a.split('.').map(Number);
  const [bMajor, bMinor, bPatch] = b.split('.').map(Number);
  return (aMajor - bMajor) || (aMinor - bMinor) || (aPatch - bPatch);
}

export interface BackendPackageManifest {
  schema: number; version: string; commit: string; recipeSha256: string;
  compatibility: string; platform: string; arch: string;
  archive: string; archiveSha512: string;
  files: Record<string, string>;
  authUi: 'electron';
}

export function validateBackendManifest(value: unknown): BackendPackageManifest {
  const item = value as BackendPackageManifest | undefined;
  if (!item || item.schema !== 1 || item.authUi !== 'electron' || !/^\d+\.\d+\.\d+$/.test(item.version ?? '') ||
      compareVersions(item.version, minimumBackendVersion) < 0 ||
      !/^[a-f0-9]{40}$/.test(item.commit ?? '') || !/^[a-f0-9]{64}$/.test(item.recipeSha256 ?? '') ||
      typeof item.compatibility !== 'string' || !item.compatibility.trim() ||
      item.platform !== 'linux' || item.arch !== 'x64' ||
      item.archive !== `${backendPackageName(item.version)}.tar.xz` || !/^[a-f0-9]{128}$/.test(item.archiveSha512 ?? '') ||
      !item.files || Object.keys(item.files).sort().join(',') !== 'LICENSE,xodus-cli,xodus-service' ||
      Object.values(item.files).some(hash => typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash))) {
    throw new Error('The backend package manifest is not a valid compatible release.');
  }
  return item;
}

export function backendAssetUrl(tag: string, name: string, url: unknown): string {
  // GitHub reports a renamed or transferred repository under its new owner/name;
  // the release itself still comes from BACKEND_REPOSITORY's API listing.
  const suffix = `/releases/download/${encodeURIComponent(tag)}/${name}`;
  const repository = typeof url === 'string' && url.startsWith('https://github.com/') && url.endsWith(suffix)
    ? url.slice('https://github.com/'.length, -suffix.length) : '';
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(repository)) throw new Error('Unexpected backend release asset URL.');
  return url as string;
}

export function validateBackendArchive(entries: string[], verbose: string[], packageName = backendPackageName(backendLock.version)): void {
  const expected = new Set([`${packageName}/`, ...['xodus-cli', 'xodus-service', 'LICENSE'].map(name => `${packageName}/${name}`)]);
  if (entries.length !== expected.size || entries.some(name => !expected.delete(name)) ||
      verbose.length !== entries.length || verbose.some(line => {
        const size = line.match(/^[-d]\S*\s+\S+\s+(\d+)\s/);
        return !size || Number(size[1]) > 256 * 1024 * 1024;
      })) {
    throw new Error('Unsafe backend archive: only the package directory and regular binaries/license are allowed.');
  }
}
