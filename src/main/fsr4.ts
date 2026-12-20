import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { constants, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fsr4Environment, normalizeFsr4, optiScalerValues, patchIni } from '../shared/fsr4.js';

/** OptiScaler release Nexus K installs; its archive is checked against GitHub's SHA-256 for that release asset. */
export const OPTISCALER_TAG = 'v0.9.5';
/** AMD's FSR 4 DLL from AMD's download server, newest first (as listed by the Proton upscaler manifest). */
const AMD_FSR4_DLLS = [
  'https://download.amd.com/dir/bin/amdxcffx64.dll/69A0952A304a000/amdxcffx64.dll',
  'https://download.amd.com/dir/bin/amdxcffx64.dll/6930960536b9000/amdxcffx64.dll',
];
const MANIFEST = '.nexus-fsr4.json';
const BACKUP = '.nexus-backup';
/** Package files that are documentation, not something the game loads. */
const skipped = (name: string) => /\.(txt|md|url|pdf)$/i.test(name) || name.toLowerCase() === 'optiscaler.ini';

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
type Extract = (archive: string, into: string) => Promise<void>;
type Log = (line: string) => void;
export interface Fsr4Files { optiscaler: string; amd: string }

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const exists = (file: string) => fs.lstat(file).then(() => true, () => false);

/** A 64-bit Windows DLL or EXE: MZ header, PE signature, AMD64 machine. */
export function isPe64(bytes: Uint8Array): boolean {
  if (bytes.length < 0x40 || bytes[0] !== 0x4d || bytes[1] !== 0x5a) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), offset = view.getUint32(0x3c, true);
  return offset + 6 <= bytes.length && view.getUint32(offset, true) === 0x4550 && view.getUint16(offset + 4, true) === 0x8664;
}

async function readLimited(response: Response, limit: number): Promise<Buffer> {
  const declared = Number(response.headers.get('content-length'));
  if (declared > limit) throw Error('The download is larger than expected.');
  const reader = response.body?.getReader();
  if (!reader) return Buffer.from(await response.arrayBuffer());
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) { await reader.cancel(); throw Error('The download is larger than expected.'); }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

async function inPath(command: string): Promise<string | undefined> {
  for (const dir of (process.env.PATH ?? '').split(path.delimiter).filter(Boolean)) {
    const file = path.join(dir, command);
    if (await fs.access(file, constants.X_OK).then(() => true, () => false)) return file;
  }
  return undefined;
}

/** Unpacks a .7z with whichever of 7-Zip or bsdtar is installed. */
export async function extract7z(archive: string, into: string): Promise<void> {
  const tools: [string, string[]][] = [
    ['7zz', ['x', '-y', '-bd', `-o${into}`, archive]], ['7z', ['x', '-y', '-bd', `-o${into}`, archive]],
    ['7za', ['x', '-y', '-bd', `-o${into}`, archive]], ['bsdtar', ['-xf', archive, '-C', into]],
  ];
  for (const [command, args] of tools) {
    const binary = await inPath(command);
    if (!binary) continue;
    await new Promise<void>((resolve, reject) => {
      const child = spawn(binary, args, { stdio: 'ignore' });
      const timer = setTimeout(() => child.kill('SIGKILL'), 180_000);
      child.on('error', reject);
      child.on('exit', code => { clearTimeout(timer); if (code === 0) resolve(); else reject(Error(`${command} could not unpack OptiScaler (exit ${code}).`)); });
    });
    return;
  }
  throw Error('Unpacking OptiScaler needs 7-Zip or bsdtar. Install the 7zip (or p7zip) package, or libarchive-tools, then press Play again.');
}

/** Regular files only (no links), relative to `root`, within sane limits. */
async function packageFiles(root: string, prefix = '', found: string[] = [], budget = { bytes: 0 }): Promise<string[]> {
  for (const entry of await fs.readdir(path.join(root, prefix), { withFileTypes: true })) {
    const relative = path.join(prefix, entry.name);
    if (entry.isDirectory()) await packageFiles(root, relative, found, budget);
    else if (entry.isFile()) {
      budget.bytes += (await fs.stat(path.join(root, relative))).size;
      found.push(relative);
    } else throw Error('The OptiScaler package contains a link or special file.');
    if (found.length > 400 || budget.bytes > 768 * 1024 * 1024) throw Error('The OptiScaler package is larger than expected.');
  }
  return found;
}

