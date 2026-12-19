import type { GameAchievement, GameAchievements } from '../shared/types.js';
import { newlyUnlocked, unlockedIds } from './toasts.js';

type Session = { gameId: string; title: string; startedAt: number };
type Options = {
  read: (gameId: string) => Promise<GameAchievements>;
  unlocked: (session: Session, items: GameAchievement[]) => void;
  /** Every successful read, so open windows can show the fresh list. */
  updated: (gameId: string, value: GameAchievements) => void;
  ended: (session: Session, unlockedThisSession: GameAchievement[]) => void;
  interval?: number;
  finalDelay?: number;
};

/**
 * Watches the running game's achievements. Every read is compared with the list as it stood when the
 * session started, so a failed or slow check never loses an unlock; the next successful one finds it.
 * A last check after the game exits catches unlocks Xbox recorded late, then reports the session.
 */
export class AchievementWatch {
  private session?: Session;
  private baseline?: Set<string>;
  private announced = new Set<string>();
  private sessionUnlocks: GameAchievement[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  private reading?: Promise<void>;

  constructor(private readonly options: Options) {}

  /** Called on every snapshot with the running game, or undefined when none is running. */
  set(game: Session | undefined): void {
    if (game?.gameId === this.session?.gameId && game?.startedAt === this.session?.startedAt) return;
    const finished = this.session;
    clearTimeout(this.timer);
    if (finished) this.finish(finished);
    this.session = game; this.baseline = undefined; this.announced = new Set(); this.sessionUnlocks = [];
    if (game) void this.check();
  }

  /** Check right away, e.g. when the overlay opens. */
  checkNow(): Promise<void> { return this.check(); }

  dispose(): void { clearTimeout(this.timer); this.session = undefined; }

  private check(): Promise<void> {
    if (this.reading) return this.reading;
    const session = this.session;
    if (!session) return Promise.resolve();
    clearTimeout(this.timer);
    this.reading = (async () => {
      try {
        const value = await this.options.read(session.gameId);
        if (this.session !== session || value.status !== 'available') return;
        const fresh = newlyUnlocked(this.baseline, value, session.startedAt).filter(item => !this.announced.has(item.id));
        // The first successful read sets the baseline: everything unlocked before this session.
        if (!this.baseline) this.baseline = new Set([...unlockedIds(value)].filter(id => !fresh.some(item => item.id === id)));
        for (const item of fresh) this.announced.add(item.id);
        if (fresh.length) { this.sessionUnlocks.push(...fresh); this.options.unlocked(session, fresh); }
        this.options.updated(session.gameId, value);
      } catch { /* The next check retries; nothing is lost because of the baseline. */ }
      finally {
        this.reading = undefined;
        // Also covers a new session that started while this read was in flight.
        if (this.session) { clearTimeout(this.timer); this.timer = setTimeout(() => void this.check(), this.session === session ? this.options.interval ?? 30_000 : 0); this.timer.unref?.(); }
      }
    })();
    return this.reading;
  }

  private finish(session: Session): void {
    const baseline = this.baseline, announced = new Set(this.announced), unlocks = [...this.sessionUnlocks];
    const final = setTimeout(async () => {
      try {
        const value = await this.options.read(session.gameId);
        if (value.status === 'available') {
          const late = newlyUnlocked(baseline, value, session.startedAt).filter(item => !announced.has(item.id));
          if (late.length) { unlocks.push(...late); this.options.unlocked(session, late); }
          this.options.updated(session.gameId, value);
        }
      } catch { /* Report what this session already found. */ }
      if (unlocks.length) this.options.ended(session, unlocks);
    }, this.options.finalDelay ?? 15_000);
    final.unref?.();
  }
}
