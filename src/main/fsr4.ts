import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

/**
 * FSR 4 through OptiScaler was replaced by FSR 1 through gamescope. This only takes back out what
 * earlier versions of Nexus K put in a game folder and prefix for FSR 4, restoring replaced files.
 */
const MANIFEST = '.nexus-fsr4.json';
const BACKUP = '.nexus-backup';
type Log = (line: string) => void;
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const exists = (file: string) => fs.lstat(file).then(() => true, () => false);

interface Manifest { schema: 1; files: { path: string; sha256: string; backup: boolean }[]; system32?: string }

async function readManifest(directory: string): Promise<Manifest | undefined> {
  const text = await fs.readFile(path.join(directory, MANIFEST), 'utf8').catch(() => undefined);
  if (!text) return undefined;
  const value = JSON.parse(text) as Manifest;
  if (value?.schema !== 1 || !Array.isArray(value.files) || !value.files.every(file => typeof file?.path === 'string' && typeof file.sha256 === 'string' && !path.isAbsolute(file.path) && !file.path.split(/[\\/]/).includes('..')))
    throw Error('The FSR 4 file list in the game folder is damaged.');
  return value;
}

/** Folder of the game's executable, which must be inside the game. */
export function executableDirectory(gameRoot: string, executable?: string): string {
  if (!executable) return gameRoot;
  const directory = path.dirname(path.resolve(gameRoot, executable.replace(/\\/g, '/')));
  const relative = path.relative(gameRoot, directory);
  if (relative.startsWith('..') || path.isAbsolute(relative)) throw Error('The game executable is outside the game folder.');
  return directory;
}

/** Removes what Nexus K put in the game for FSR 4, keeps anything changed since, and restores replaced files. */
async function removeFiles(directory: string, prefix: string, manifest: Manifest, keep: Set<string>, log: Log): Promise<void> {
  for (const file of manifest.files) {
    if (keep.has(file.path.toLowerCase())) continue;
    const target = path.join(directory, file.path);
    const current = await fs.readFile(target).catch(() => undefined);
    if (current && sha256(current) !== file.sha256) { log(`FSR 4: left ${file.path} in place because it changed since Nexus K added it.`); continue; }
    await fs.rm(target, { force: true });
    if (file.backup && await exists(target + BACKUP)) await fs.rename(target + BACKUP, target);
    // Folders that came with OptiScaler go too once empty.
    for (let folder = path.dirname(file.path); folder !== '.' && folder !== path.sep; folder = path.dirname(folder))
      if (!await fs.rmdir(path.join(directory, folder)).then(() => true, () => false)) break;
  }
  if (manifest.system32 && !keep.has('|system32')) {
    const dll = path.join(prefix, 'drive_c/windows/system32/amdxcffx64.dll');
    const current = await fs.readFile(dll).catch(() => undefined);
    if (current && sha256(current) === manifest.system32) await fs.rm(dll, { force: true });
  }
}

/** Before each launch: removes OptiScaler and AMD's FSR 4 DLL if an earlier version installed them. */
export async function removeOldFsr4(options: { gameRoot: string; executable?: string; prefix: string; log: Log }): Promise<void> {
  const directory = executableDirectory(options.gameRoot, options.executable);
  const previous = await readManifest(directory);
  if (!previous) return;
  await removeFiles(directory, options.prefix, previous, new Set(), options.log);
  await fs.rm(path.join(directory, MANIFEST), { force: true });
  options.log('Removed OptiScaler (FSR 4) from the game folder; FSR upscaling now runs through gamescope.');
}
