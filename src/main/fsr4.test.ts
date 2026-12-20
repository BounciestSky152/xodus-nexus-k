import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { executableDirectory, Fsr4Assets, isPe64, prepareFsr4, steamFsr4Dll } from './fsr4.js';

function pe(tag: string): Buffer {
  const bytes = Buffer.alloc(0x80);
  bytes.write('MZ', 0, 'latin1'); bytes.writeUInt32LE(0x40, 0x3c); bytes.write('PE\0\0', 0x40, 'latin1'); bytes.writeUInt16LE(0x8664, 0x44);
  return Buffer.concat([bytes, Buffer.from(tag)]);
}
const roots: string[] = [];
async function temp(): Promise<string> { const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-fsr4-')); roots.push(dir); return dir; }
afterEach(async () => { for (const dir of roots.splice(0)) await fs.rm(dir, { recursive: true, force: true }); });
const log = () => {};

async function setup() {
  const root = await temp(), game = path.join(root, 'game'), prefix = path.join(root, 'pfx'), optiscaler = path.join(root, 'opti'), amd = path.join(root, 'amdxcffx64.dll');
  await fs.mkdir(path.join(game, 'Bin'), { recursive: true });
  await fs.mkdir(path.join(optiscaler, 'D3D12_Optiscaler'), { recursive: true });
  await fs.writeFile(path.join(optiscaler, 'OptiScaler.dll'), pe('opti'));
  await fs.writeFile(path.join(optiscaler, 'amd_fidelityfx_dx12.dll'), pe('ffx-new'));
  await fs.writeFile(path.join(optiscaler, 'D3D12_Optiscaler', 'D3D12Core.dll'), pe('core'));
  await fs.writeFile(path.join(optiscaler, 'OptiScaler.ini'), '[FSR]\nFsr4Preset=auto\n[UpscaleRatio]\nUpscaleRatioOverrideEnabled=auto\nUpscaleRatioOverrideValue=auto\n');
  await fs.writeFile(path.join(optiscaler, '!! EXTRACT ALL FILES TO GAME FOLDER !!.txt'), 'readme');
  await fs.writeFile(amd, pe('fsr4'));
  // The game ships its own FSR 3.1 DLL.
  await fs.writeFile(path.join(game, 'Bin', 'amd_fidelityfx_dx12.dll'), pe('ffx-game'));
  const assets = { get: async () => ({ optiscaler, amd }) };
  return { game, prefix, assets, bin: path.join(game, 'Bin') };
}

describe('FSR 4 through OptiScaler', () => {
  it('installs OptiScaler next to the executable with the chosen preset and internal resolution, then removes it cleanly', async () => {
    const { game, prefix, assets, bin } = await setup();
    const settings = { enabled: true, preset: 'performance', renderScale: 50, model: 'auto', watermark: false };
    const env = await prepareFsr4({ settings, gameRoot: game, executable: 'Bin\\Game.exe', prefix, assets, log });
    expect(env).toEqual({ FSR4_UPGRADE: '1' });
    expect((await fs.readFile(path.join(bin, 'dxgi.dll'))).toString()).toContain('opti');
    expect((await fs.readFile(path.join(bin, 'amd_fidelityfx_dx12.dll'))).toString()).toContain('ffx-new');
    expect((await fs.readFile(path.join(bin, 'amd_fidelityfx_dx12.dll.nexus-backup'))).toString()).toContain('ffx-game');
    expect(await fs.readFile(path.join(bin, 'D3D12_Optiscaler', 'D3D12Core.dll'))).toBeTruthy();
    const ini = await fs.readFile(path.join(bin, 'OptiScaler.ini'), 'utf8');
    expect(ini).toContain('Fsr4Preset=3');
    expect(ini).toContain('UpscaleRatioOverrideEnabled=true');
    expect(ini).toContain('UpscaleRatioOverrideValue=2.000');
    expect(ini).toContain('Dx12Upscaler=ffx');
    await expect(fs.access(path.join(bin, '!! EXTRACT ALL FILES TO GAME FOLDER !!.txt'))).rejects.toThrow();
    expect((await fs.readFile(path.join(prefix, 'drive_c/windows/system32/amdxcffx64.dll'))).toString()).toContain('fsr4');

    // Changing the preset rewrites the settings without backing up Nexus K's own files.
    await prepareFsr4({ settings: { ...settings, preset: 'quality', renderScale: 0 }, gameRoot: game, executable: 'Bin\\Game.exe', prefix, assets, log });
    const updated = await fs.readFile(path.join(bin, 'OptiScaler.ini'), 'utf8');
    expect(updated).toContain('Fsr4Preset=1');
    expect(updated).toContain('UpscaleRatioOverrideEnabled=false');
    expect((await fs.readFile(path.join(bin, 'amd_fidelityfx_dx12.dll.nexus-backup'))).toString()).toContain('ffx-game');

    expect(await prepareFsr4({ settings: { ...settings, enabled: false }, gameRoot: game, executable: 'Bin\\Game.exe', prefix, assets, log })).toEqual({});
    expect((await fs.readdir(bin)).sort()).toEqual(['amd_fidelityfx_dx12.dll']);
    expect((await fs.readFile(path.join(bin, 'amd_fidelityfx_dx12.dll'))).toString()).toContain('ffx-game');
    await expect(fs.access(path.join(prefix, 'drive_c/windows/system32/amdxcffx64.dll'))).rejects.toThrow();
  });

  it('leaves files that changed since Nexus K added them', async () => {
    const { game, prefix, assets, bin } = await setup();
    const settings = { enabled: true, preset: 'game', renderScale: 0, model: 'auto', watermark: false };
    await prepareFsr4({ settings, gameRoot: game, executable: 'Bin/Game.exe', prefix, assets, log });
    await fs.writeFile(path.join(bin, 'dxgi.dll'), 'replaced by a game update');
    await prepareFsr4({ settings: { ...settings, enabled: false }, gameRoot: game, executable: 'Bin/Game.exe', prefix, assets, log });
    expect(await fs.readFile(path.join(bin, 'dxgi.dll'), 'utf8')).toBe('replaced by a game update');
  });

  it('does nothing for games that never used FSR 4, and refuses executables outside the game', async () => {
    const { game, prefix, bin } = await setup();
    const assets = { get: async () => { throw Error('should not download'); } };
    expect(await prepareFsr4({ settings: undefined, gameRoot: game, executable: 'Bin/Game.exe', prefix, assets, log })).toEqual({});
    expect(await fs.readdir(bin)).toEqual(['amd_fidelityfx_dx12.dll']);
    expect(() => executableDirectory(game, '..\\..\\evil.exe')).toThrow('outside the game folder');
    expect(executableDirectory(game, undefined)).toBe(game);
  });
});

describe('FSR 4 downloads', () => {
  it('downloads the pinned OptiScaler release only when GitHub’s checksum matches', async () => {
    const root = await temp(), archive = Buffer.from('7z archive');
    const digest = createHash('sha256').update(archive).digest('hex');
    const requests: string[] = [];
    let listed = digest;
    const fetcher = async (url: string) => {
      requests.push(url);
      if (url.includes('api.github.com')) return new Response(JSON.stringify({ assets: [{ name: 'notes.txt' }, { name: 'OptiScaler_0.9.5.7z', digest: `sha256:${listed}`, browser_download_url: 'https://github.com/optiscaler/OptiScaler/releases/download/v0.9.5/OptiScaler_0.9.5.7z' }] }));
      if (url.includes('download.amd.com')) return new Response(pe('amd'));
      return new Response(archive);
    };
    const extract = async (_file: string, into: string) => { await fs.mkdir(path.join(into, 'OptiScaler'), { recursive: true }); await fs.writeFile(path.join(into, 'OptiScaler', 'OptiScaler.dll'), pe('opti')); };
    const files = await new Fsr4Assets({ root, fetcher, extract, home: root }).get(() => {});
    expect(isPe64(await fs.readFile(path.join(files.optiscaler, 'OptiScaler.dll')))).toBe(true);
    expect((await fs.readFile(files.amd)).toString()).toContain('amd');
    expect(requests.filter(url => url.includes('github')).length).toBe(2);
    // Cached: no new downloads.
    await new Fsr4Assets({ root, fetcher, extract, home: root }).get(() => {});
    expect(requests.length).toBe(3);

    const other = await temp();
    listed = '0'.repeat(64);
    await expect(new Fsr4Assets({ root: other, fetcher, extract, home: other }).get(() => {})).rejects.toThrow('checksum mismatch');
  });

  it('prefers the FSR 4 DLL that Steam’s Proton ships', async () => {
    const home = await temp();
    const contrib = path.join(home, '.local/share/Steam/steamapps/common/Proton - Experimental/contrib');
    await fs.mkdir(contrib, { recursive: true });
    await fs.writeFile(path.join(contrib, 'amdxcffx64.dll'), pe('valve'));
    expect(await steamFsr4Dll(home)).toBe(path.join(contrib, 'amdxcffx64.dll'));
    expect(await steamFsr4Dll(await temp())).toBeUndefined();
    expect(isPe64(Buffer.from('MZ not really'))).toBe(false);
  });
});
