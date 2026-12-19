import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameAchievement, GameAchievements } from '../shared/types.js';
import { AchievementWatch } from './achievement-watch.js';
import { NexusToasts, inviteToast, newInvites, newlyUnlocked } from './toasts.js';

const item = (id: string, unlockedAt?: string): GameAchievement => ({ id, name: id, description: '', state: unlockedAt ? 'unlocked' : 'locked', secret: false, revoked: false, unlockedAt, gamerscore: 10 }) as GameAchievement;
const list = (...items: GameAchievement[]): GameAchievements => ({ status: 'available', items, partial: false });
const start = Date.parse('2026-12-19T20:00:00Z');

describe('achievement and invite detection', () => {
  it('uses the session start on the first read, then the baseline', () => {
    const value = list(item('old', '2026-12-18T10:00:00Z'), item('new', '2026-12-19T20:05:00Z'), item('locked'));
    expect(newlyUnlocked(undefined, value, start).map(entry => entry.id)).toEqual(['new']);
    expect(newlyUnlocked(new Set(['old']), value, start).map(entry => entry.id)).toEqual(['new']);
    expect(newlyUnlocked(new Set(['old', 'new']), value, start)).toEqual([]);
  });
  it('pops up game invites without an Accept button', () => {
    const game = inviteToast({ id: 'g1', kind: 'game', gamertag: 'Pal', sender: '1', expiresAt: start + 60_000, sentAt: start, titleId: '1', titleName: 'Halo' });
    expect(game).toMatchObject({ kind: 'game-invite', title: 'Pal invited you to play', detail: 'Halo' });
    expect(game.inviteId).toBeUndefined();
    expect(inviteToast({ id: 'p1', kind: 'party', gamertag: 'Pal', sender: '1', expiresAt: start + 60_000, sentAt: start, titleId: null, titleName: null }).inviteId).toBe('p1');
  });
  it('only pops up recent invites on the first list, then unseen ones', () => {
    const now = start;
    const invite = (id: string, sentAt: number | null) => ({ id, kind: 'party' as const, gamertag: id, sender: '1', expiresAt: now + 60_000, sentAt, titleId: null, titleName: null });
    expect(newInvites(undefined, [invite('old', now - 600_000), invite('fresh', now - 10_000)], now).map(entry => entry.id)).toEqual(['fresh']);
    expect(newInvites(new Set(['old']), [invite('old', now - 600_000), invite('next', null)], now).map(entry => entry.id)).toEqual(['next']);
  });
});

describe('AchievementWatch', () => {
  afterEach(() => vi.useRealTimers());
  it('announces each unlock once, survives failed reads, and reports the session after exit', async () => {
    vi.useFakeTimers(); vi.setSystemTime(start + 120_000);
    const reads: Array<GameAchievements | Error> = [list(item('old', '2026-12-18T10:00:00Z'), item('a')), new Error('offline'),
      list(item('old', '2026-12-18T10:00:00Z'), item('a', '2026-12-19T20:03:00Z')), list(item('old', '2026-12-18T10:00:00Z'), item('a', '2026-12-19T20:03:00Z'), item('b', '2026-12-19T20:04:00Z'))];
    const unlocked: string[] = [], ended: string[][] = [];
    const watch = new AchievementWatch({
      read: async () => { const next = reads.shift() ?? reads.at(-1)!; if (next instanceof Error) throw next; return next; },
      unlocked: (_session, items) => unlocked.push(...items.map(entry => entry.id)), updated: () => undefined,
      ended: (_session, items) => ended.push(items.map(entry => entry.id)), interval: 1000, finalDelay: 500,
    });
    watch.set({ gameId: 'g', title: 'Game', startedAt: start });
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(1000); // failed read
    await vi.advanceTimersByTimeAsync(1000); // finds a
    expect(unlocked).toEqual(['a']);
    reads.length = 0; reads.push(list(item('old', '2026-12-18T10:00:00Z'), item('a', '2026-12-19T20:03:00Z'), item('b', '2026-12-19T20:04:00Z')));
    watch.set(undefined); // game exits before the next check
    await vi.advanceTimersByTimeAsync(500);
    expect(unlocked).toEqual(['a', 'b']);
    expect(ended).toEqual([['a', 'b']]);
  });
});

describe('NexusToasts', () => {
  it('queues pop-ups, skips repeats and hides when done', () => {
    vi.useFakeTimers();
    const sent: unknown[] = [];
    const window = { isDestroyed: () => false, visible: false, isVisible() { return this.visible; }, showInactive() { this.visible = true; }, hide() { this.visible = false; }, destroy() {},
      setBounds() {}, setAlwaysOnTop() {}, setVisibleOnAllWorkspaces() {}, webContents: { send: (_c: string, value: unknown) => sent.push(value), isLoading: () => false, once() {} } };
    const toasts = new NexusToasts(() => window, () => ({ x: 0, y: 0, width: 1920, height: 1080 }));
    toasts.show({ id: '1', kind: 'achievement', title: 'One' });
    toasts.show({ id: '1', kind: 'achievement', title: 'One' });
    toasts.show({ id: '2', kind: 'invite', title: 'Two' });
    expect(window.visible).toBe(true);
    vi.advanceTimersByTime(6000);
    expect(toasts.showing?.id).toBe('2');
    toasts.dismiss('2');
    expect(window.visible).toBe(false);
    expect(sent.map(value => (value as { id?: string } | null)?.id ?? null)).toEqual(['1', '2', null]);
    vi.useRealTimers();
  });
});
