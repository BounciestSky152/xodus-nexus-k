import { ipcMain } from 'electron';
import type { XboxInvite } from '../shared/types.js';
import { XboxSocial } from './xbox-native-social.js';
import { resetSocialTransport } from './xbox-social-transport.js';
import { XboxParty } from './xbox-party.js';
import { XboxInvites } from './xbox-invites.js';
import { XboxVoiceHost } from './xbox-voice-host.js';
import { newInvites } from './toasts.js';
import { supportsSocialBroker } from './xbox-social-transport.js';

export type SocialConnection = { account: string; binary: string };
type Options = {
  /** Compiled main-process directory, used to find the preload and renderer. */
  directory: string;
  connection: () => SocialConnection | undefined;
  /** Launcher surfaces (main window, overlay) allowed to use Friends, chat and party. */
  surfaces: () => (Electron.WebContents | undefined)[];
  /** Party and game invites that arrived since the last list, for pop-ups. */
  newInvites?: (invites: XboxInvite[]) => void;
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
  private identity = '';
  private invitesTimer: ReturnType<typeof setInterval>;
  private currentInvites: XboxInvite[] = [];
  private seenInvites?: Set<string>;
  private lastSlowPoll = 0;

  constructor(private readonly options: Options) {
    const { connection } = options;
    this.social = new XboxSocial(connection);
    this.party = new XboxParty(connection);
    this.invites = new XboxInvites(connection);
    this.voice = new XboxVoiceHost(options.directory, {
      authorizeControl: event => this.fromSurface(event) && Boolean(connection()),
      stateChanged: state => this.send('xbox-voice-state', state),
      leave: () => this.party.leave(),
      canConnect: () => !this.party.active && !this.party.current.id,
    });
    this.party.on('state', state => { this.send('xbox-party-state', state); this.voice.contents?.send('xbox-party-state', state); });
    this.invites.on('change', (invites: XboxInvite[]) => {
      this.currentInvites = invites.filter(invite => invite.kind === 'party');
      const fresh = newInvites(this.seenInvites, invites);
      this.seenInvites = new Set([...(this.seenInvites ?? []), ...invites.map(invite => invite.id)]);
      if (fresh.length) this.options.newInvites?.(fresh);
      this.send('xbox-invites', this.currentInvites);
    });
    this.invitesTimer = setInterval(() => void this.pollInvites(), 20_000);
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
    this.send('xbox-invites', []);
    this.social.clear();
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
    handle('xbox-social-friends', event => { this.surface(event); return this.social.friends(); });
    handle('xbox-social-inbox', event => { this.surface(event); return this.social.inbox(); });
    handle('xbox-social-conversation', (event, xuid: string) => { this.surface(event); return this.social.conversation(xuid); });
    handle('xbox-social-send', (event, account: string, xuid: string, text: string) => { this.surface(event); return this.social.send(account, xuid, text); });
    handle('xbox-people-search', (event, query: string) => { this.surface(event); return this.social.people('search', query); });
    handle('xbox-player-profile', (event, xuid: string) => { this.surface(event); return this.social.profile(xuid); });
    handle('xbox-party-state', event => { if (!this.voice.owns(event)) this.surface(event); return this.party.current; });
    handle('xbox-party-start', (event, offer: string, partyId?: string) => { this.media(event); return this.party.start(offer, partyId); });
    handle('xbox-party-active', event => { if (!this.voice.owns(event)) this.surface(event); return this.party.activeParties(); });
    handle('xbox-party-leave-existing', (event, id: string) => { if (!this.voice.owns(event)) this.surface(event); return this.party.leaveExisting(id); });
    handle('xbox-party-connected', (event, id: string) => { this.media(event); this.party.connected(id); });
    handle('xbox-party-leave', event => { this.media(event); return this.party.leave(); });
    handle('xbox-party-invite', (event, xuid: string) => { this.surface(event); return this.party.invite(xuid); });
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
    handle('xbox-invites', async event => {
      if (!this.voice.owns(event)) this.surface(event);
      return (await this.invites.list()).filter(invite => invite.kind === 'party');
    });
  }
}
