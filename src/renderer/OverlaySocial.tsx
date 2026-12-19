import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, Headphones, LoaderCircle, MessageSquare, Mic, MicOff, PhoneOff, RefreshCw, Search, Send, UserPlus, Users } from 'lucide-react';
import type { XboxConversation, XboxFriend, XboxInvite, XboxMessage, XboxPartyState, XboxVoiceState } from '../shared/types';
import { Paged } from './Paged';

type Tab = 'friends' | 'messages' | 'party';
/**
 * Whether the backend keeps one social process running. Without it each refresh starts a backend
 * process that reads the system keyring, so automatic refreshes slow right down.
 */
let liveCheck: Promise<boolean> | undefined;
const socialLive = (fresh = false) => (fresh || !liveCheck ? liveCheck = window.launcher.isXboxSocialLive().catch(() => false) : liveCheck);
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

export function Avatar({ src, name, size = 36 }: { src?: string | null; name: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  return <span className="social-avatar" style={{ width: size, height: size, fontSize: size * 0.42 }}>
    {src && !broken ? <img src={src} alt="" onError={() => setBroken(true)} /> : (Array.from(name)[0] ?? '?').toUpperCase()}
  </span>;
}

/** Friends, messages and Xbox voice party for the in-game overlay. */
export function OverlaySocial({ visibleKey }: { visibleKey: number }) {
  const [tab, setTab] = useState<Tab>('friends');
  const [account, setAccount] = useState<string>();
  const [checked, setChecked] = useState(false);
  const [friends, setFriends] = useState<XboxFriend[]>([]);
  const [inbox, setInbox] = useState<XboxConversation[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [chat, setChat] = useState<{ xuid: string; name: string; avatar?: string | null }>();
  const [party, setParty] = useState<XboxPartyState>({ phase: 'idle', members: [] });
  const [voice, setVoice] = useState<XboxVoiceState>({ connected: false, muted: true, audioBlocked: false, mutedMembers: [] });
  const [invites, setInvites] = useState<XboxInvite[]>([]);

  async function load(refresh = false) {
    setLoading(true); setError('');
    try {
      const current = await window.launcher.getXboxSocialAccount();
      setAccount(current); setChecked(true);
      if (!current) return;
      const [people, threads] = await Promise.all([window.launcher.getXboxFriends(), window.launcher.getXboxInbox().catch(() => [] as XboxConversation[])]);
      setFriends(people); setInbox(threads);
      if (refresh) void window.launcher.getXboxInvites().then(setInvites, () => undefined);
    } catch (reasonValue) { setError(reason(reasonValue)); }
    finally { setLoading(false); }
  }

  useEffect(() => { void socialLive(true); void load(visibleKey > 0); }, [visibleKey]);
  // Keep friends, party and invites current while the overlay is on screen.
  useEffect(() => {
    let last = Date.now();
    const timer = setInterval(() => void socialLive().then(live => {
      if (document.visibilityState !== 'visible' || Date.now() - last < (live ? 19_000 : 300_000)) return;
      last = Date.now(); void load(true);
    }), 20_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    void window.launcher.getXboxParty().then(setParty, () => undefined);
    void window.launcher.getXboxVoiceState().then(setVoice, () => undefined);
    void window.launcher.getXboxInvites().then(setInvites, () => undefined);
    const offParty = window.launcher.onXboxPartyState(setParty);
    const offVoice = window.launcher.onXboxVoiceState(setVoice);
    const offInvites = window.launcher.onXboxInvitesChanged(setInvites);
    return () => { offParty(); offVoice(); offInvites(); };
  }, []);

  // Creating, joining or leaving a party changes who is "in a party"; refresh friends right away.
  const phaseSeen = useRef(party.phase);
  useEffect(() => {
    if (phaseSeen.current === party.phase) return;
    phaseSeen.current = party.phase;
    if (party.phase === 'connected' || party.phase === 'idle') void load();
  }, [party.phase]);

  const sorted = useMemo(() => [...friends]
    .filter(friend => !query || friend.gamertag.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => Number(b.online) - Number(a.online) || Number(b.favorite) - Number(a.favorite) || a.gamertag.localeCompare(b.gamertag)), [friends, query]);
  const online = friends.filter(friend => friend.online).length;
  const unread = inbox.filter(thread => thread.unread).length;
  const partyActive = party.phase === 'connected' || party.phase === 'connecting' || party.phase === 'leaving';

  if (checked && !account) return <section className="overlay-card overlay-social"><div className="social-empty">
    <Users /><strong>Friends need sign-in</strong>
    <p>Sign in with your Microsoft account in Nexus K, and make sure Settings → Xodus backend is up to date.</p>
  </div></section>;

  return <section className="overlay-card overlay-social">
    <nav className="social-tabs" role="tablist">
      <button role="tab" aria-selected={tab === 'friends'} className={tab === 'friends' ? 'active' : ''} onClick={() => { setTab('friends'); setChat(undefined); }}><Users />Friends{online ? <b>{online}</b> : null}</button>
      <button role="tab" aria-selected={tab === 'messages'} className={tab === 'messages' ? 'active' : ''} onClick={() => { setTab('messages'); setChat(undefined); }}><MessageSquare />Messages{unread ? <b className="alert">{unread}</b> : null}</button>
      <button role="tab" aria-selected={tab === 'party'} className={tab === 'party' ? 'active' : ''} onClick={() => { setTab('party'); setChat(undefined); void load(); }}><Headphones />Party{partyActive ? <b>{party.members.length || '…'}</b> : invites.length ? <b className="alert">{invites.length}</b> : null}</button>
      <button className="social-refresh" title="Refresh" aria-label="Refresh" disabled={loading} onClick={() => void load(true)}>{loading ? <LoaderCircle className="spin" /> : <RefreshCw />}</button>
    </nav>
    {error ? <p className="social-error">{error}</p> : null}
    <div className="social-body">
      {chat ? <Conversation account={account!} peer={chat} back={() => setChat(undefined)} /> : null}
      {!chat && tab === 'friends' ? <>
        <label className="social-search"><Search /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Find a friend" aria-label="Find a friend" /></label>
        {sorted.length ? <Paged key={query} className="social-list" label="friends" items={sorted} keyOf={friend => friend.xuid} render={friend => <div className="social-row">
          <button className="social-person" onClick={() => setChat({ xuid: friend.xuid, name: friend.gamertag, avatar: friend.avatarUrl })}>
            <span className="social-avatar-wrap"><Avatar src={friend.avatarUrl} name={friend.gamertag} /><i className={friend.online ? 'online' : ''} /></span>
            <span className="social-name"><strong>{friend.gamertag}</strong><small>{friend.inParty ? 'In a party · ' : ''}{friend.presence || (friend.online ? 'Online' : 'Offline')}</small></span>
          </button>
          {partyActive && !party.members.some(member => member.xuid === friend.xuid) ? <InviteButton xuid={friend.xuid} ready={party.phase === 'connected'} /> : null}
        </div>} /> : null}
        {!loading && !sorted.length ? <p className="social-note">{query ? 'No friends match that name.' : 'No friends to show yet.'}</p> : null}
      </> : null}
      {!chat && tab === 'messages' ? <>{inbox.length ? <Paged className="social-list" label="conversations" items={inbox} keyOf={thread => thread.id} render={thread => {
        const peer = thread.participants.length === 1 ? thread.participants[0] : undefined;
        const person = friends.find(friend => friend.xuid === peer);
        const name = person?.gamertag ?? thread.gamertag ?? 'Player';
        const last = thread.lastMessage;
        return <button className={`social-person thread ${thread.unread ? 'unread' : ''}`} disabled={!peer}
          onClick={() => peer && setChat({ xuid: peer, name, avatar: person?.avatarUrl ?? thread.avatarUrl })}>
          <Avatar src={person?.avatarUrl ?? thread.avatarUrl} name={name} />
          <span className="social-name"><strong>{name}</strong><small>{last ? (last.hidden ? 'Message hidden' : `${last.mine ? 'You: ' : ''}${last.text}`) : 'No messages yet'}</small></span>
        </button>;
      }} /> : null}{!loading && !inbox.length ? <p className="social-note">No conversations yet. Pick a friend to start one.</p> : null}</> : null}
      {!chat && tab === 'party' ? <PartyPanel account={account} party={party} voice={voice} invites={invites} friends={friends} /> : null}
    </div>
  </section>;
}

function InviteButton({ xuid, ready = true }: { xuid: string; ready?: boolean }) {
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  return <button className="social-icon" title={ready ? 'Invite to party' : 'Waiting for the party to connect'} aria-label="Invite to party" disabled={!ready || state !== 'idle'}
    onClick={() => { setState('busy'); void window.launcher.inviteXboxPartyFriend(xuid).then(() => setState('sent'), () => setState('idle')); }}>
    {state === 'busy' ? <LoaderCircle className="spin" /> : state === 'sent' ? '✓' : <UserPlus />}
  </button>;
}

function Conversation({ account, peer, back }: { account: string; peer: { xuid: string; name: string; avatar?: string | null }; back: () => void }) {
  const [messages, setMessages] = useState<XboxMessage[]>();
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  async function refresh() {
    try { setMessages(await window.launcher.getXboxConversation(peer.xuid)); setError(''); }
    catch (value) { setError(reason(value)); setMessages(current => current ?? []); }
  }
  useEffect(() => {
    void refresh(); input.current?.focus();
    let last = Date.now();
    const timer = setInterval(() => void socialLive().then(live => {
      if (Date.now() - last < (live ? 7_500 : 60_000)) return;
      last = Date.now(); void refresh();
    }), 8000);
    return () => clearInterval(timer);
  }, [peer.xuid]);
  // No scrollbar: the newest messages that fit sit at the bottom; Older and Newer page through the rest.
  const [end, setEnd] = useState<number>();
  const [first, setFirst] = useState(0);

  async function send(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true); setError('');
    try { await window.launcher.sendXboxMessage(account, peer.xuid, text); setDraft(''); setEnd(undefined); await refresh(); }
    catch (value) { setError(reason(value)); }
    finally { setSending(false); input.current?.focus(); }
  }

  const ordered = [...(messages ?? [])].sort((a, b) => Date.parse(a.timestamp ?? '') - Date.parse(b.timestamp ?? ''));
  const last = Math.min(end ?? ordered.length, ordered.length), shown = ordered.slice(0, last);
  useLayoutEffect(() => {
    const box = list.current;
    if (!box) return;
    const measure = () => {
      const rows = [...box.querySelectorAll<HTMLElement>(':scope > p[data-message]')];
      let top = rows.length;
      for (let i = rows.length - 1; i >= 0 && rows[i].offsetTop >= 0; i--) top = i;
      if (top === rows.length && rows.length) top = rows.length - 1;
      rows.forEach((row, i) => { row.style.visibility = i < top ? 'hidden' : ''; });
      setFirst(top);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [last, messages]);
  const older = first > 0, newer = last < ordered.length;
  return <div className="social-chat">
    <header><button className="social-icon" onClick={back} aria-label="Back"><ArrowLeft /></button><Avatar src={peer.avatar} name={peer.name} size={30} /><strong>{peer.name}</strong>
      {older || newer ? <span className="overlay-pills social-chat-pages">
        <button type="button" disabled={!older} onClick={() => setEnd(first)}>Older</button>
        <button type="button" disabled={!newer} onClick={() => setEnd(current => { const next = (current ?? ordered.length) + Math.max(1, last - first); return next >= ordered.length ? undefined : next; })}>Newer</button>
      </span> : null}</header>
    <div className="social-messages" ref={list}>
      {!messages ? <LoaderCircle className="spin" /> : null}
      {shown.map(message => <p key={message.id} data-message className={message.mine ? 'mine' : ''}>
        <span>{message.hidden ? <em>Message hidden by Xbox</em> : message.text}</span>
        {message.timestamp ? <small>{new Date(message.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small> : null}
      </p>)}
      {messages && !messages.length ? <p className="social-note">Say hi to {peer.name}.</p> : null}
    </div>
    {error ? <p className="social-error">{error}</p> : null}
    <form onSubmit={event => void send(event)}>
      <input ref={input} value={draft} maxLength={256} onChange={event => setDraft(event.target.value)} placeholder={`Message ${peer.name}`} aria-label={`Message ${peer.name}`}
        onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation(); }} />
      <button className="social-send" disabled={sending || !draft.trim()} aria-label="Send">{sending ? <LoaderCircle className="spin" /> : <Send />}</button>
    </form>
  </div>;
}

function PartyPanel({ account, party, voice, invites, friends }: { account?: string; party: XboxPartyState; voice: XboxVoiceState; invites: XboxInvite[]; friends: XboxFriend[] }) {
  const [asked, setAsked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [existing, setExisting] = useState<string[]>([]);
  useEffect(() => { if (party.phase === 'idle') void window.launcher.getXboxActiveParties().then(setExisting, () => setExisting([])); }, [party.phase]);
  async function act(run: () => Promise<unknown>) {
    setBusy(true); setError('');
    try { await run(); } catch (value) { setError(reason(value)); } finally { setBusy(false); }
  }
  const connected = party.phase === 'connected';
  const partyActive = connected || party.phase === 'connecting';
  const memberIds = new Set(party.members.map(member => member.xuid));
  const inviteable = friends.filter(friend => friend.online && !memberIds.has(friend.xuid)).sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.gamertag.localeCompare(b.gamertag));
  const inviteFrom = (friend: XboxFriend) => invites.find(invite => invite.kind === 'party' && (invite.sender === friend.xuid || invite.gamertag === friend.gamertag));
  const partying = friends.filter(friend => friend.inParty || inviteFrom(friend)).sort((a, b) => a.gamertag.localeCompare(b.gamertag));
  const name = (xuid: string) => xuid === party.selfXuid ? 'You' : friends.find(friend => friend.xuid === xuid)?.gamertag ?? 'Player';
  const avatar = (xuid: string) => friends.find(friend => friend.xuid === xuid)?.avatarUrl;
  return <div className="social-party">
    {party.phase === 'idle' || party.phase === 'error' && !party.id ? existing.length
      ? <div className="social-party-card"><p>A voice party is already active on your account.</p>
        <div className="social-party-buttons">
          <button className="party-primary" disabled={busy} onClick={() => void act(() => window.launcher.controlXboxVoice({ type: 'start', partyId: existing[0] }))}>{busy ? <LoaderCircle className="spin" /> : <Headphones />}Connect here</button>
          <button disabled={busy} onClick={() => void act(async () => { await window.launcher.leaveExistingXboxParty(existing[0]); setExisting(await window.launcher.getXboxActiveParties()); })}><PhoneOff />Leave it</button>
        </div></div>
      : <div className="social-party-card"><p>Start a voice party, then invite friends right here.</p>
        <button className="party-primary" disabled={busy} onClick={() => void act(() => window.launcher.controlXboxVoice({ type: 'start' }))}>{busy ? <LoaderCircle className="spin" /> : <Headphones />}Start a party</button></div>
      : <div className="social-party-card">
        <p><strong>{connected ? 'In a party' : party.phase === 'connecting' ? 'Connecting…' : party.phase === 'leaving' ? 'Leaving…' : 'Party'}</strong>{connected ? ` · ${party.members.length} ${party.members.length === 1 ? 'person' : 'people'}` : ''}</p>
        <div className="social-party-buttons">
          <button disabled={busy || !voice.connected} onClick={() => void act(() => window.launcher.controlXboxVoice({ type: 'setMuted', muted: !voice.muted }))}>{voice.muted ? <MicOff /> : <Mic />}{voice.muted ? 'Unmute' : 'Mute'}</button>
          <button disabled={party.phase === 'leaving'} onClick={() => void act(() => window.launcher.controlXboxVoice({ type: 'leave' }))}><PhoneOff />Leave</button>
        </div>
        {voice.audioBlocked ? <button onClick={() => void act(() => window.launcher.controlXboxVoice({ type: 'resume' }))}>Enable party audio</button> : null}
      </div>}
    {party.members.length ? <Paged className="social-list" label="party members" style={{ flexGrow: party.members.length }} items={party.members} keyOf={member => member.xuid} render={member => {
      const self = member.xuid === party.selfXuid, muted = voice.mutedMembers.includes(member.xuid);
      return <div className="social-row">
        <span className="social-person static"><Avatar src={avatar(member.xuid)} name={name(member.xuid)} /><span className="social-name"><strong>{name(member.xuid)}</strong>{member.role === 'owner' ? <small>Party leader</small> : null}</span></span>
        {self ? <span className="social-icon passive">{voice.muted ? <MicOff /> : <Mic />}</span>
          : <button className="social-icon" disabled={busy} aria-pressed={muted} aria-label={muted ? `Unmute ${name(member.xuid)}` : `Mute ${name(member.xuid)}`}
            onClick={() => void act(() => window.launcher.controlXboxVoice({ type: 'mute', xuid: member.xuid, muted: !muted }))}>{muted ? <MicOff /> : <Mic />}</button>}
      </div>;
    }} /> : null}
    {partyActive ? <><h3>Invite friends</h3>{inviteable.length ? <Paged className="social-list" label="friends to invite" style={{ flexGrow: inviteable.length }} items={inviteable} keyOf={friend => friend.xuid} render={friend => <div className="social-row">
      <span className="social-person static"><Avatar src={friend.avatarUrl} name={friend.gamertag} /><span className="social-name"><strong>{friend.gamertag}</strong><small>{friend.inParty ? 'In a party · ' : ''}{friend.presence || 'Online'}</small></span></span>
      <InviteButton xuid={friend.xuid} ready={connected} />
    </div>} /> : <p className="social-note">No friends are online to invite right now.</p>}</> : null}
    {!party.id ? <><h3>Friends' parties</h3>{partying.length ? <Paged className="social-list" label="friends' parties" style={{ flexGrow: partying.length }} items={partying} keyOf={friend => friend.xuid} render={friend => {
      const invite = inviteFrom(friend);
      return <div className="social-row">
        <span className="social-person static"><Avatar src={friend.avatarUrl} name={friend.gamertag} /><span className="social-name"><strong>{friend.gamertag}</strong><small>{invite ? 'Invited you · ' : ''}{friend.presence || 'In a party'}</small></span></span>
        {invite
          ? <button className="party-join" disabled={busy || invite.expiresAt <= Date.now()} onClick={() => void act(() => window.launcher.controlXboxVoice({ type: 'accept', inviteId: invite.id }))}>Join</button>
          : <button disabled={busy || !account || asked.includes(friend.xuid)} title="Xbox only lets you into a friend's party with an invite. This messages them to send one; it shows up here as Join."
            onClick={() => void act(async () => { await window.launcher.sendXboxMessage(account!, friend.xuid, 'Hey, can you invite me to your party?'); setAsked(list => [...list, friend.xuid]); })}>{asked.includes(friend.xuid) ? 'Asked' : 'Ask to join'}</button>}
      </div>;
    }} /> : <p className="social-note">None of your friends are in a party right now.</p>}</> : null}
    {invites.length ? <><h3>Party invites</h3><Paged className="social-list" label="party invites" style={{ flexGrow: invites.length }} items={invites} keyOf={invite => invite.id} render={invite => <div className="social-row">
      <span className="social-person static"><Avatar name={invite.gamertag} /><span className="social-name"><strong>{invite.gamertag}</strong><small>{invite.titleName ?? 'Voice party'}</small></span></span>
      <button className="party-join" disabled={busy || Boolean(party.id) || invite.expiresAt <= Date.now()} onClick={() => void act(() => window.launcher.controlXboxVoice({ type: 'accept', inviteId: invite.id }))}>Join</button>
    </div>} /></> : null}
    {error || party.error || voice.error ? <p className="social-error">{error || party.error || voice.error}</p> : null}
  </div>;
}
