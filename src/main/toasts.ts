import type { GameAchievement, GameAchievements, NexusToast } from '../shared/types.js';
import type { XboxFriend, XboxInvite } from '../shared/xbox-social.js';

/** Unlocked, non-revoked achievement IDs. */
export function unlockedIds(value: GameAchievements): Set<string> {
  return new Set((value.items ?? []).filter(item => item.state === 'unlocked' && !item.revoked).map(item => item.id));
}

/**
 * Achievements unlocked since `before`. On the first successful read of a session (`before` undefined)
 * only unlocks dated after the session started count, so a failed early check can't hide one.
 */
export function newlyUnlocked(before: Set<string> | undefined, value: GameAchievements, sessionStart: number): GameAchievement[] {
  if (value.status !== 'available') return [];
  return (value.items ?? []).filter(item => item.state === 'unlocked' && !item.revoked &&
    (before ? !before.has(item.id) : Boolean(item.unlockedAt) && Date.parse(item.unlockedAt!) >= sessionStart - 60_000));
}

/**
 * Party and game invites not seen before. On the first list after sign-in (`seen` undefined) only invites
 * sent in the last two minutes count, so old invites don't pop up every time Nexus K starts.
 */
export function newInvites(seen: Set<string> | undefined, invites: XboxInvite[], now = Date.now()): XboxInvite[] {
  return invites.filter(invite => invite.expiresAt > now &&
    (seen ? !seen.has(invite.id) : invite.sentAt !== null && now - invite.sentAt < 120_000));
}

/**
 * Friends who came online since the last friends list. The first list after sign-in (`before` undefined) only sets
 * the baseline, so starting Nexus K doesn't announce everyone who is already online.
 */
export function cameOnline(before: ReadonlySet<string> | undefined, friends: XboxFriend[]): XboxFriend[] {
  return before ? friends.filter(friend => friend.online && !before.has(friend.xuid)) : [];
}

/** Which friends are online from one friends list to the next, for the online pop-up. */
export class FriendPresence {
  private online?: Set<string>;
  private started = 0;
  private applied = 0;
  /** Call when requesting a friends list, and pass the number to `apply` with the list. */
  begin(): number { return ++this.started; }
  /**
   * Friends who came online since the last list applied. The first list, and the first after `reset` or after alerts
   * were off, only sets the baseline; a list requested before the last one applied is ignored.
   */
  apply(request: number, friends: XboxFriend[], alerts = true): XboxFriend[] {
    if (request < this.applied) return [];
    this.applied = request;
    if (!alerts) { this.online = undefined; return []; }
    const fresh = cameOnline(this.online, friends);
    this.online = new Set(friends.filter(friend => friend.online).map(friend => friend.xuid));
    return fresh;
  }
  reset(): void { this.online = undefined; }
}

/** One pop-up for the friends who came online together; a lone friend shows their picture and what they're doing. */
export function onlineToast(friends: XboxFriend[], now = Date.now()): NexusToast {
  const [first, second] = friends as [XboxFriend, ...XboxFriend[]];
  const title = friends.length === 1 ? `${first.gamertag} is online`
    : friends.length === 2 ? `${first.gamertag} and ${second!.gamertag} are online`
    : `${first.gamertag} and ${friends.length - 1} other friends are online`;
  const presence = first.presence.trim();
  return { id: `online:${friends.map(friend => friend.xuid).join(',')}:${now}`, kind: 'friend-online', title,
    detail: friends.length === 1 && presence && !/^online$/i.test(presence) ? presence : undefined,
    iconUrl: friends.length === 1 ? first.avatarUrl ?? undefined : undefined };
}

export function achievementToast(gameTitle: string, item: GameAchievement): NexusToast {
  return { id: `achievement:${item.id}:${item.unlockedAt ?? ''}`, kind: 'achievement', title: item.name,
    detail: gameTitle, gamerscore: item.gamerscore, iconUrl: item.iconUrl };
}

