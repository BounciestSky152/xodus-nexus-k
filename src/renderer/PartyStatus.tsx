import { useEffect, useRef, useState } from 'react';
import { Headphones, LoaderCircle, Mic, MicOff, PanelTop, PhoneOff } from 'lucide-react';
import type { XboxFriend, XboxPartyState, XboxVoiceState } from '../shared/types';

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
/** A party worth showing: connecting, connected, leaving, or failed with a party still held. */
export const partyShown = (party: XboxPartyState) => party.phase === 'connecting' || party.phase === 'connected' || party.phase === 'leaving' || (party.phase === 'error' && Boolean(party.id));

/** Top-bar party indicator for the launcher window, with quick mute, leave and overlay controls. */
export function PartyStatus({ initial }: { initial?: { party: XboxPartyState; voice?: XboxVoiceState } } = {}) {
  const [party, setParty] = useState<XboxPartyState>(initial?.party ?? { phase: 'idle', members: [] });
  const [voice, setVoice] = useState<XboxVoiceState | undefined>(initial?.voice);
  const [open, setOpen] = useState(false);
  const [friends, setFriends] = useState<XboxFriend[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const api = window.launcher;
    if (!api?.onXboxPartyState) return;
    void api.getXboxParty().then(setParty, () => undefined);
    void api.getXboxVoiceState().then(setVoice, () => undefined);
    const offParty = api.onXboxPartyState(setParty), offVoice = api.onXboxVoiceState(setVoice);
    return () => { offParty(); offVoice(); };
  }, []);
  const shown = partyShown(party);
  useEffect(() => { if (!shown) setOpen(false); }, [shown]);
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
  const connected = party.phase === 'connected';
  const muted = voice?.muted ?? true;
  const count = party.members.length;
  const label = connected ? `Party · ${count}` : party.phase === 'connecting' ? 'Joining party…' : party.phase === 'leaving' ? 'Leaving party…' : 'Party problem';
  const name = (xuid: string) => xuid === party.selfXuid ? 'You' : friends.find(friend => friend.xuid === xuid)?.gamertag ?? 'Player';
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
        <span>{name(member.xuid)}</span>{member.role === 'owner' ? <small>Leader</small> : null}
        {voice?.mutedMembers.includes(member.xuid) ? <MicOff aria-label="Muted" /> : null}
      </li>)}</ul> : null}
      <div className="party-popover-buttons">
        <button disabled={busy || !voice?.connected} onClick={() => void act(() => window.launcher.controlXboxVoice({ type: 'setMuted', muted: !muted }))}>{muted ? <MicOff /> : <Mic />}{muted ? 'Unmute' : 'Mute'}</button>
        <button disabled={busy || party.phase === 'leaving'} onClick={() => void act(() => window.launcher.controlXboxVoice({ type: 'leave' }))}><PhoneOff />Leave</button>
        <button onClick={() => { setOpen(false); void window.launcher.overlayShow(); }} title="Invite people and see friends in the Nexus overlay"><PanelTop />Overlay</button>
      </div>
      {voice?.audioBlocked ? <button className="party-audio" onClick={() => void act(() => window.launcher.controlXboxVoice({ type: 'resume' }))}>Enable party audio</button> : null}
      {error || party.error ? <p className="party-error">{error || party.error}</p> : null}
    </div> : null}
  </div>;
}
