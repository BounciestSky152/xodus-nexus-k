import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { transformWithOxc } from 'vite';
import { showBeforeAccountCheck } from './launcher-startup.js';

const source = readFileSync('src/main/index.ts', 'utf8');
const begin = source.indexOf('async function refreshInitialAccount()');
// TypeScript 7 has no JavaScript API; Vite's Oxc transform strips the types instead.
const refreshSource = (await transformWithOxc(source.slice(begin, source.indexOf('\nasync function runAuth(', begin)), 'refresh.ts', { lang: 'ts', target: 'es2022' })).code;

describe('visible launcher before keyring/account access (#212)', () => {
  function initialFixture() {
    let complete!: (value: unknown) => void;
    const check = new Promise(resolve => { complete = resolve; });
    const context = createContext({ keyringSupport: { check: () => check }, authState: { running: false, stored: null }, shutdownStarted: false, refreshAccount: vi.fn(async () => {}), emitSnapshot: vi.fn(), credentialStore: () => 'keyring' });
    const job = runInContext(refreshSource + '\nrefreshInitialAccount()', context) as Promise<void>;
    return { context, job, complete };
  }
  it.each([true, false])('does not replace a newer sign-in result after a late keyring check: running=%s', async running => {
    const { context, job, complete } = initialFixture();
    const current = { running, stored: !running, lastResult: running ? undefined : 'success', note: 'Newer sign-in' };
    context.authState = current;
    complete({ gameMode: true, state: 'locked', message: 'Old locked state' });
    await job;
    expect(context.authState).toBe(current);
    expect(context.refreshAccount).not.toHaveBeenCalled();
    expect(context.emitSnapshot).not.toHaveBeenCalled();
  });
  it.each(['ready', 'unavailable'])('does not block normal account reads on a metadata result of %s', async state => {
    const { context, job, complete } = initialFixture();
    complete({ gameMode: true, state, message: 'Metadata only' });
    await job;
    expect(context.refreshAccount).toHaveBeenCalledOnce();
  });
  it('avoids a hidden wallet prompt in Game Mode without locking out Desktop Mode', async () => {
    for (const gameMode of [true, false]) {
      const { context, job, complete } = initialFixture();
      complete({ gameMode, state: 'locked', message: 'Unlock the wallet in Desktop Mode.' });
      await job;
      expect(context.refreshAccount).toHaveBeenCalledTimes(gameMode ? 0 : 1);
      if (gameMode) expect(context.authState.note).toBe('Unlock the wallet in Desktop Mode.');
    }
  });
  it('shows the window and resolves startup while a keyring read remains pending', async () => {
    const events: string[] = [];
    let done!: () => void;
    const refresh = new Promise<void>(resolve => { done = resolve; });
    await showBeforeAccountCheck(async () => { events.push('visible'); }, () => { events.push('keyring'); return refresh; }, () => events.push('failed'));
    expect(events).toEqual(['visible', 'keyring']);
    done();
  });
  it('handles both synchronous and asynchronous account failures without closing the UI', async () => {
    for (const refresh of [() => { throw Error('locked'); }, async () => { throw Error('locked'); }]) {
      const show = vi.fn(async () => {}), failed = vi.fn();
      await showBeforeAccountCheck(show, refresh, failed);
      await vi.waitFor(() => expect(failed).toHaveBeenCalledOnce());
      expect(show).toHaveBeenCalledOnce();
    }
  });
  it('does not start account access when creating the window fails', async () => {
    const refresh = vi.fn();
    await expect(showBeforeAccountCheck(async () => { throw Error('window'); }, refresh, vi.fn())).rejects.toThrow('window');
    expect(refresh).not.toHaveBeenCalled();
  });
  it('uses nonblocking startup for the launcher but preserves ordered game shortcut initialization', () => {
    const source = readFileSync('src/main/index.ts', 'utf8');
    const tail = source.slice(source.indexOf('await syncManagedWinePath();', source.indexOf('app.whenReady()')));
    expect(tail).toContain('await showBeforeAccountCheck(');
    // Ready only once the account refresh is done, so a shortcut request that arrives during it waits.
    expect(tail).toMatch(/if \(startupRequest.gameId\) \{\s*await refreshAccount\(false\);(\s*\/\/[^\n]*)*\s*launchReady = true;\s*receiveLaunchRequest/);
    expect(tail.indexOf('launchReady = true')).toBeGreaterThan(tail.indexOf('if (startupRequest.gameId)'));
    expect(tail.indexOf('registerIpc();')).toBeLessThan(tail.indexOf('await showBeforeAccountCheck('));
  });
});
