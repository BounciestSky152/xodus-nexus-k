import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { executableDirectory, removeOldFsr4 } from './fsr4.js';

const roots: string[] = [];
afterEach(async () => { for (const dir of roots.splice(0)) await fs.rm(dir, { recursive: true, force: true }); });
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

it('removes OptiScaler left by earlier versions, restores the game’s own file, and keeps changed files', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-fsr4-')); roots.push(root);
  const bin = path.join(root, 'game', 'Bin'), prefix = path.join(root, 'pfx'), system32 = path.join(prefix, 'drive_c/windows/system32');
  await fs.mkdir(path.join(bin, 'D3D12_Optiscaler'), { recursive: true }); await fs.mkdir(system32, { recursive: true });
  await fs.writeFile(path.join(bin, 'dxgi.dll'), 'opti');
  await fs.writeFile(path.join(bin, 'D3D12_Optiscaler', 'D3D12Core.dll'), 'core');
  await fs.writeFile(path.join(bin, 'amd_fidelityfx_dx12.dll'), 'ffx-new');
  await fs.writeFile(path.join(bin, 'amd_fidelityfx_dx12.dll.nexus-backup'), 'ffx-game');
  await fs.writeFile(path.join(bin, 'OptiScaler.ini'), 'edited by the user');
  await fs.writeFile(path.join(system32, 'amdxcffx64.dll'), 'fsr4');
  await fs.writeFile(path.join(bin, '.nexus-fsr4.json'), JSON.stringify({ schema: 1, system32: sha('fsr4'), files: [
    { path: 'dxgi.dll', sha256: sha('opti'), backup: false }, { path: 'D3D12_Optiscaler/D3D12Core.dll', sha256: sha('core'), backup: false },
    { path: 'amd_fidelityfx_dx12.dll', sha256: sha('ffx-new'), backup: true }, { path: 'OptiScaler.ini', sha256: sha('original'), backup: false },
  ] }));
  const lines: string[] = [];
  await removeOldFsr4({ gameRoot: path.join(root, 'game'), executable: 'Bin\\Game.exe', prefix, log: line => lines.push(line) });
  expect((await fs.readdir(bin)).sort()).toEqual(['OptiScaler.ini', 'amd_fidelityfx_dx12.dll']);
  expect(await fs.readFile(path.join(bin, 'amd_fidelityfx_dx12.dll'), 'utf8')).toBe('ffx-game');
  expect(await fs.readdir(system32)).toEqual([]);
  expect(lines.join('\n')).toContain('Removed OptiScaler');
  // Nothing to do the next time, or for games that never had it.
  await removeOldFsr4({ gameRoot: path.join(root, 'game'), executable: 'Bin\\Game.exe', prefix, log: line => lines.push(line) });
  expect(lines.filter(line => line.includes('Removed OptiScaler'))).toHaveLength(1);
});

it('refuses executables outside the game', () => {
  expect(() => executableDirectory('/games/a', '..\\b\\Game.exe')).toThrow('outside the game folder');
});
