import type { GameAchievement, GameAchievements, OverlayNoticeData } from '../shared/types.js';
import type { XboxInvite } from '../shared/xbox-social.js';

/** A short pop-up: an achievement unlock or an Xbox invite. */
export type OverlayNotice = OverlayNoticeData;

export function achievementNotice(gameId: string, item: GameAchievement): OverlayNotice {
  return { id: `achievement:${gameId}:${item.id}`, kind: 'achievement', title: 'Achievement unlocked',
    body: item.gamerscore ? `${item.name} · ${item.gamerscore} G` : item.name, ...(item.iconUrl ? { iconUrl: item.iconUrl } : {}) };
}

export function inviteNotice(invite: XboxInvite): OverlayNotice {
  return invite.kind === 'party'
    ? { id: `invite:${invite.id}`, kind: 'party-invite', title: 'Party invite', body: `${invite.gamertag} invited you to their party` }
    : { id: `invite:${invite.id}`, kind: 'game-invite', title: 'Game invite',
      body: `${invite.gamertag} invited you to play${invite.titleName ? ` ${invite.titleName}` : ''}` };
}

export interface NoticeTarget {
  /** Shows the pop-up over the running game. */
  showOverGame(notice: OverlayNotice): void;
  /** A desktop notification, used when no game is running. */
  showOnDesktop(notice: OverlayNotice): void;
  gameRunning(): boolean;
}

/** Sends each notice once, over the game while one runs, otherwise to the desktop. */
export class OverlayNotices {
  private sent = new Set<string>();
  constructor(private readonly target: NoticeTarget) {}
  push(notice: OverlayNotice): void {
    if (this.sent.has(notice.id)) return;
    this.sent.add(notice.id);
    if (this.sent.size > 500) this.sent.delete(this.sent.values().next().value!);
    if (this.target.gameRunning()) this.target.showOverGame(notice);
    else this.target.showOnDesktop(notice);
  }
}

export const ACHIEVEMENT_POLL_MS = 30_000;

/**
 * Checks the running game's achievements on a timer. The first complete read
 * is a silent baseline; anything unlocked after it becomes a notice.
 */
export class AchievementWatcher {
  private gameId?: string;
  private baseline?: Set<string>;
  private timer?: ReturnType<typeof setTimeout>;
  private generation = 0;
  constructor(
    private readonly read: (gameId: string) => Promise<GameAchievements>,
    private readonly notify: (gameId: string, item: GameAchievement) => void,
    private readonly interval = ACHIEVEMENT_POLL_MS,
  ) {}

  /** Watch this game, or nothing (undefined). Called on every snapshot. */
  watch(gameId: string | undefined): void {
    if (gameId === this.gameId) return;
    this.stop();
    this.gameId = gameId;
    if (gameId) this.schedule(0);
  }

  stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.gameId = undefined;
    this.baseline = undefined;
    this.generation++;
  }

  /** One check; exported for tests. */
  async check(): Promise<void> {
    const gameId = this.gameId, generation = this.generation;
    if (!gameId) return;
    const result = await this.read(gameId).catch(() => undefined);
    if (generation !== this.generation) return;
    if (result?.status === 'available' && result.items && !result.partial) {
      const unlocked = result.items.filter(item => item.state === 'unlocked' && !item.revoked);
      if (!this.baseline) this.baseline = new Set(unlocked.map(item => item.id));
      else for (const item of unlocked) {
        if (this.baseline.has(item.id)) continue;
        this.baseline.add(item.id);
        this.notify(gameId, item);
      }
    }
    this.schedule(this.interval);
  }

  private schedule(delay: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.check(), delay);
    this.timer.unref?.();
  }
}
