import { randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { BrowserWindow, dialog, ipcMain, nativeImage, net } from 'electron';
import { Soundboard } from './soundboard.js';
import { DismissedInvites } from './dismissed-invites.js';
import { downloadPhoto, photoMime, preparePhoto, type OutgoingPhoto } from './xbox-photos.js';
import type { XboxInvite, XboxRelationshipAction } from '../shared/types.js';
import type { XboxFriend, XboxGameSession } from '../shared/xbox-social.js';
import { XboxSocial } from './xbox-native-social.js';
import { resetSocialTransport } from './xbox-social-transport.js';
import { XboxParty } from './xbox-party.js';
import { XboxInvites, type XboxGameInvitation } from './xbox-invites.js';
import { XboxVoiceHost } from './xbox-voice-host.js';
import { FriendPresence, newInvites } from './toasts.js';
import { supportsSocialBroker } from './xbox-social-transport.js';

export type SocialConnection = { account: string; binary: string; photos?: boolean; games?: boolean };
type Options = {
  /** Compiled main-process directory, used to find the preload and renderer. */
  directory: string;
  connection: () => SocialConnection | undefined;
  /** Folder for the user's own soundboard sounds. */
  soundboard?: string;
  /** File that remembers dismissed party invites (in the temp folder). */
  dismissedInvites?: string;
  /** Opens a file picker on behalf of a Nexus window. */
  pickFile?: (sender: Electron.WebContents, options: Electron.OpenDialogOptions) => Promise<Electron.OpenDialogReturnValue>;
  /** Launcher surfaces (main window, overlay) allowed to use Friends, chat and party. */
  surfaces: () => (Electron.WebContents | undefined)[];
  /** The game running under Nexus K, with its decimal Xbox title ID when its package has one. */
  runningGame?: () => Promise<{ title: string; titleId?: string } | undefined>;
  /** Hands an accepted game invite to its game: the running one, or launches it. */
  deliverGameInvite?: (invite: XboxGameInvitation) => Promise<{ title: string; launched: boolean }>;
  /** Party and game invites that arrived since the last list, for pop-ups. */
  newInvites?: (invites: XboxInvite[]) => void;
  /** Whether friends coming online should pop up (the setting). */
  friendAlerts?: () => boolean;
  /** Friends who came online since the last friends list, for a pop-up. */
  friendsOnline?: (friends: XboxFriend[]) => void;
};

/**
 * Xbox friends, messages, party invites and voice parties, bound to the
 * signed-in account and the installed backend's `native-social` service.
 */
export class SocialServices {
  readonly social: XboxSocial;
  readonly party: XboxParty;
  readonly invites: XboxInvites;
  readonly voice: XboxVoiceHost;
  readonly soundboard?: Soundboard;
  private identity = '';
  private invitesTimer: ReturnType<typeof setInterval>;
  private currentInvites: XboxInvite[] = [];
  private currentGameInvites: XboxInvite[] = [];
  /** Party invites the user dismissed, until they expire (Xbox has no decline). */
  private readonly dismissed: DismissedInvites;
  private seenInvites?: Set<string>;
  /** Friends online in the last friends list, for the online pop-up. */
  private readonly presence = new FriendPresence();
  private lastFriendsPoll = 0;
  private lastSlowPoll = 0;
  /** Photos picked for sending, by one-time token. */
  private readonly picked = new Map<string, { photo: OutgoingPhoto; expires: number }>();
  private readonly photoCache = new Map<string, Promise<string>>();

  constructor(private readonly options: Options) {
    const { connection } = options;
    this.social = new XboxSocial(connection);
    this.party = new XboxParty(connection);
    this.invites = new XboxInvites(connection);
    if (options.soundboard) this.soundboard = new Soundboard(options.soundboard);
    this.dismissed = new DismissedInvites(options.dismissedInvites);
    void this.dismissed.load();
    this.voice = new XboxVoiceHost(options.directory, {
      authorizeControl: event => this.fromSurface(event) && Boolean(connection()),
      stateChanged: state => this.send('xbox-voice-state', state),
      leave: () => this.party.leave(),
      canConnect: () => !this.party.active && !this.party.current.id,
      sound: id => { if (!this.soundboard) throw Error('That sound could not be loaded.'); return this.soundboard.read(id); },
    });
    this.party.on('state', state => { this.send('xbox-party-state', state); this.voice.contents?.send('xbox-party-state', state); });
    this.invites.on('change', (invites: XboxInvite[]) => {
      this.currentInvites = this.shown(invites);
      this.currentGameInvites = this.shown(invites, 'game');
      this.send('xbox-game-invites', this.currentGameInvites);
      const fresh = newInvites(this.seenInvites, invites);
      this.seenInvites = new Set([...(this.seenInvites ?? []), ...invites.map(invite => invite.id)]);
      if (fresh.length) this.options.newInvites?.(fresh);
      this.send('xbox-invites', this.currentInvites);
    });
    this.invitesTimer = setInterval(() => { void this.pollInvites(); void this.pollFriends(); }, 20_000);
    this.invitesTimer.unref();
    this.registerIpc();
  }

  /** Clears everything bound to the previous account or backend when either changes. */
  sync(): void {
    const current = this.options.connection();
    const identity = current ? `${current.account}\n${current.binary}` : '';
    if (identity === this.identity) return;
    const hadIdentity = Boolean(this.identity);
    this.identity = identity;
    if (!hadIdentity) return;
    void this.voice.reset();
    this.party.suspend();
    this.invites.clear();
    this.currentInvites = [];
    this.seenInvites = undefined;
    this.presence.reset();
    this.send('xbox-invites', []);
    this.social.clear();
    this.picked.clear();
    this.photoCache.clear();
    resetSocialTransport();
  }

  async shutdown(): Promise<void> {
    clearInterval(this.invitesTimer);
    await this.voice.shutdown().catch(() => undefined);
    resetSocialTransport();
  }

  /**
   * With the backend's long-running social broker an invite check costs nothing. Without it, every
   * check is a new backend process that reads the system keyring (a prompt in keyrings that confirm
   * each access, such as KeePassXC), so check every five minutes instead.
   */
  private async pollInvites(): Promise<void> {
    const current = this.options.connection();
    if (!current) return;
    if (!(await supportsSocialBroker(current.binary).catch(() => false)) && Date.now() - this.lastSlowPoll < 300_000) return;
    this.lastSlowPoll = Date.now();
    await this.invites.list().catch(() => undefined);
  }

  /**
   * Checks friends for the online pop-up once a minute, only through the backend's social broker: without it each
   * check is a new backend process that reads the keyring. Friends lists the launcher loads count too.
   */
  private async pollFriends(): Promise<void> {
    const current = this.options.connection();
    // While alerts are off, keep no baseline: turning them on starts a fresh one instead of announcing everyone since.
    if (this.options.friendAlerts?.() === false) { this.presence.reset(); return; }
    if (!current || Date.now() - this.lastFriendsPoll < 60_000) return;
    if (!(await supportsSocialBroker(current.binary).catch(() => false))) return;
    this.lastFriendsPoll = Date.now();
    await this.friends().catch(() => undefined);
  }

  /** The friends list; anyone who came online since the previous list pops up. */
  private async friends(): Promise<XboxFriend[]> {
    const identity = this.identity, request = this.presence.begin();
    const friends = await this.social.friends();
    // A list from before an account change would announce the new account's friends.
    if (identity === this.identity) {
      const fresh = this.presence.apply(request, friends, this.options.friendAlerts?.() !== false);
      if (fresh.length) this.options.friendsOnline?.(fresh);
    }
    return friends;
  }

  /** Invites to show: unexpired ones of that kind the user hasn't dismissed. */
  private shown(invites: XboxInvite[], kind: XboxInvite['kind'] = 'party'): XboxInvite[] {
    const now = Date.now();
    return invites.filter(invite => invite.kind === kind && invite.expiresAt > now && !this.dismissed.has(invite.id));
  }

  private get gamesSupported(): boolean { return Boolean(this.options.connection()?.games); }

  private pickFile(sender: Electron.WebContents, options: Electron.OpenDialogOptions): Promise<Electron.OpenDialogReturnValue> {
    if (this.options.pickFile) return this.options.pickFile(sender, options);
    const owner = BrowserWindow.fromWebContents(sender);
    return owner ? dialog.showOpenDialog(owner, options) : dialog.showOpenDialog(options);
  }

  private send(channel: string, value: unknown): void {
    for (const contents of this.options.surfaces()) if (contents && !contents.isDestroyed()) contents.send(channel, value);
  }

  private fromSurface(event: Electron.IpcMainInvokeEvent): boolean {
    return event.senderFrame === event.sender.mainFrame && this.options.surfaces().some(contents => contents === event.sender);
  }

  private surface(event: Electron.IpcMainInvokeEvent): void {
    if (!this.fromSurface(event)) throw Error('Social requests must come from Nexus.');
    if (!this.options.connection()) throw Error('Sign in, and install a backend with Xbox social support, to use Friends.');
  }

  private media(event: Electron.IpcMainInvokeEvent): void {
    if (!this.voice.owns(event)) throw Error('Party media must use the shared Nexus audio host.');
  }

  private registerIpc(): void {
    const handle = (channel: string, listener: (event: Electron.IpcMainInvokeEvent, ...args: any[]) => unknown) => ipcMain.handle(channel, listener);
    handle('xbox-social-account', event => { if (!this.fromSurface(event)) throw Error('Social requests must come from Nexus.'); return this.options.connection()?.account; });
    handle('xbox-social-live', async event => {
      if (!this.fromSurface(event)) throw Error('Social requests must come from Nexus.');
      const current = this.options.connection();
      return Boolean(current && await supportsSocialBroker(current.binary).catch(() => false));
    });
    handle('xbox-social-friends', event => { this.surface(event); return this.friends(); });
    handle('xbox-social-inbox', event => { this.surface(event); return this.social.inbox(); });
    handle('xbox-social-conversation', (event, xuid: string) => { this.surface(event); return this.social.conversation(xuid); });
    handle('xbox-social-send', (event, account: string, xuid: string, text: string) => { this.surface(event); return this.social.send(account, xuid, text); });
    handle('xbox-social-photos', event => { this.surface(event); return this.social.photos; });
    handle('xbox-social-pick-photo', async event => {
      this.surface(event);
      if (!this.social.photos) throw Error('Sending photos needs Nexus K backend 0.2.16 or newer. Update it in Settings → Xodus backend.');
      const options: Electron.OpenDialogOptions = { title: 'Send a photo', properties: ['openFile'], filters: [{ name: 'Pictures', extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'] }] };
      const picked = await this.pickFile(event.sender, options);
      const path = picked.filePaths[0];
      if (picked.canceled || !path) return undefined;
      if ((await stat(path)).size > 40_000_000) throw Error('That picture is too large to send.');
      const bytes = await readFile(path);
      const photo = preparePhoto(bytes, nativeImage.createFromBuffer(bytes));
      const now = Date.now();
      for (const [key, value] of this.picked) if (value.expires < now || this.picked.size > 3) this.picked.delete(key);
      const token = randomUUID();
      this.picked.set(token, { photo, expires: now + 15 * 60_000 });
      return { token, preview: `data:${photoMime(photo.fileType)};base64,${photo.data}`, width: photo.width, height: photo.height };
    });
    handle('xbox-social-send-photo', (event, account: string, xuid: string, token: string, text: string) => {
      this.surface(event);
      const picked = typeof token === 'string' ? this.picked.get(token) : undefined;
      if (!picked || picked.expires < Date.now()) throw Error('Pick the photo again.');
      this.picked.delete(token);
      return this.social.sendPhoto(account, xuid, typeof text === 'string' ? text : '', picked.photo);
    });
    handle('xbox-social-photo', (event, url: string) => {
      this.surface(event);
      if (typeof url !== 'string' || !this.social.hasPhoto(url)) throw Error('Open the conversation again to load this photo.');
      let job = this.photoCache.get(url);
      if (!job) {
        job = downloadPhoto(url, (link, init) => net.fetch(link, init), AbortSignal.timeout(30_000));
        job.catch(() => { if (this.photoCache.get(url) === job) this.photoCache.delete(url); });
        this.photoCache.set(url, job);
        while (this.photoCache.size > 40) this.photoCache.delete(this.photoCache.keys().next().value as string);
      }
      return job;
    });
    handle('xbox-soundboard-list', event => { this.surface(event); return this.soundboard?.list() ?? []; });
    handle('xbox-soundboard-add', async event => {
      this.surface(event);
      if (!this.soundboard) throw Error('The soundboard is not available.');
      const options: Electron.OpenDialogOptions = { title: 'Add a sound', properties: ['openFile'], filters: [{ name: 'Sounds', extensions: ['mp3', 'ogg', 'oga', 'opus', 'wav', 'flac', 'm4a', 'aac', 'webm'] }] };
      const picked = await this.pickFile(event.sender, options);
      return picked.canceled || !picked.filePaths[0] ? undefined : this.soundboard.add(picked.filePaths[0]);
    });
    handle('xbox-soundboard-remove', (event, id: string) => { this.surface(event); if (typeof id !== 'string') throw Error('Choose a sound.'); return this.soundboard?.remove(id); });
    handle('xbox-people-search', (event, query: string) => { this.surface(event); return this.social.people('search', query); });
    handle('xbox-people-relationship', (event, xuid: string) => { this.surface(event); return this.social.relationship(xuid); });
    handle('xbox-people-action', (event, account: string, xuid: string, action: XboxRelationshipAction) => { this.surface(event); return this.social.changeRelationship(account, xuid, action); });
    handle('xbox-player-profile', (event, xuid: string) => { this.surface(event); return this.social.profile(xuid); });
    handle('xbox-party-state', event => { if (!this.voice.owns(event)) this.surface(event); return this.party.current; });
    handle('xbox-party-start', (event, offer: string, partyId?: string) => { this.media(event); return this.party.start(offer, partyId); });
    handle('xbox-party-active', event => { if (!this.voice.owns(event)) this.surface(event); return this.party.activeParties(); });
    handle('xbox-party-leave-existing', (event, id: string) => { if (!this.voice.owns(event)) this.surface(event); return this.party.leaveExisting(id); });
    handle('xbox-party-connected', (event, id: string) => { this.media(event); this.party.connected(id); });
    handle('xbox-party-leave', event => { this.media(event); return this.party.leave(); });
    handle('xbox-party-invite', (event, xuid: string) => { this.surface(event); return this.party.invite(xuid); });
    handle('xbox-party-kick', (event, xuid: string) => { this.surface(event); return this.party.kick(xuid); });
    handle('xbox-party-joinability', (event, value: string) => { this.surface(event); return this.party.setJoinability(value); });
    handle('xbox-party-voice-policy', (event, xuid: string) => { this.media(event); return this.party.voiceAllowed(xuid); });
    handle('xbox-party-microphone', event => {
      this.media(event);
      if (this.party.current.phase !== 'connected') throw Error('Connect the Xbox party before enabling your microphone.');
      this.voice.allowMicrophone();
    });
    handle('xbox-party-accept', async (event, offer: string, id: string) => {
      this.media(event);
      const before = this.options.connection();
      const inviteHandle = await this.invites.partyHandle(id);
      const after = this.options.connection();
      if (!this.voice.owns(event) || !before || !after || before.account !== after.account || before.binary !== after.binary)
        throw Error('Xbox party account changed. Select the invitation again.');
      return this.party.accept(offer, inviteHandle);
    });
    handle('xbox-invite-dismiss', async (event, id: string) => {
      this.surface(event);
      if (typeof id !== 'string' || !id || id.length > 300) throw Error('Choose an invite to dismiss.');
      const invite = [...this.currentInvites, ...this.currentGameInvites].find(item => item.id === id);
      const saved = this.dismissed.add(id, Math.max(invite?.expiresAt ?? 0, Date.now() + 3_600_000));
      this.currentInvites = this.currentInvites.filter(item => item.id !== id);
      this.currentGameInvites = this.currentGameInvites.filter(item => item.id !== id);
      this.send('xbox-invites', this.currentInvites);
      this.send('xbox-game-invites', this.currentGameInvites);
      // Hidden for this session either way; only remembering it across restarts can fail.
      await saved.catch(error => console.error('Could not remember the dismissed invite', error));
    });
    handle('xbox-game-session', async (event): Promise<XboxGameSession> => {
      this.surface(event);
      const game = await this.options.runningGame?.(), supported = this.gamesSupported;
      if (!game?.titleId || !supported) return { game, supported };
      try { return { game, supported, activity: await this.party.gameActivity(game.titleId) ?? null }; }
      catch (error) { return { game, supported, activityError: error instanceof Error ? error.message : String(error) }; }
    });
    handle('xbox-game-invite', async (event, xuids: unknown) => {
      this.surface(event);
      if (!this.gamesSupported) throw Error('Game invites need Nexus K backend 0.2.17 or newer. Update it in Settings → Xodus backend.');
      const game = await this.options.runningGame?.();
      if (!game) throw Error('Start a game to invite friends to it.');
      if (!game.titleId) throw Error(`${game.title} has no Xbox title ID, so Xbox can't send invites for it.`);
      if (!Array.isArray(xuids)) throw Error('Choose friends to invite.');
      await this.party.gameInvite(game.titleId, xuids);
    });
    handle('xbox-game-invite-accept', async (event, id: unknown) => {
      this.surface(event);
      if (typeof id !== 'string' || !id || id.length > 300) throw Error('Choose a game invite to accept.');
      if (!this.options.deliverGameInvite) throw Error('Game invites can\'t be accepted here.');
      const result = await this.options.deliverGameInvite(await this.invites.gameInvite(id));
      // Accepted: it stops showing, the same way a dismissed one does.
      const invite = this.currentGameInvites.find(item => item.id === id);
      this.currentGameInvites = this.currentGameInvites.filter(item => item.id !== id);
      this.send('xbox-game-invites', this.currentGameInvites);
      await this.dismissed.add(id, Math.max(invite?.expiresAt ?? 0, Date.now() + 3_600_000)).catch(error => console.error('Could not remember the accepted invite', error));
      return result;
    });
    handle('xbox-game-invites', async event => {
      this.surface(event);
      const invites = await this.invites.list();
      await this.dismissed.load();
      return this.shown(invites, 'game');
    });
    handle('xbox-invites', async event => {
      if (!this.voice.owns(event)) this.surface(event);
      const invites = await this.invites.list();
      await this.dismissed.load();
      return this.shown(invites);
    });
  }
}