/** Valve's Proton ships a newer FSR 4 DLL than AMD's server; use Steam's copy when there is one. */
export async function steamFsr4Dll(home: string): Promise<string | undefined> {
  const roots = ['.steam/root', '.local/share/Steam', '.var/app/com.valvesoftware.Steam/.local/share/Steam'].map(root => path.join(home, root, 'steamapps', 'common'));
  let best: { file: string; time: number } | undefined;
  for (const root of roots) {
    const names = await fs.readdir(root).catch(() => [] as string[]);
    for (const name of names.filter(name => name.startsWith('Proton'))) {
      const file = path.join(root, name, 'contrib', 'amdxcffx64.dll');
      const stat = await fs.stat(file).catch(() => undefined);
      if (stat?.isFile() && stat.size < 128 * 1024 * 1024 && (!best || stat.mtimeMs > best.time)) best = { file, time: stat.mtimeMs };
    }
  }
  return best?.file;
}

async function writeAtomic(target: string, bytes: Uint8Array): Promise<void> {
  const temporary = `${target}.nexus-${randomUUID()}`;
  try { await fs.writeFile(temporary, bytes, { flag: 'wx', mode: 0o644 }); await fs.rename(temporary, target); }
  finally { await fs.rm(temporary, { force: true }); }
}

/** OptiScaler and AMD's FSR 4 DLL, downloaded once into Nexus K's data folder. */
export class Fsr4Assets {
  private preparing?: Promise<Fsr4Files>;
  constructor(private readonly options: { root: string; fetcher: Fetcher; extract?: Extract; home?: string }) {}

  get(log: Log): Promise<Fsr4Files> {
    this.preparing ??= (async () => ({ optiscaler: await this.optiScaler(log), amd: await this.amdDll(log) }))().finally(() => { this.preparing = undefined; });
    return this.preparing;
  }

  private async download(url: string, limit: number, accept = 'application/octet-stream'): Promise<Buffer> {
    const response = await this.options.fetcher(url, { headers: { Accept: accept, 'User-Agent': 'Xodus-Nexus-K' }, signal: AbortSignal.timeout(180_000) });
    if (!response.ok) throw Error(`HTTP ${response.status}`);
    return readLimited(response, limit);
  }

  private async optiScaler(log: Log): Promise<string> {
    const target = path.join(this.options.root, `optiscaler-${OPTISCALER_TAG}`);
    if (await exists(path.join(target, 'OptiScaler.dll'))) return target;
    log(`Downloading OptiScaler ${OPTISCALER_TAG}…`);
    const release = JSON.parse((await this.download(`https://api.github.com/repos/optiscaler/OptiScaler/releases/tags/${OPTISCALER_TAG}`, 2 * 1024 * 1024, 'application/vnd.github+json')).toString('utf8'));
    const asset = Array.isArray(release?.assets) ? release.assets.find((item: any) => typeof item?.name === 'string' && /^OptiScaler[\w.+-]*\.7z$/i.test(item.name)) : undefined;
    const url = asset?.browser_download_url, digest = typeof asset?.digest === 'string' ? /^sha256:([0-9a-f]{64})$/i.exec(asset.digest)?.[1] : undefined;
    if (typeof url !== 'string' || !url.startsWith('https://github.com/optiscaler/OptiScaler/releases/download/')) throw Error('The OptiScaler download could not be found.');
    if (!digest) throw Error('GitHub did not list a checksum for the OptiScaler download, so Nexus K did not use it.');
    const bytes = await this.download(url, 256 * 1024 * 1024);
    if (sha256(bytes) !== digest.toLowerCase()) throw Error('The OptiScaler download is damaged (checksum mismatch). Try again.');
    await fs.mkdir(this.options.root, { recursive: true });
    const work = path.join(this.options.root, `.optiscaler-${randomUUID()}`);
    try {
      const archive = path.join(work, 'optiscaler.7z'), out = path.join(work, 'files');
      await fs.mkdir(out, { recursive: true });
      await fs.writeFile(archive, bytes);
      await (this.options.extract ?? extract7z)(archive, out);
      const files = await packageFiles(out);
      // Some packages wrap everything in one folder.
      const top = files.find(file => path.basename(file).toLowerCase() === 'optiscaler.dll' && path.dirname(file).split(path.sep).length <= 1);
      if (!top || !isPe64(await fs.readFile(path.join(out, top)))) throw Error('The OptiScaler download has no 64-bit OptiScaler.dll.');
      await fs.rm(target, { recursive: true, force: true });
      await fs.rename(path.join(out, path.dirname(top)), target);
      return target;
    } finally { await fs.rm(work, { recursive: true, force: true }); }
  }