export function sessionToast(gameTitle: string, unlocked: GameAchievement[]): NexusToast {
  const score = unlocked.reduce((sum, item) => sum + (item.gamerscore ?? 0), 0);
  return { id: `session:${gameTitle}:${unlocked.map(item => item.id).join(',')}`, kind: 'summary',
    title: `${unlocked.length} achievement${unlocked.length === 1 ? '' : 's'} unlocked this session`, detail: gameTitle, gamerscore: score || undefined };
}

export function inviteToast(invite: XboxInvite): NexusToast {
  const who = invite.gamertag || 'A friend';
  // Game invites are shown only: joining one means starting that game, which Nexus K leaves to you.
  if (invite.kind === 'game') return { id: `invite:${invite.id}`, kind: 'game-invite', title: `${who} invited you to play`, detail: invite.titleName ?? 'an Xbox game' };
  return { id: `invite:${invite.id}`, kind: 'invite', title: `${who} invited you to a party`, detail: invite.titleName ?? undefined, inviteId: invite.id };
}

type ToastWindow = {
  isDestroyed(): boolean; isVisible(): boolean; showInactive(): void; hide(): void; destroy(): void;
  setBounds(bounds: { x: number; y: number; width: number; height: number }): void;
  setAlwaysOnTop(flag: boolean, level?: 'screen-saver'): void;
  setVisibleOnAllWorkspaces(flag: boolean, options?: { visibleOnFullScreen?: boolean }): void;
  webContents: { send(channel: string, ...args: unknown[]): void; isLoading(): boolean; once(event: 'did-finish-load', listener: () => void): unknown };
};
type Area = { x: number; y: number; width: number; height: number };

export const TOAST_WIDTH = 440, TOAST_HEIGHT = 112;

/** Xbox-style pop-ups in a small always-on-top window that never takes focus from the game. */
export class NexusToasts<W extends ToastWindow = ToastWindow> {
  private window?: W;
  private queue: NexusToast[] = [];
  private current?: NexusToast;
  private timer?: ReturnType<typeof setTimeout>;
  private recent = new Set<string>();

  constructor(private readonly createWindow: () => W, private readonly workArea: () => Area) {}

  get webContents(): W['webContents'] | undefined { return this.window && !this.window.isDestroyed() ? this.window.webContents : undefined; }
  get showing() { return this.current; }

  show(toast: NexusToast): void {
    if (this.recent.has(toast.id)) return;
    this.recent.add(toast.id);
    if (this.recent.size > 500) this.recent = new Set([...this.recent].slice(-250));
    this.queue.push(toast);
    if (!this.current) this.next();
  }

  /** Closes the current pop-up (Ignore, or after Accept) and moves to the next one. */
  dismiss(id?: string): void {
    if (id) this.queue = this.queue.filter(toast => toast.id !== id);
    if (!id || this.current?.id === id) this.next();
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.queue = []; this.current = undefined;
    if (this.window && !this.window.isDestroyed()) this.window.destroy();
    this.window = undefined;
  }

  private next(): void {
    clearTimeout(this.timer);
    this.current = this.queue.shift();
    const window = this.current ? this.ensureWindow() : this.window;
    if (!window || window.isDestroyed()) return;
    if (!this.current) { window.webContents.send('nexus-toast', null); if (window.isVisible()) window.hide(); return; }
    const toast = this.current;
    const area = this.workArea();
    window.setBounds({ x: Math.round(area.x + (area.width - TOAST_WIDTH) / 2), y: Math.round(area.y + area.height - TOAST_HEIGHT - 48), width: TOAST_WIDTH, height: TOAST_HEIGHT });
    window.setAlwaysOnTop(true, 'screen-saver');
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    const deliver = () => { if (this.current === toast) { window.webContents.send('nexus-toast', toast); window.showInactive(); } };
    if (window.webContents.isLoading()) window.webContents.once('did-finish-load', deliver); else deliver();
    this.timer = setTimeout(() => this.next(), toast.kind === 'invite' || toast.kind === 'game-invite' ? 15_000 : 6_000);
    this.timer.unref?.();
  }

  private ensureWindow(): W {
    if (!this.window || this.window.isDestroyed()) this.window = this.createWindow();
    return this.window;
  }
}
