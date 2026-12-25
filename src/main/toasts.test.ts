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
  const old = item('old', '2026-12-18T10:00:00Z'), a = item('a', '2026-12-19T20:03:00Z'), b = item('b', '2026-12-19T20:04:00Z');
  it('reads the full list (a keyring read) only when the broker count rises, and catches late unlocks after exit', async () => {
    vi.useFakeTimers(); vi.setSystemTime(start + 120_000);
    const counts = [5, 5, 6, 6, 6, 7], lists = [list(old, a), list(old, a, b)];
    let reads = 0;
    const unlocked: string[] = [], ended: string[][] = [];
    const watch = new AchievementWatch({
      probe: async () => counts.shift() ?? 7,
      read: async () => { reads++; return lists[Math.min(reads, lists.length) - 1]; },
      unlocked: (_session, items) => unlocked.push(...items.map(entry => entry.id)), updated: () => undefined,
      ended: (_session, items) => ended.push(items.map(entry => entry.id)), interval: 1000, finalDelay: 500,
    });
    watch.set({ gameId: 'g', title: 'Game', startedAt: start });
    await vi.advanceTimersByTimeAsync(0);    // count 5: baseline, no read
    await vi.advanceTimersByTimeAsync(1000); // count 5: no read
    expect(reads).toBe(0);
    await vi.advanceTimersByTimeAsync(1000); // count 6: read, announce a
    expect([reads, unlocked]).toEqual([1, ['a']]);
    await vi.advanceTimersByTimeAsync(1000); // count 6: no read
    await watch.checkNow();                  // overlay opened, count unchanged: no read
    expect(reads).toBe(1);
    watch.set(undefined);                    // exit; final count 7 means one unannounced unlock
    await vi.advanceTimersByTimeAsync(500);
    expect([reads, unlocked, ended]).toEqual([2, ['a', 'b'], [['a', 'b']]]);
  });
  it('without the broker, reads only when the overlay opens and once after exit', async () => {
    vi.useFakeTimers(); vi.setSystemTime(start + 120_000);
    let reads = 0;
    const watch = new AchievementWatch({ read: async () => { reads++; return list(old, a); }, unlocked: () => undefined, updated: () => undefined, ended: () => undefined, interval: 1000, finalDelay: 500 });
    watch.set({ gameId: 'g', title: 'Game', startedAt: start });
    await vi.advanceTimersByTimeAsync(5000);
    expect(reads).toBe(0);
    await watch.checkNow();
    expect(reads).toBe(1);
    watch.set(undefined); await vi.advanceTimersByTimeAsync(500);
    expect(reads).toBe(2);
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

describe('friend online pop-ups', () => {
  const friend = (xuid: string, online: boolean, presence = 'Online') => ({ xuid, gamertag: `Player ${xuid}`, online, presence, favorite: false, inParty: false, avatarUrl: `https://images-eds-ssl.xboxlive.com/${xuid}` });
  it('takes the first list after sign-in as the baseline, then reports friends who came online', async () => {
    const { cameOnline } = await import('./toasts.js');
    expect(cameOnline(undefined, [friend('1', true)])).toEqual([]);
    expect(cameOnline(new Set(['1']), [friend('1', true), friend('2', true), friend('3', false)]).map(entry => entry.xuid)).toEqual(['2']);
  });
  it('ignores a list that arrives after a newer one, and starts over after alerts were off', async () => {
    const { FriendPresence } = await import('./toasts.js');
    const presence = new FriendPresence();
    expect(presence.apply(presence.begin(), [friend('1', false)])).toEqual([]);
    const older = presence.begin(), newer = presence.begin();
    expect(presence.apply(newer, [friend('1', false)])).toEqual([]);
    expect(presence.apply(older, [friend('1', true)])).toEqual([]);
    expect(presence.apply(presence.begin(), [friend('1', true)], false)).toEqual([]);
    expect(presence.apply(presence.begin(), [friend('1', true)])).toEqual([]);
    expect(presence.apply(presence.begin(), [friend('1', true), friend('2', true)]).map(entry => entry.xuid)).toEqual(['2']);
    presence.reset();
    expect(presence.apply(presence.begin(), [friend('3', true)])).toEqual([]);
  });
  it('shows one pop-up for friends who came online together', async () => {
    const { onlineToast } = await import('./toasts.js');
    expect(onlineToast([friend('1', true, 'Playing Forza Horizon 5')], 7)).toEqual({ id: 'online:1:7', kind: 'friend-online', title: 'Player 1 is online',
      detail: 'Playing Forza Horizon 5', iconUrl: 'https://images-eds-ssl.xboxlive.com/1' });
    expect(onlineToast([friend('1', true)], 7)).toMatchObject({ title: 'Player 1 is online', detail: undefined });
    expect(onlineToast([friend('1', true), friend('2', true)], 7)).toMatchObject({ title: 'Player 1 and Player 2 are online', iconUrl: undefined });
    expect(onlineToast([friend('1', true), friend('2', true), friend('3', true)], 7).title).toBe('Player 1 and 2 other friends are online');
  });
});
