import { useEffect, useRef, useState } from 'react';
import { Headphones, LoaderCircle, Mic, MicOff, PanelTop, PhoneOff } from 'lucide-react';
import type { AppSnapshot, XboxFriend, XboxInvite, XboxPartyState, XboxVoiceState } from '../shared/types';
import { usePartyProfiles, VoiceAvatar } from './OverlaySocial';

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
/** A party worth showing: connecting, connected, leaving, or failed with a party still held. */
export const partyShown = (party: XboxPartyState) => party.phase === 'connecting' || party.phase === 'connected' || party.phase === 'leaving' || (party.phase === 'error' && Boolean(party.id));

/**
 * Top-bar party button for the launcher window. In a party it shows the party with quick mute, leave and
 * overlay controls; otherwise (whenever Xbox social is available) it offers Start a party and pending invites.
 */
/** Changes whenever sign-in or the backend changes in a way that can turn Xbox social on or off. */
export function socialReadiness(data: Pick<AppSnapshot, 'auth' | 'backend'>): string {
  return [data.auth.stored, data.auth.username, data.auth.running, data.backend.available, data.backend.binaryPath, data.backend.capabilities.nativeSocial, data.backend.version].map(String).join('|');
}

export function PartyStatus({ initial, readiness }: { initial?: { party: XboxPartyState; voice?: XboxVoiceState; available?: boolean; invites?: XboxInvite[] }; readiness?: string } = {}) {
  const [party, setParty] = useState<XboxPartyState>(initial?.party ?? { phase: 'idle', members: [] });
  const [voice, setVoice] = useState<XboxVoiceState | undefined>(initial?.voice);
  const [available, setAvailable] = useState(initial?.available ?? false);
  const [invites, setInvites] = useState<XboxInvite[]>(initial?.invites ?? []);
  const [open, setOpen] = useState(false);
  const [friends, setFriends] = useState<XboxFriend[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const box = useRef<HTMLDivElement>(null);
  // Social needs a sign-in and a backend with social support.
  const check = useRef(() => {
    const api = window.launcher;
    if (!api?.getXboxSocialAccount) return;
    void api.getXboxSocialAccount().then(account => {
      setAvailable(Boolean(account));
      if (account) void api.getXboxInvites().then(setInvites, () => undefined);
    }, () => setAvailable(false));
  }).current;
  useEffect(() => {
    const api = window.launcher;
    if (!api?.onXboxPartyState) return;
    void api.getXboxParty().then(setParty, () => undefined);
    void api.getXboxVoiceState().then(setVoice, () => undefined);
    const offParty = api.onXboxPartyState(setParty), offVoice = api.onXboxVoiceState(setVoice), offInvites = api.onXboxInvitesChanged(setInvites);
    // Check again whenever the window comes back.
    window.addEventListener('focus', check);
    return () => { offParty(); offVoice(); offInvites(); window.removeEventListener('focus', check); };
  }, []);
  // Sign-in and the backend can get ready after the window opens, as after an update: check again when they change.
  useEffect(check, [readiness]);
  const inParty = partyShown(party);
  const shown = inParty || available;
  useEffect(() => { if (!shown) setOpen(false); }, [shown]);
  // Before any early return: starting or joining a party must not change which hooks run, or React tears down the window.
  const profiles = usePartyProfiles(open && inParty ? party.members.map(member => member.xuid) : [], friends);
  useEffect(() => {
    if (!open) return;
    void window.launcher.getXboxFriends().then(setFriends, () => undefined);
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);
  if (!shown) return null;

  async function act(run: () => Promise<unknown>) {
    setBusy(true); setError('');
    try { await run(); } catch (value) { setError(reason(value)); } finally { setBusy(false); }
  }
  const pending = invites.filter(invite => invite.kind === 'party' && invite.expiresAt > Date.now());
  if (!inParty) return <div className="party-status" ref={box}>
    <button className="party-pill idle" aria-expanded={open} title={pending.length ? `Xbox party · ${pending.length} invite${pending.length === 1 ? '' : 's'}` : 'Xbox party'} onClick={() => setOpen(value => !value)}>
      <Headphones /><strong>Party</strong>{pending.length ? <span className="party-badge">{pending.length}</span> : null}
    </button>
    {open ? <div className="party-popover" role="dialog" aria-label="Xbox party">
      <p><strong>Not in a party</strong>{pending.length ? '' : ' · Start one, or join a friend from the overlay.'}</p>
      {pending.length ? <ul>{pending.slice(0, 4).map(invite => <li key={invite.id}>
        <span><strong>{invite.gamertag}</strong> invited you</span>
        <button className="party-join" disabled={busy} onClick={() => void act(() => window.launcher.controlXboxVoice({ type: 'accept', inviteId: invite.id }))}>Join</button>
      </li>)}</ul> : null}
      <div className="party-popover-buttons">
        <button className="party-start" disabled={busy} onClick={() => void act(() => window.launcher.controlXboxVoice({ type: 'start' }))}>{busy ? <LoaderCircle className="spin" /> : <Headphones />}Start a party</button>
        <button onClick={() => { setOpen(false); void window.launcher.overlayShow(); }} title="Friends, invites and parties in the Kilohertz overlay"><PanelTop />Overlay</button>
      </div>
      {error || (party.phase === 'error' ? party.error : '') ? <p className="party-error">{error || party.error}</p> : null}
    </div> : null}
  </div>;

  const connected = party.phase === 'connected';
  const muted = voice?.muted ?? true;
  const count = party.members.length;
  const label = connected ? `Party · ${count}` : party.phase === 'connecting' ? 'Joining party…' : party.phase === 'leaving' ? 'Leaving party…' : 'Party problem';
  const name = (xuid: string) => friends.find(friend => friend.xuid === xuid)?.gamertag ?? profiles[xuid]?.gamertag ?? (xuid === party.selfXuid ? 'You' : 'Player');
  const avatar = (xuid: string) => friends.find(friend => friend.xuid === xuid)?.avatarUrl ?? profiles[xuid]?.avatarUrl;
  const title = connected ? `In an Xbox party with ${count} ${count === 1 ? 'person' : 'people'}${voice?.connected ? muted ? ', your mic is muted' : ', your mic is on' : ''}` : label;

  return <div className="party-status" ref={box}>
    <button className={`party-pill ${party.phase}`} aria-expanded={open} aria-label={title} title={title} onClick={() => setOpen(value => !value)}>
      {party.phase === 'connecting' || party.phase === 'leaving' ? <LoaderCircle className="spin" /> : <Headphones />}
      <strong>{label}</strong>
      {connected && voice?.connected ? (muted ? <MicOff className="party-mic off" /> : <Mic className="party-mic" />) : null}
    </button>
    {open ? <div className="party-popover" role="dialog" aria-label="Xbox party">
      <p><strong>{connected ? 'In a party' : label}</strong>{connected ? ` · ${party.joinability === 'followedByMembers' ? 'Friends can join' : 'Invite only'}` : ''}</p>
      {count ? <ul>{party.members.map(member => <li key={member.xuid}>
        <VoiceAvatar src={avatar(member.xuid)} name={name(member.xuid)} size={26} level={voice?.levels?.[member.xuid === party.selfXuid ? 'self' : member.xuid] ?? 0} bands={voice?.bands?.[member.xuid === party.selfXuid ? 'self' : member.xuid]} />
        <span>{name(member.xuid)}</span>{member.role === 'owner' ? <small>Leader</small> : null}
        {voice?.mutedMembers.includes(member.xuid) ? <MicOff aria-label="Muted" /> : null}
      </li>)}</ul> : null}
      <div className="party-popover-buttons">
        <button disabled={busy || !voice?.connected} onClick={() => void act(() => window.launcher.controlXboxVoice({ type: 'setMuted', muted: !muted }))}>{muted ? <MicOff /> : <Mic />}{muted ? 'Unmute' : 'Mute'}</button>
        <button disabled={busy || party.phase === 'leaving'} onClick={() => void act(() => window.launcher.controlXboxVoice({ type: 'leave' }))}><PhoneOff />Leave</button>
        <button onClick={() => { setOpen(false); void window.launcher.overlayShow(); }} title="Invite people and see friends in the Kilohertz overlay"><PanelTop />Overlay</button>
      </div>
      {voice?.audioBlocked ? <button className="party-audio" onClick={() => void act(() => window.launcher.controlXboxVoice({ type: 'resume' }))}>Enable party audio</button> : null}
      {error || party.error ? <p className="party-error">{error || party.error}</p> : null}
    </div> : null}
  </div>;
}
