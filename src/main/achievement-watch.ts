import type { GameAchievement, GameAchievements } from '../shared/types.js';
import { newlyUnlocked, unlockedIds } from './toasts.js';

type Session = { gameId: string; title: string; startedAt: number };
type Options = {
  /** The full achievement list. Each call starts a backend process, which reads the system keyring. */
  read: (gameId: string) => Promise<GameAchievements>;
  /**
   * The game's unlocked-achievement count from the already-running social broker (no new process,
   * no keyring prompt), or undefined when that isn't available.
   */
  probe?: (gameId: string) => Promise<number | undefined>;
  unlocked: (session: Session, items: GameAchievement[]) => void;
  /** Every successful full read, so open windows can show the fresh list. */
  updated: (gameId: string, value: GameAchievements) => void;
  ended: (session: Session, unlockedThisSession: GameAchievement[]) => void;
  interval?: number;
  finalDelay?: number;
};

/**
 * Watches the running game's achievements without hammering the keyring. A cheap unlocked count is
 * checked every 30 seconds; the full list (a backend process and a keyring read) is fetched only when
 * that count goes up. New unlocks are those dated after the session started (or missing from the first
 * full list), so a failed or late check never loses one. After the game exits, one more count check
 * fetches the list only if Xbox counted unlocks the session hasn't announced yet.
 */
export class AchievementWatch {
  private session?: Session;
  private baseline?: Set<string>;
  private announced = new Set<string>();
  private sessionUnlocks: GameAchievement[] = [];
  private count?: number;
  private startCount?: number;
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
    this.count = undefined; this.startCount = undefined;
    if (game) void this.check();
  }

  /** Check right away (the overlay opened). Reads the full list only if it can't count unlocks cheaply. */
  checkNow(): Promise<void> { return this.check(true); }

  dispose(): void { clearTimeout(this.timer); this.session = undefined; }

  private check(asked = false): Promise<void> {
    if (this.reading) return this.reading;
    const session = this.session;
    if (!session) return Promise.resolve();
    clearTimeout(this.timer);
    this.reading = (async () => {
      try {
        const count = await this.options.probe?.(session.gameId).catch(() => undefined);
        if (this.session !== session) return;
        if (count !== undefined && this.count === undefined) { this.count = count; this.startCount ??= count; }
        const rose = count !== undefined && count > this.count!;
        if (!rose && !(asked && count === undefined)) return;
        const value = await this.options.read(session.gameId);
        if (this.session !== session || value.status !== 'available') return;
        this.announce(session, value);
        // Only after a successful read, so a failed one is retried on the next check.
        if (count !== undefined) this.count = count;
        this.options.updated(session.gameId, value);
      } catch { /* The next check retries; unlocks are dated, so none is lost. */ }
      finally {
        this.reading = undefined;
        // Also covers a new session that started while this check was in flight.
        if (this.session) { clearTimeout(this.timer); this.timer = setTimeout(() => void this.check(), this.session === session ? this.options.interval ?? 30_000 : 0); this.timer.unref?.(); }
      }
    })();
    return this.reading;
  }

  private announce(session: Session, value: GameAchievements): void {
    const fresh = newlyUnlocked(this.baseline, value, session.startedAt).filter(item => !this.announced.has(item.id));
    // The first full list sets the baseline: everything unlocked before this session.
    if (!this.baseline) this.baseline = new Set([...unlockedIds(value)].filter(id => !fresh.some(item => item.id === id)));
    for (const item of fresh) this.announced.add(item.id);
    if (fresh.length) { this.sessionUnlocks.push(...fresh); this.options.unlocked(session, fresh); }
  }

  private finish(session: Session): void {
    const baseline = this.baseline, announced = new Set(this.announced), unlocks = [...this.sessionUnlocks], startCount = this.startCount;
    const final = setTimeout(async () => {
      try {
        const count = await this.options.probe?.(session.gameId).catch(() => undefined);
        // Without a count, read once to catch anything this session didn't announce.
        const missing = count === undefined || (startCount !== undefined && count - startCount > unlocks.length);
        if (missing) {
          const value = await this.options.read(session.gameId);
          if (value.status === 'available') {
            const late = newlyUnlocked(baseline, value, session.startedAt).filter(item => !announced.has(item.id));
            if (late.length) { unlocks.push(...late); this.options.unlocked(session, late); }
            this.options.updated(session.gameId, value);
          }
        }
      } catch { /* Report what this session already found. */ }
      if (unlocks.length) this.options.ended(session, unlocks);
    }, this.options.finalDelay ?? 15_000);
    final.unref?.();
  }
}
