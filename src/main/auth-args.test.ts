import { describe, expect, it } from 'vitest';
import type { BackendCapabilities } from '../shared/types';
import { authOptions, loginArgs, logoutArgs } from './auth-args';

const caps = (extra: Partial<BackendCapabilities> = {}): BackendCapabilities => ({ commands: [], account: true, login: true, logout: true, download: true, streaming: true, run: true, ...extra });
const current = caps({ logoutAccounts: true, logoutDevice: true, playerAccount: true, loginLocale: true });

describe('sign-in arguments', () => {
  it('signs in the player role in the chosen or system language', () => {
    expect(loginArgs(current, true, 'de-DE', ['fr-FR'])).toEqual(['--player', '--locale', 'de-DE']);
    expect(loginArgs(current, false, undefined, ['en', 'fr-FR'])).toEqual(['--locale', 'fr-FR']);
    expect(loginArgs(current, false, undefined, ['en'])).toEqual([]);
  });
  it('never sends flags an older backend does not have', () => {
    expect(loginArgs(caps(), true, 'de-DE', ['fr-FR'])).toEqual([]);
    expect(logoutArgs(caps(), { player: true })).toEqual(['logout']);
    expect(logoutArgs(caps(), { device: true })).toEqual(['logout']);
  });
  it('keeps the device on a plain sign-out and removes it only when asked', () => {
    expect(logoutArgs(current, {})).toEqual(['logout', '--accounts']);
    expect(logoutArgs(current, { device: true })).toEqual(['logout', '--device']);
    expect(logoutArgs(current, { player: true })).toEqual(['logout', '--player']);
  });
  it('accepts only literal true from the renderer, and a player sign-out never removes the device', () => {
    expect(authOptions({ player: 'yes', device: 1 })).toEqual({ player: false, device: false });
    expect(authOptions({ player: true, device: true })).toEqual({ player: true, device: false });
    expect(authOptions(null)).toEqual({ player: false, device: false });
  });
});
