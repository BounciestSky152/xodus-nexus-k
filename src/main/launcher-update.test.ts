import { afterEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { LauncherUpdater, installerName, launcherCandidate, type RunInstaller } from './launcher-update.js';
const roots: string[] = [];
afterEach(async () => { for (const root of roots.splice(0)) await fs.rm(root, { recursive: true, force: true }); });

const installer = (version: string) => Buffer.from(`#!/bin/sh\n# Xodus Nexus K ${version} installer\nexit 0\n__XODUS_NEXUS_K_PAYLOAD__\n${'x'.repeat(64)}`);
function release(version = '0.2.3', size = installer(version).length) {
  const name = installerName(version);
  return { tag_name: `v${version}`, assets: [
    { name, size, browser_download_url: `https://github.com/BounciestSky152/xodus-nexus-k/releases/download/v${version}/${name}` },
    { name: `${name}.sha512sum`, size: 200, browser_download_url: `https://github.com/BounciestSky152/xodus-nexus-k/releases/download/v${version}/${name}.sha512sum` },
  ] };
}
async function installVersion(root: string, version: string) {
  const dir = path.join(root, 'opt', 'versions', version); await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'xodus-nexus'), `#!/bin/sh\n# ${version}\n`, { mode: 0o755 });
  const link = path.join(root, 'opt', 'current.new'); await fs.symlink(`versions/${version}`, link);
  await fs.rename(link, path.join(root, 'opt', 'current'));
}
async function fixture(bad = '') {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-update-test-')); roots.push(root);
  await fs.mkdir(path.join(root, 'opt'), { mode: 0o755 }); await installVersion(root, '0.2.2');
  const body = bad === 'format' ? Buffer.alloc(installer('0.2.3').length, 1) : installer('0.2.3');
  const r = release();
  const fetcher = (async (url: string | URL | Request) => {
    const text = String(url);
    if (text.includes('api.github')) return new Response(JSON.stringify([r]));
    if (text.endsWith('.sha512sum')) return new Response(`${bad === 'checksum' ? '0'.repeat(128) : createHash('sha512').update(body).digest('hex')}  ${r.assets[0].name}\n`);
    if (bad === 'network') throw new Error('Network interrupted');
    return new Response(body);
  }) as typeof fetch;
  const runs: string[] = [];
  const run: RunInstaller = async file => {
    runs.push((await fs.readFile(file, 'utf8')).split('\n')[1]);
    if (bad === 'installer') throw new Error('xz is required.');
    await installVersion(root, '0.2.3');
  };
  const updater = new LauncherUpdater('0.2.2', true, path.join(root, 'data'), () => {}, fetcher, path.join(root, 'opt'), run);
  await updater.initialize(); await updater.check();
  return { root, updater, fetcher, run, runs };
}
const current = (root: string) => fs.readlink(path.join(root, 'opt', 'current'));

describe('.sh launcher updater', () => {
  it('ignores backend/runtime tags, prereleases, AppImage-only and foreign assets', () => {
    expect(launcherCandidate([{ ...release('9.0.0'), tag_name: 'backend-v9.0.0' }, { ...release('8.0.0'), prerelease: true }, release('0.2.3'), release('0.2.4')], '0.2.2')?.version).toBe('0.2.4');
    expect(launcherCandidate([release()], '0.2.3')).toBeUndefined();
    expect(launcherCandidate([release('0.0.49.1'), release('0.0.48')], '0.0.49')?.version).toBe('0.0.49.1');
    expect(launcherCandidate([release('0.0.49.1')], '0.0.49.1')).toBeUndefined();
    expect(launcherCandidate([{ ...release('0.0.51'), name: 'Xodus Nexus K 0.0.49.4 (bridge)' }, release('0.0.49.5')], '0.0.49.4')?.version).toBe('0.0.49.5');
    const unsafe = release(); unsafe.assets[0].browser_download_url = 'https://evil.example/update';
    expect(launcherCandidate([unsafe], '0.2.2')).toBeUndefined();
    const appImageOnly = release(); appImageOnly.assets = appImageOnly.assets.map(a => ({ ...a, name: a.name.replace('.sh', '.AppImage') }));
    expect(launcherCandidate([appImageOnly], '0.2.2')).toBeUndefined();
  });
  it('runs the verified installer, then rolls back to the previous version after a restart', async () => {
    const { root, updater, fetcher, run, runs } = await fixture();
    await updater.install();
    expect(runs).toEqual(['# Xodus Nexus K 0.2.3 installer']);
    expect(await current(root)).toBe('versions/0.2.3');
    expect(updater.targetPath).toBe(path.join(root, 'opt', 'current', 'xodus-nexus'));
    expect(updater.state).toMatchObject({ restartRequired: true, canRollback: true });
    expect((await fs.readdir(path.join(root, 'data'))).filter(name => name.endsWith('.sh'))).toEqual([]);
    const restarted = new LauncherUpdater('0.2.3', true, path.join(root, 'data'), () => {}, fetcher, path.join(root, 'opt'), run);
    await restarted.initialize(); expect(restarted.state.canRollback).toBe(true);
    await restarted.rollback();
    expect(await current(root)).toBe('versions/0.2.2'); expect(restarted.state.restartRequired).toBe(true);
  });
  it.each(['checksum', 'network', 'format', 'installer'])('keeps the current version on %s failure and removes the download', async bad => {
    const { root, updater, runs } = await fixture(bad);
    await expect(updater.install()).rejects.toThrow();
    expect(await current(root)).toBe('versions/0.2.2');
    expect(runs).toHaveLength(bad === 'installer' ? 1 : 0);
    expect((await fs.readdir(path.join(root, 'data'))).filter(name => name.endsWith('.sh'))).toEqual([]);
    expect(updater.state.updating).toBe(false);
  });
  it('refuses a shared-writable install folder and keeps development builds on the release page', async () => {
    const { root, updater } = await fixture(); await fs.chmod(path.join(root, 'opt'), 0o777);
    await expect(updater.install()).rejects.toThrow('owned and writable only by your user');
    const dev = new LauncherUpdater('0.2.2', false, path.join(root, 'data'), () => {}, fetch, path.join(root, 'opt'));
    await dev.initialize(); expect(dev.state.canInstall).toBe(false);
  });
});