  private async amdDll(log: Log): Promise<string> {
    const target = path.join(this.options.root, 'amdxcffx64.dll');
    await fs.mkdir(this.options.root, { recursive: true });
    const steam = await steamFsr4Dll(this.options.home ?? os.homedir());
    if (steam) {
      const bytes = await fs.readFile(steam);
      if (isPe64(bytes)) {
        if (!(await fs.readFile(target).catch(() => undefined))?.equals(bytes)) { await writeAtomic(target, bytes); log(`Using the FSR 4 DLL from Steam: ${steam}`); }
        return target;
      }
    }
    if (isPe64(await fs.readFile(target).catch(() => Buffer.alloc(0)))) return target;
    for (const url of AMD_FSR4_DLLS) {
      try {
        log('Downloading AMD’s FSR 4 DLL…');
        const bytes = await this.download(url, 128 * 1024 * 1024);
        if (!isPe64(bytes)) throw Error('not a 64-bit DLL');
        await writeAtomic(target, bytes);
        return target;
      } catch (error) { log(`AMD FSR 4 DLL download failed (${(error as Error).message}).`); }
    }
    throw Error('AMD’s FSR 4 DLL could not be downloaded. Check your connection and press Play again.');
  }
}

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

/**
 * Before each launch: installs OptiScaler (as dxgi.dll) and its settings next to the game's executable and
 * AMD's FSR 4 DLL in the game's own prefix, or removes them when FSR 4 is off. Returns the game's extra environment.
 */
export async function prepareFsr4(options: {
  settings: unknown; gameRoot: string; executable?: string; prefix: string; assets: Pick<Fsr4Assets, 'get'>; log: Log;
}): Promise<Record<string, string>> {
  const settings = normalizeFsr4(options.settings);
  const directory = executableDirectory(options.gameRoot, options.executable);
  const previous = await readManifest(directory);
  if (!settings.enabled) {
    if (previous) { await removeFiles(directory, options.prefix, previous, new Set(), options.log); await fs.rm(path.join(directory, MANIFEST), { force: true }); options.log('FSR 4 is off: removed OptiScaler from the game folder.'); }
    return {};
  }
  const { optiscaler, amd } = await options.assets.get(options.log);
  const files: Manifest['files'] = [];
  const known = new Map(previous?.files.map(file => [file.path.toLowerCase(), file]) ?? []);
  const place = async (relative: string, bytes: Uint8Array) => {
    const target = path.join(directory, relative), ours = known.get(relative.toLowerCase());
    await fs.mkdir(path.dirname(target), { recursive: true });
    // Keep a game's own file of the same name, once, so turning FSR 4 off restores it.
    let backup = ours?.backup ?? false;
    if (!ours && await exists(target)) { if (!await exists(target + BACKUP)) await fs.rename(target, target + BACKUP); backup = true; }
    await writeAtomic(target, bytes);
    files.push({ path: relative, sha256: sha256(bytes), backup });
  };
  for (const relative of await packageFiles(optiscaler)) {
    if (skipped(path.basename(relative))) continue;
    // OptiScaler loads as the game's dxgi.dll; Nexus K's dxgi=n override finds it before the system one.
    await place(relative.toLowerCase() === 'optiscaler.dll' ? 'dxgi.dll' : relative, await fs.readFile(path.join(optiscaler, relative)));
  }
  const ini = await fs.readFile(path.join(optiscaler, 'OptiScaler.ini'), 'utf8').catch(() => '');
  await place('OptiScaler.ini', Buffer.from(patchIni(ini, optiScalerValues(settings)), 'utf8'));
  const dll = await fs.readFile(amd), system32 = path.join(options.prefix, 'drive_c/windows/system32');
  await fs.mkdir(system32, { recursive: true });
  await writeAtomic(path.join(system32, 'amdxcffx64.dll'), dll);
  if (previous) await removeFiles(directory, options.prefix, previous, new Set([...files.map(file => file.path.toLowerCase()), '|system32']), options.log);
  await writeAtomic(path.join(directory, MANIFEST), Buffer.from(JSON.stringify({ schema: 1, files, system32: sha256(dll) } satisfies Manifest)));
  options.log(`FSR 4 is on: OptiScaler ${OPTISCALER_TAG} in ${directory} (open its menu in game with Insert).`);
  return fsr4Environment(settings);
}
