import { describe, expect, it } from 'vitest';
import { experimentalReleasesFromFeed, pickExperimentalRuntime, versionAtLeastText } from './runtime.js';
import { runtimeDisplay, nexusRuntimeUpdateAvailable } from '../shared/runtime-display.js';
import type { RuntimeStatus } from '../shared/types.js';

const base = 'https://github.com/domsvoboda/nexus-runtime/releases/download/';
const release = (tag: string, published: string, prerelease = true, extra: { name: string; url?: string }[] = []) => ({
  tag_name: tag, published_at: published, prerelease, draft: false,
  assets: [`nexus-runtime-${tag.slice(8)}-x86_64.tar.xz`, `nexus-runtime-${tag.slice(8)}-x86_64.sha512sum`, 'candidate.json', ...extra.map(e => e.name)]
    .map(name => ({ name, browser_download_url: extra.find(e => e.name === name)?.url ?? `${base}${tag}/${name}` })),
});

describe('Experimental runtime channel', () => {
  it('picks the newest valid prerelease on the fixed repository', () => {
    const picked = pickExperimentalRuntime([
      release('runtime-11.0-experimental-gaaaaaaa1', '2026-11-01T00:00:00Z'),
      release('runtime-11.0-experimental-gbbbbbbb2', '2026-12-01T00:00:00Z'),
      release('runtime-11.0-20261210-gccccccc3', '2026-12-10T00:00:00Z', false),
    ], 'domsvoboda/nexus-runtime');
    expect(picked?.version).toBe('runtime-11.0-experimental-gbbbbbbb2');
    expect(picked?.archive.name).toBe('nexus-runtime-11.0-experimental-gbbbbbbb2-x86_64.tar.xz');
    expect(picked?.checksum.name).toBe('nexus-runtime-11.0-experimental-gbbbbbbb2-x86_64.sha512sum');
  });
  it('ignores releases whose files are hosted elsewhere', () => {
    const bad = release('runtime-11.0-experimental-gddddddd4', '2026-12-01T00:00:00Z');
    bad.assets[0].browser_download_url = 'https://evil.example/runtime.tar.xz';
    expect(pickExperimentalRuntime([bad], 'domsvoboda/nexus-runtime')).toBeUndefined();
  });
  it('only accepts files hosted on the repository being read', () => {
    const upstream = release('runtime-11.0-experimental-20261219-gddddddd4', '2026-12-19T00:00:00Z');
    expect(pickExperimentalRuntime([upstream])).toBeUndefined();
    expect(pickExperimentalRuntime([upstream], 'domsvoboda/nexus-runtime')?.archive.name).toBe('nexus-runtime-11.0-experimental-20261219-gddddddd4-x86_64.tar.xz');
  });
  it('compares backend versions', () => {
    expect(versionAtLeastText('0.2.14', '0.2.13')).toBe(true);
    expect(versionAtLeastText('0.2.12', '0.2.13')).toBe(false);
    expect(versionAtLeastText('1.0.0', '0.9.9')).toBe(true);
  });
  it('names an installed experimental runtime and offers switching', () => {
    const status = { installed: true, checking: false, updating: false, runtimeRoot: '/r', artifactAvailable: false, prerequisites: { gh: false, authenticated: false, tar: true, sha512sum: true },
      name: 'nexus-runtime-11.0-experimental-gbbbbbbb2', nexusAvailable: true, nexusName: 'xodus-nexus-runtime-11.0-20261022-gf4adc821-x86_64.tar.xz' } as RuntimeStatus;
    expect(runtimeDisplay(status)).toMatchObject({ title: 'Experimental Nexus runtime', version: '11.0-experimental-gbbbbbbb2' });
    expect(nexusRuntimeUpdateAvailable(status)).toBe(true);
  });
});

describe('Experimental runtime release feed fallback', () => {
  it('turns feed entries into experimental releases on the same repository', () => {
    const feed = `<feed><entry><id>tag:github.com,2008:Repository/1/runtime-11.0-experimental-20261219-gaaaaaaaa</id><updated>2026-12-19T10:00:00Z</updated>
      <link rel="alternate" type="text/html" href="https://github.com/BounciestSky152/xodus-nexus-k/releases/tag/runtime-11.0-experimental-20261219-gaaaaaaaa"/></entry>
      <entry><updated>2026-12-18T10:00:00Z</updated><link rel="alternate" type="text/html" href="https://github.com/BounciestSky152/xodus-nexus-k/releases/tag/v0.0.29"/></entry></feed>`;
    const releases = experimentalReleasesFromFeed(feed, 'BounciestSky152/xodus-nexus-k');
    expect(releases).toHaveLength(1);
    const picked = pickExperimentalRuntime(releases, 'BounciestSky152/xodus-nexus-k');
    expect(picked?.archive.url).toBe('https://github.com/BounciestSky152/xodus-nexus-k/releases/download/runtime-11.0-experimental-20261219-gaaaaaaaa/nexus-runtime-11.0-experimental-20261219-gaaaaaaaa-x86_64.tar.xz');
    expect(picked?.published).toBe(Date.parse('2026-12-19T10:00:00Z'));
  });
});
