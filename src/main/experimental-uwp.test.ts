import { describe, expect, it } from 'vitest';
import { pogueArchiveRoot, pogueChecksum } from './experimental-uwp.js';
import { normalizeLaunchTools, defaultLaunchTools } from '../shared/launch-tools.js';

describe('Experimental UWP Mode', () => {
  it('accepts one wine-* folder and rejects unsafe archives', () => {
    expect(pogueArchiveRoot(['wine-12.0-rc2-pogue18/', 'wine-12.0-rc2-pogue18/bin/wine', ''])).toBe('wine-12.0-rc2-pogue18');
    expect(() => pogueArchiveRoot(['wine-x/bin', '../evil'])).toThrow();
    expect(() => pogueArchiveRoot(['wine-x/bin', 'other/file'])).toThrow();
    expect(() => pogueArchiveRoot(['/abs/wine'])).toThrow();
  });
  it('reads the release SHA-256 file', () => {
    const hash = '6df3ee20c084951f54da7ea161ac4f9b863e0b4d1d9349fa90a41429f4798c96';
    expect(pogueChecksum(`${hash}  wine-pogue-runner-x86_64.tar.xz\n`)).toBe(hash);
    expect(() => pogueChecksum(`${hash}  something-else.tar.xz`)).toThrow();
  });
  it('keeps the per-game opt-in only when set', () => {
    expect(normalizeLaunchTools({ ...defaultLaunchTools, experimentalUwp: true }).experimentalUwp).toBe(true);
    expect('experimentalUwp' in normalizeLaunchTools({ ...defaultLaunchTools, experimentalUwp: false })).toBe(false);
    expect(() => normalizeLaunchTools({ ...defaultLaunchTools, experimentalUwp: 'yes' })).toThrow();
  });
});

import { extractedPackageFolder, uwpPackageKind } from './experimental-uwp.js';
describe('UWP package installs', () => {
  it('accepts plain packages and refuses encrypted ones', () => {
    expect(uwpPackageKind('/x/Game.msixbundle')).toBe('package');
    expect(uwpPackageKind('/x/Game.Appx')).toBe('package');
    expect(uwpPackageKind('/x/Game.eappxbundle')).toBe('encrypted');
    expect(uwpPackageKind('/x/Game.zip')).toBeUndefined();
  });
  it('takes the folder uwptool prints, only inside the target', () => {
    expect(extractedPackageFolder('Extracting…\n/games/UWP/Contoso.Game_1.0\n', '/games/UWP')).toBe('/games/UWP/Contoso.Game_1.0');
    expect(extractedPackageFolder('/etc\n', '/games/UWP')).toBeUndefined();
  });
});
