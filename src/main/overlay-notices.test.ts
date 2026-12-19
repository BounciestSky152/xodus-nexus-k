import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameAchievement, GameAchievements } from '../shared/types';
import { AchievementWatcher, OverlayNotices, achievementNotice, inviteNotice, type OverlayNotice } from './overlay-notices';

const item = (id: string, state: GameAchievement['state'] = 'unlocked', extra: Partial<GameAchievement> = {}): GameAchievement =>
  ({ id, name: `Ach ${id}`, description: '', state, secret: false, revoked: false, ...extra });

describe('AchievementWatcher', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  it('treats the first read as a baseline and announces only later unlocks, once', async () => {
    const reads: GameAchievements[] = [
      { status: 'available', items: [item('a'), item('b', 'locked')], partial: false },
      { status: 'available', items: [item('a'), item('b', 'unlocked', { gamerscore: 20 })], partial: false },
      { status: 'error' },
      { status: 'available', items: [item('a'), item('b')], partial: false },
    ];
    const seen: string[] = [];
    const watcher = new AchievementWatcher(async () => reads.shift()!, (_game, entry) => seen.push(entry.id), 60_000);
    watcher.watch('game-1');
    for (let i = 0; i < 4; i++) await watcher.check();
    expect(seen).toEqual(['b']);
    watcher.stop();
  });

  it('ignores partial reads for the baseline and forgets it when the game changes', async () => {
    const read = vi.fn(async (): Promise<GameAchievements> => ({ status: 'available', items: [item('x')], partial: true }));
    const seen: string[] = [];
    const watcher = new AchievementWatcher(read, (_game, entry) => seen.push(entry.id), 60_000);
    watcher.watch('g'); await watcher.check();
    read.mockResolvedValue({ status: 'available', items: [item('x')], partial: false });
    await watcher.check();
    expect(seen).toEqual([]);
    watcher.watch(undefined); await watcher.check();
    expect(read).toHaveBeenCalledTimes(2);
    watcher.stop();
  });
});

describe('OverlayNotices', () => {
  it('shows over the game while one runs, on the desktop otherwise, and never twice', () => {
    let running = true; const over: OverlayNotice[] = [], desktop: OverlayNotice[] = [];
    const notices = new OverlayNotices({ showOverGame: n => over.push(n), showOnDesktop: n => desktop.push(n), gameRunning: () => running });
    notices.push(achievementNotice('g', item('a', 'unlocked', { gamerscore: 15 })));
    notices.push(achievementNotice('g', item('a')));
    running = false;
    notices.push(inviteNotice({ id: 'party:1', kind: 'party', gamertag: 'Pal', sender: '1', expiresAt: 0, sentAt: null, titleId: null, titleName: null }));
    expect(over.map(n => n.body)).toEqual(['Ach a · 15 G']);
    expect(desktop.map(n => [n.kind, n.body])).toEqual([['party-invite', 'Pal invited you to their party']]);
    expect(inviteNotice({ id: 'game:2', kind: 'game', gamertag: 'Pal', sender: '1', expiresAt: 0, sentAt: null, titleId: '1', titleName: 'Halo' }).body)
      .toBe('Pal invited you to play Halo');
  });
});
