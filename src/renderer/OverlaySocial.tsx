import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { ArrowLeft, AudioLines, Check, ListChecks, Gamepad2, Volume1, Volume2, VolumeX, Ellipsis, Headphones, ImagePlus, LoaderCircle, Lock, MessageSquare, Mic, MicOff, PhoneOff, Plus, RefreshCw, Search, Send, Trash2, UserCheck, UserPlus, UserX, Users, X } from 'lucide-react';
import { BUILTIN_SOUNDS } from './soundboard-sounds';
import type { XboxConversation, XboxFriend, XboxInvite, XboxMessage, XboxPartyState, XboxPerson, XboxPhoto, XboxVoiceState } from '../shared/types';
import type { XboxGameSession, XboxPlayerProfile } from '../shared/xbox-social';
import { Paged } from './Paged';

type Tab = 'friends' | 'messages' | 'party';
/**
 * Whether the backend keeps one social process running. Without it each refresh starts a backend
 * process that reads the system keyring, so automatic refreshes slow right down.
 */
let liveCheck: Promise<boolean> | undefined;
const socialLive = (fresh = false) => (fresh || !liveCheck ? liveCheck = window.launcher.isXboxSocialLive().catch(() => false) : liveCheck);
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
/** Invites still worth answering: unexpired, and not from someone already in your party (that's the party you're in). */
export const currentInvites = (invites: XboxInvite[], party: XboxPartyState, now = Date.now()) =>
  invites.filter(invite => invite.expiresAt > now && !(party.id && party.members.some(member => member.xuid === invite.sender)));
const inviteFrom = (invites: XboxInvite[], friend: XboxFriend) => invites.find(invite => invite.kind === 'party' && (invite.sender === friend.xuid || invite.gamertag === friend.gamertag));
const byPresence = (a: XboxFriend, b: XboxFriend) => Number(b.online) - Number(a.online) || Number(b.favorite) - Number(a.favorite) || a.gamertag.localeCompare(b.gamertag);
/** Accepting while in a party leaves that one first; Xbox allows one party at a time. */
async function joinInvite(id: string, inParty: boolean) {
  if (inParty) await window.launcher.controlXboxVoice({ type: 'leave' });
  await window.launcher.controlXboxVoice({ type: 'accept', inviteId: id });
}

const profileCache = new Map<string, Promise<XboxPlayerProfile | undefined>>();
/** Gamertags and pictures for party members who aren't in your friends list, you included. */
export function usePartyProfiles(xuids: string[], friends: XboxFriend[]): Record<string, XboxPlayerProfile> {
  const [profiles, setProfiles] = useState<Record<string, XboxPlayerProfile>>({});
  const wanted = xuids.filter(xuid => !friends.some(friend => friend.xuid === xuid)).sort().join(',');
  useEffect(() => {
    let current = true;
    for (const xuid of wanted ? wanted.split(',') : []) {
      if (!profileCache.has(xuid)) profileCache.set(xuid, window.launcher.getXboxPlayerProfile(xuid).catch(() => { profileCache.delete(xuid); return undefined; }));
      void profileCache.get(xuid)!.then(profile => { if (current && profile) setProfiles(all => all[xuid] ? all : { ...all, [xuid]: profile }); });
    }
    return () => { current = false; };
  }, [wanted]);
  return profiles;
}

const VOICE_BARS = 20;
/** Bar i of the radial visualizer shows a band mirrored left and right: low voices at the top, high ones at the bottom. */
export const voiceBar = (index: number, bands = '') => {
  const angle = index * 360 / VOICE_BARS, band = Math.min(11, Math.floor(Math.min(angle, 360 - angle) / 180 * 12));
  return Number(bands[band] ?? 0) / 9;
};
/** A party member's picture inside a radial sound visualizer that moves with their voice, like the Xbox app's. */
export function VoiceAvatar({ src, name, level = 0, bands, size = 36 }: { src?: string | null; name: string; level?: number; bands?: string; size?: number }) {
  // Older voice owners send only a level: draw an even ring for it.
  const shown = bands ?? (level ? String(Math.round(level / 4 * 9)).repeat(12) : '');
  return <span className={`voice-ring${level ? ' speaking' : ''}`} style={{ ['--voice-level' as string]: level, ['--voice-size' as string]: `${size}px` }} aria-label={level ? `${name} is talking` : undefined}>
    <Avatar src={src} name={name} size={size} />
    <span className="voice-bars" aria-hidden="true">{Array.from({ length: VOICE_BARS }, (_, index) => <b key={index} style={{ ['--a' as string]: `${index * 360 / VOICE_BARS}deg`, ['--v' as string]: (0.18 + voiceBar(index, shown) * 0.82).toFixed(2) }} />)}</span>
  </span>;
}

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
  const [adding, setAdding] = useState(false);
  const [chat, setChat] = useState<{ xuid: string; name: string; avatar?: string | null }>();
  const [party, setParty] = useState<XboxPartyState>({ phase: 'idle', members: [] });
  const [voice, setVoice] = useState<XboxVoiceState>({ connected: false, muted: true, audioBlocked: false, mutedMembers: [] });
  const [allInvites, setInvites] = useState<XboxInvite[]>([]);
  // Re-check when the next invite expires, so an expired one disappears while the overlay is open.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const next = Math.min(...allInvites.map(invite => invite.expiresAt).filter(time => time > Date.now()));
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(next - Date.now() + 100, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [allInvites, now]);
  const invites = currentInvites(allInvites, party, now);
  const [asked, setAsked] = useState<string[]>([]);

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
  const join = { party, invites, account, asked, ask: (xuid: string) => setAsked(list => [...list, xuid]), fail: setError };

  if (checked && !account) return <section className="overlay-card overlay-social"><div className="social-empty">
    <Users /><strong>Friends need sign-in</strong>
    <p>Sign in with your Microsoft account in Nexus K, and make sure Settings → Xodus backend is up to date.</p>
  </div></section>;

  return <section className="overlay-card overlay-social">
    <nav className="social-tabs" role="tablist">
      <button role="tab" aria-selected={tab === 'friends'} className={tab === 'friends' ? 'active' : ''} onClick={() => { setTab('friends'); setChat(undefined); setAdding(false); }}><Users />Friends{online ? <b>{online}</b> : null}</button>
      <button role="tab" aria-selected={tab === 'messages'} className={tab === 'messages' ? 'active' : ''} onClick={() => { setTab('messages'); setChat(undefined); }}><MessageSquare />Messages{unread ? <b className="alert">{unread}</b> : null}</button>
      <button role="tab" aria-selected={tab === 'party'} className={tab === 'party' ? 'active' : ''} onClick={() => { setTab('party'); setChat(undefined); void load(); }}><Headphones />Party{partyActive ? <b>{party.members.length || '…'}</b> : invites.length ? <b className="alert">{invites.length}</b> : null}</button>
      <button className="social-refresh" title="Refresh" aria-label="Refresh" disabled={loading} onClick={() => void load(true)}>{loading ? <LoaderCircle className="spin" /> : <RefreshCw />}</button>
    </nav>
    {error ? <p className="social-error">{error}</p> : null}
    <div className="social-body">
      {!chat && tab !== 'party' && invites.length ? <div className="social-invite-banner" role="status">
        <Headphones /><span><strong>{invites[0].gamertag}</strong> invited you to a party{invites.length > 1 ? ` · ${invites.length - 1} more` : ''}</span>
        <JoinButton invite={invites[0]} inParty={Boolean(party.id)} fail={setError} />
        {invites.length > 1 ? <button className="social-banner-more" onClick={() => setTab('party')}>View all</button> : null}
        <DismissInvite invite={invites[0]} fail={setError} />
      </div> : null}
      {chat ? <Conversation account={account!} peer={chat} back={() => setChat(undefined)} /> : null}
      {!chat && tab === 'friends' && adding ? <AddFriendPicker account={account} friends={friends} back={() => setAdding(false)} /> : null}
      {!chat && tab === 'friends' && !adding ? <>
        <div className="social-search-row">
          <label className="social-search"><Search /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Find a friend" aria-label="Find a friend" /></label>
          <button className="social-add-friend" onClick={() => setAdding(true)} title="Search any gamertag and send a friend request"><UserPlus />Add friend</button>
        </div>
        {sorted.length ? <Paged key={query} className="social-list" label="friends" items={sorted} keyOf={friend => friend.xuid} render={friend => <div className="social-row">
          <button className="social-person" onClick={() => setChat({ xuid: friend.xuid, name: friend.gamertag, avatar: friend.avatarUrl })}>
            <span className="social-avatar-wrap"><Avatar src={friend.avatarUrl} name={friend.gamertag} /><i className={friend.online ? 'online' : ''} /></span>
            <span className="social-name"><strong>{friend.gamertag}</strong><small>{friend.inParty ? 'In a party · ' : ''}{friend.presence || (friend.online ? 'Online' : 'Offline')}</small></span>
          </button>
          {partyActive ? (!party.members.some(member => member.xuid === friend.xuid) ? <InviteButton xuid={friend.xuid} ready={party.phase === 'connected'} /> : null)
            : <JoinAction friend={friend} {...join} />}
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
          <span className="social-name"><strong>{name}</strong><small>{last ? (last.hidden ? 'Message hidden' : `${last.mine ? 'You: ' : ''}${last.text || (last.images?.length ? 'Photo' : '')}`) : 'No messages yet'}</small></span>
        </button>;
      }} /> : null}{!loading && !inbox.length ? <p className="social-note">No conversations yet. Pick a friend to start one.</p> : null}</> : null}
      {!chat && tab === 'party' ? <PartyPanel party={party} voice={voice} invites={invites} friends={friends} join={join} /> : null}
    </div>
  </section>;
}

type InviteState = 'busy' | 'sent' | 'failed';
function InviteButton({ xuid, ready = true, state: shared, invite }: { xuid: string; ready?: boolean; state?: InviteState; invite?: (xuid: string) => void }) {
  const [own, setOwn] = useState<InviteState>();
  const state = invite ? shared : own;
  const send = invite ?? (() => { setOwn('busy'); void window.launcher.inviteXboxPartyFriend(xuid).then(() => setOwn('sent'), () => setOwn('failed')); });
  return <button className="social-icon" title={!ready ? 'Waiting for the party to connect' : state === 'failed' ? 'Invite failed. Try again' : state === 'sent' ? 'Invited' : 'Invite to party'}
    aria-label="Invite to party" disabled={!ready || state === 'busy' || state === 'sent'} onClick={() => send(xuid)}>
    {state === 'busy' ? <LoaderCircle className="spin" /> : state === 'sent' ? '✓' : <UserPlus />}
  </button>;
}

type JoinContext = { party: XboxPartyState; invites: XboxInvite[]; account?: string; asked: string[]; ask: (xuid: string) => void; fail: (message: string) => void };

function JoinButton({ invite, inParty, fail }: { invite: XboxInvite; inParty: boolean; fail: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  const expired = invite.expiresAt <= Date.now();
  return <button className="party-join" disabled={busy || expired} title={expired ? 'This invite has expired' : inParty ? 'Leaves your party, then joins this one' : `Join ${invite.gamertag}'s party`}
    onClick={() => { setBusy(true); fail(''); void joinInvite(invite.id, inParty).catch(value => fail(reason(value))).finally(() => setBusy(false)); }}>
    {busy ? <LoaderCircle className="spin" /> : <Headphones />}{expired ? 'Expired' : inParty ? 'Leave & join' : 'Join'}
  </button>;
}

const joinRules: Record<string, string> = { Public: 'anyone can join', Followed: 'friends can join', InviteOnly: 'invite only' };
/** What Xbox knows about you in the running game, and whether invites can be sent for it. */
export function gameSessionStatus(session: XboxGameSession | undefined, title: string): { ready: boolean; text: string } {
  if (!session) return { ready: false, text: 'Checking your Xbox session…' };
  if (!session.supported) return { ready: false, text: 'Game invites need Nexus K backend 0.2.17 or newer. Update it in Settings → Xodus backend.' };
  if (!session.game?.titleId) return { ready: false, text: `${title} has no Xbox title ID, so Xbox can't send invites for it.` };
  if (session.activityError) return { ready: true, text: session.activityError };
  if (!session.activity) return { ready: true, text: 'Xbox doesn’t see an online session from you in this game yet. Host or join one in the game, then invite friends.' };
  const { joinRestriction, currentPlayers, maxPlayers } = session.activity;
  const players = currentPlayers !== undefined && maxPlayers ? ` · ${currentPlayers}/${maxPlayers} players` : '';
  return { ready: true, text: `In an online session${joinRestriction ? ` · ${joinRules[joinRestriction]}` : ''}${players}` };
}

/** Overlay tab beside Achievements: the running game's invites, in its own card. */
export function GameInvitesCard({ game, invites, visibleKey }: { game: { id: string; title: string }; invites: XboxInvite[]; visibleKey: number }) {
  const [friends, setFriends] = useState<XboxFriend[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    void window.launcher.getXboxSocialAccount().then(account => {
      if (!account) { if (current) setError('Sign in with your Microsoft account in Nexus K to invite friends.'); return; }
      return window.launcher.getXboxFriends().then(people => { if (current) setFriends(people); });
    }).catch(value => { if (current) setError(reason(value)); });
    return () => { current = false; };
  }, [visibleKey]);
  return <section className="overlay-card overlay-social overlay-game-invites">
    {error ? <p className="social-error">{error}</p> : null}
    <div className="social-body"><GamePanel game={game} friends={friends} invites={invites} fail={setError} /></div>
  </section>;
}

/** The running game: invite online friends to it, and see the game invites you got. */
export function GamePanel({ game, friends, invites, fail }: { game: { id: string; title: string }; friends: XboxFriend[]; invites: XboxInvite[]; fail: (message: string) => void }) {
  const [session, setSession] = useState<XboxGameSession>();
  const [checking, setChecking] = useState(false);
  const [sent, setSent] = useState<Record<string, InviteState>>({});
  async function check() {
    setChecking(true);
    try { setSession(await window.launcher.getXboxGameSession()); }
    catch (error) { fail(reason(error)); }
    finally { setChecking(false); }
  }
  useEffect(() => { setSession(undefined); setSent({}); void check(); }, [game.id]);
  function invite(xuid: string) {
    setSent(state => ({ ...state, [xuid]: 'busy' })); fail('');
    void window.launcher.inviteToXboxGame([xuid]).then(() => setSent(state => ({ ...state, [xuid]: 'sent' })),
      error => { setSent(state => ({ ...state, [xuid]: 'failed' })); fail(reason(error)); });
  }
  const status = gameSessionStatus(session, game.title);
  const online = friends.filter(friend => friend.online);
  return <div className="social-party game-panel">
    <div className="game-session" role="status">
      <Gamepad2 /><span><strong>{game.title}</strong><small>{status.text}</small></span>
      <button className="social-icon" aria-label="Check again" title="Check your Xbox session again" disabled={checking} onClick={() => void check()}>{checking ? <LoaderCircle className="spin" /> : <RefreshCw />}</button>
    </div>
    {invites.length ? <>
      <h3>Game invites</h3>
      {invites.slice(0, 2).map(entry => <div className="social-row game-invite-row" key={entry.id}>
        <span className="social-name"><strong>{entry.gamertag}</strong><small>{entry.titleName ?? 'A game'}{entry.titleId && entry.titleId === session?.game?.titleId ? ' · this game' : ''}{invites.length > 2 && entry === invites[1] ? ` · ${invites.length - 2} more` : ''}</small></span>
        <AcceptGameInvite invite={entry} fail={fail} />
        <DismissInvite invite={entry} fail={fail} />
      </div>)}
      <p className="social-note">Accept hands the invite to the game, the way the Xbox app does. It needs the current Nexus runtime; if the game ignores it, join from its own friends or multiplayer menu.</p>
    </> : null}
    <h3>Invite friends</h3>
    {online.length ? <Paged className="social-list" label="online friends" style={{ flexGrow: 1 }} items={online} keyOf={friend => friend.xuid} render={friend => {
      const state = sent[friend.xuid];
      return <div className="social-row">
        <span className="social-person game-friend"><span className="social-avatar-wrap"><Avatar src={friend.avatarUrl} name={friend.gamertag} /><i className="online" /></span>
          <span className="social-name"><strong>{friend.gamertag}</strong><small>{friend.presence || 'Online'}</small></span></span>
        <button className="party-join game-invite" disabled={!status.ready || state === 'busy' || state === 'sent'} aria-label={`Invite ${friend.gamertag} to ${game.title}`} onClick={() => invite(friend.xuid)}>
          {state === 'busy' ? <LoaderCircle className="spin" /> : state === 'sent' ? <Check /> : <Send />}{state === 'sent' ? 'Invited' : state === 'failed' ? 'Retry' : 'Invite'}
        </button>
      </div>;
    }} /> : <p className="social-note">None of your friends are online right now.</p>}
  </div>;
}

/** Delivers a game invite to its game through the Nexus runtime. */
function AcceptGameInvite({ invite, fail }: { invite: XboxInvite; fail: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  return <button type="button" className="party-join" disabled={busy} aria-label={`Accept ${invite.gamertag}'s game invite`}
    onClick={() => { setBusy(true); fail(''); void window.launcher.acceptXboxGameInvite(invite.id).catch(value => fail(reason(value))).finally(() => setBusy(false)); }}>
    {busy ? <LoaderCircle className="spin" /> : <Check />}Accept</button>;
}

/** Hides an invite in Nexus K; Xbox itself has no way to decline one. */
function DismissInvite({ invite, fail }: { invite: XboxInvite; fail: (message: string) => void }) {
  return <button type="button" className="social-icon invite-dismiss" aria-label={`Dismiss ${invite.gamertag}'s invite`} title="Dismiss this invite"
    onClick={() => void window.launcher.dismissXboxInvite(invite.id).catch(value => fail(reason(value)))}><X /></button>;
}

/** Join a friend's party from an invite, or message them for one: Xbox parties are invite-only. */
function JoinAction({ friend, party, invites, account, asked, ask, fail }: JoinContext & { friend: XboxFriend }) {
  const invite = inviteFrom(invites, friend);
  if (invite) return <JoinButton invite={invite} inParty={Boolean(party.id)} fail={fail} />;
  if (!friend.inParty || party.id) return null;
  const done = asked.includes(friend.xuid);
  return <button className="party-ask" disabled={!account || done} title="Xbox only lets you into a friend's party with an invite. This messages them to send one; it then shows up as Join."
    onClick={() => void window.launcher.sendXboxMessage(account!, friend.xuid, 'Hey, can you invite me to your party?').then(() => ask(friend.xuid), value => fail(reason(value)))}>
    {done ? 'Asked' : 'Ask to join'}
  </button>;
}

/** Friends not in the party (online first, offline too) matching the search, then other players Xbox found. */
export function inviteRows(friends: XboxFriend[], members: Set<string>, found: XboxPerson[], term: string) {
  const lower = term.trim().toLowerCase();
  const friendIds = new Set(friends.map(friend => friend.xuid));
  const mine = friends.filter(friend => !members.has(friend.xuid) && (!lower || friend.gamertag.toLowerCase().includes(lower))).sort(byPresence);
  const others = found.filter(person => !friendIds.has(person.xuid) && !members.has(person.xuid));
  return { mine, rows: [...mine.map(person => ({ person: person as XboxPerson, friend: true })), ...others.map(person => ({ person, friend: false }))] };
}

/** Invite any friend, every friend at once, or a player found by gamertag. */
export function InvitePicker({ friends, members, ready, back }: { friends: XboxFriend[]; members: Set<string>; ready: boolean; back: () => void }) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<XboxPerson[]>([]);
  const [searching, setSearching] = useState(false);
  const [status, setStatus] = useState<Record<string, InviteState>>({});
  const [progress, setProgress] = useState<{ done: number; total: number }>();
  const [error, setError] = useState('');
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const term = query.trim();
  useEffect(() => {
    setFound([]); setSearching(false);
    if (term.length < 2) return;
    let current = true;
    const timer = setTimeout(() => {
      setSearching(true);
      void window.launcher.searchXboxPeople(term).then(page => { if (current) setFound(page.items); }, value => { if (current) setError(reason(value)); })
        .finally(() => { if (current) setSearching(false); });
    }, 450);
    return () => { current = false; clearTimeout(timer); };
  }, [term]);
  const lower = term.toLowerCase();
  const { mine, rows } = inviteRows(friends, members, found, term);
  const pending = mine.filter(friend => status[friend.xuid] !== 'sent' && status[friend.xuid] !== 'busy');

  async function invite(xuid: string): Promise<boolean> {
    setStatus(current => ({ ...current, [xuid]: 'busy' }));
    try { await window.launcher.inviteXboxPartyFriend(xuid); setStatus(current => ({ ...current, [xuid]: 'sent' })); return true; }
    catch (value) { setStatus(current => ({ ...current, [xuid]: 'failed' })); setError(reason(value)); return false; }
  }
  async function inviteAll() {
    const targets = pending;
    setError(''); setProgress({ done: 0, total: targets.length });
    let failed = 0;
    for (const [index, friend] of targets.entries()) {
      if (!alive.current) return;
      if (!await invite(friend.xuid)) failed++;
      setProgress({ done: index + 1, total: targets.length });
    }
    setProgress(undefined);
    if (failed) setError(`${failed} invite${failed === 1 ? '' : 's'} didn't go through. Retry ${failed === 1 ? 'it' : 'them'} from the list.`);
  }

  return <div className="social-invite">
    <header>
      <button className="social-icon" onClick={back} aria-label="Back to party"><ArrowLeft /></button><strong>Invite to party</strong>
      {pending.length || progress ? <button className="party-primary" disabled={!ready || Boolean(progress)} onClick={() => void inviteAll()}
        title={lower ? 'Invites every friend that matches your search' : 'Invites every friend who is not in the party yet'}>
        {progress ? <><LoaderCircle className="spin" />{progress.done}/{progress.total}</> : <><UserPlus />{lower ? `Invite ${pending.length} shown` : `Invite all ${pending.length}`}</>}
      </button> : null}
    </header>
    <label className="social-search"><Search /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search friends or any gamertag" aria-label="Search friends or any gamertag"
      onKeyDown={event => { if (event.key === 'Escape' && query) { event.stopPropagation(); setQuery(''); } }} /></label>
    {rows.length ? <Paged key={term} className="social-list" label="players to invite" items={rows} keyOf={row => row.person.xuid} render={({ person, friend }) => <div className="social-row">
      <span className="social-person static"><span className="social-avatar-wrap"><Avatar src={person.avatarUrl} name={person.gamertag} /><i className={person.online ? 'online' : ''} /></span>
        <span className="social-name"><strong>{person.gamertag}</strong><small>{friend ? `${person.inParty ? 'In a party · ' : ''}${person.presence || (person.online ? 'Online' : 'Offline')}` : 'Not on your friends list'}</small></span></span>
      <InviteButton xuid={person.xuid} ready={ready} state={status[person.xuid]} invite={xuid => void invite(xuid)} />
    </div>} /> : null}
    {searching ? <p className="social-note"><LoaderCircle className="spin" /> Searching Xbox for “{term}”…</p>
      : !rows.length ? <p className="social-note">{term.length >= 2 ? 'No players match that gamertag.' : term ? 'Type at least two characters to search all of Xbox.' : 'No friends to invite yet. Search for a gamertag.'}</p> : null}
    {!ready ? <p className="social-note">Invites unlock once the party finishes connecting.</p> : null}
    {error ? <p className="social-error">{error}</p> : null}
  </div>;
}

/** Party options under the ⋯ button: invite for everyone; kick and who can join for the leader. */
export function PartyMenu({ connected, leader, open, others, busy, invite, kick, toggle }: { connected: boolean; leader: boolean; open: boolean; others: number; busy: boolean; invite: () => void; kick: () => void; toggle: () => void }) {
  return <div className="party-menu" role="menu">
    <button role="menuitem" onClick={invite}><UserPlus /><span>Invite people<small>{connected ? 'Friends or any gamertag' : 'Unlocks once the party connects'}</small></span></button>
    {leader && connected ? <>
      <button role="menuitem" disabled={!others} onClick={kick}><UserX /><span>Kick someone<small>{others ? 'Remove a member from the party' : 'Nobody else is here yet'}</small></span></button>
      <button role="menuitemcheckbox" aria-checked={open} disabled={busy} onClick={toggle}>
        {open ? <UserCheck /> : <Lock />}<span>{open ? 'Friends can join' : 'Invite only'}<small>{open ? 'Select to make it invite only' : 'Select to let friends of members join'}</small></span></button>
    </> : null}
  </div>;
}

type FriendRequest = 'busy' | 'sent' | 'accepted' | 'friend' | 'failed';
/** Search all of Xbox by gamertag and send friend requests (or accept one they already sent you). */
export function AddFriendPicker({ account, friends, back }: { account?: string; friends: XboxFriend[]; back: () => void }) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<XboxPerson[]>([]);
  const [searching, setSearching] = useState(false);
  const [status, setStatus] = useState<Record<string, FriendRequest>>({});
  const [error, setError] = useState('');
  const term = query.trim();
  useEffect(() => {
    setFound([]); setSearching(false);
    if (term.length < 2) return;
    let current = true;
    const timer = setTimeout(() => {
      setSearching(true); setError('');
      void window.launcher.searchXboxPeople(term).then(page => { if (current) setFound(page.items); }, value => { if (current) setError(reason(value)); })
        .finally(() => { if (current) setSearching(false); });
    }, 450);
    return () => { current = false; clearTimeout(timer); };
  }, [term]);
  const mark = (xuid: string, state: FriendRequest) => setStatus(current => ({ ...current, [xuid]: state }));
  async function add(person: XboxPerson) {
    if (!account) return;
    mark(person.xuid, 'busy'); setError('');
    try {
      // Read the relationship first: a request they already sent you is accepted instead.
      const relation = await window.launcher.getXboxRelationship(person.xuid);
      if (relation.isFriend) return mark(person.xuid, 'friend');
      if (relation.blocked) throw Error(`You have blocked ${person.gamertag}. Unblock them on Xbox before adding them.`);
      if (relation.requestState === 'outgoing') return mark(person.xuid, 'sent');
      if (relation.requestState === 'incoming') { await window.launcher.changeXboxRelationship(account, person.xuid, 'accept-request'); return mark(person.xuid, 'accepted'); }
      await window.launcher.changeXboxRelationship(account, person.xuid, 'send-request');
      mark(person.xuid, 'sent');
    } catch (value) { mark(person.xuid, 'failed'); setError(reason(value)); }
  }
  const friendIds = new Set(friends.map(friend => friend.xuid));
  return <div className="social-invite">
    <header><button className="social-icon" onClick={back} aria-label="Back to friends"><ArrowLeft /></button><strong>Add a friend</strong></header>
    <label className="social-search"><Search /><input autoFocus value={query} onChange={event => setQuery(event.target.value)} placeholder="Search any gamertag" aria-label="Search any gamertag"
      onKeyDown={event => { if (event.key === 'Escape' && query) { event.stopPropagation(); setQuery(''); } }} /></label>
    {found.length ? <Paged key={term} className="social-list" label="players" items={found} keyOf={person => person.xuid} render={person => {
      const state = friendIds.has(person.xuid) ? 'friend' : status[person.xuid];
      return <div className="social-row">
        <span className="social-person static"><Avatar src={person.avatarUrl} name={person.gamertag} />
          <span className="social-name"><strong>{person.gamertag}</strong><small>{state === 'friend' ? 'Already your friend' : person.presence || (person.online ? 'Online' : 'Offline')}</small></span></span>
        <button className={`party-ask ${state === 'sent' || state === 'accepted' || state === 'friend' ? '' : 'party-join'}`} disabled={!account || state === 'busy' || state === 'sent' || state === 'accepted' || state === 'friend'} onClick={() => void add(person)}>
          {state === 'busy' ? <LoaderCircle className="spin" /> : state === 'sent' || state === 'accepted' || state === 'friend' ? <UserCheck /> : <UserPlus />}
          {state === 'sent' ? 'Request sent' : state === 'accepted' ? 'Friends now' : state === 'friend' ? 'Friend' : state === 'failed' ? 'Try again' : 'Add friend'}</button>
      </div>;
    }} /> : null}
    {searching ? <p className="social-note"><LoaderCircle className="spin" /> Searching Xbox for “{term}”…</p>
      : !found.length ? <p className="social-note">{term.length >= 2 ? 'No players match that gamertag.' : 'Type a gamertag (at least two characters) to search all of Xbox.'}</p> : null}
    {error ? <p className="social-error">{error}</p> : null}
  </div>;
}

export function KickPicker({ members, name, avatar, back }: { members: { xuid: string; role: string | null }[]; name: (xuid: string) => string; avatar: (xuid: string) => string | null | undefined; back: () => void }) {
  const [confirm, setConfirm] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState('');
  async function kick(xuid: string) {
    if (confirm !== xuid) { setConfirm(xuid); return; }
    setBusy(xuid); setError('');
    try { await window.launcher.kickXboxPartyMember(xuid); setConfirm(undefined); }
    catch (value) { setError(reason(value)); }
    finally { setBusy(undefined); }
  }
  return <div className="social-invite">
    <header><button className="social-icon" onClick={back} aria-label="Back to party"><ArrowLeft /></button><strong>Kick from party</strong></header>
    {members.length ? <Paged className="social-list" label="party members to kick" items={members} keyOf={member => member.xuid} render={member => <div className="social-row">
      <span className="social-person static"><Avatar src={avatar(member.xuid)} name={name(member.xuid)} /><span className="social-name"><strong>{name(member.xuid)}</strong>{member.role === 'owner' ? <small>Party leader</small> : null}</span></span>
      <button className={`party-ask ${confirm === member.xuid ? 'danger' : ''}`} disabled={Boolean(busy)} onClick={() => void kick(member.xuid)} onBlur={() => setConfirm(current => current === member.xuid ? undefined : current)}>
        {busy === member.xuid ? <LoaderCircle className="spin" /> : <UserX />}{confirm === member.xuid ? 'Confirm' : 'Kick'}</button>
    </div>} /> : <p className="social-note">Nobody else is in the party.</p>}
    {error ? <p className="social-error">{error}</p> : null}
  </div>;
}

const chunk = <T,>(items: T[], size: number) => Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, index * size + size));

const VOLUME_KEY = 'nexus.soundboardVolume';
/** Soundboard volume in percent, remembered between sessions (80% until changed). */
export function soundboardVolume(): number {
  try { const value = Number(localStorage.getItem(VOLUME_KEY) ?? 80); return Number.isFinite(value) ? Math.min(100, Math.max(0, Math.round(value))) : 80; } catch { return 80; }
}

export function SoundboardPanel({ ready, back }: { ready: boolean; back: () => void }) {
  const [custom, setCustom] = useState<{ id: string; name: string }[]>([]);
  const [playing, setPlaying] = useState<string>();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const [volume, setVolume] = useState(soundboardVolume);
  useEffect(() => { void window.launcher.listSoundboard().then(setCustom, value => setError(reason(value))); }, []);
  async function play(sound: string) {
    setError(''); setPlaying(sound);
    try { await window.launcher.controlXboxVoice({ type: 'sound', sound, volume: volume / 100 }); }
    catch (value) { setError(reason(value)); }
    finally { setPlaying(current => current === sound ? undefined : current); }
  }
  async function add() {
    setError('');
    try { if (await window.launcher.addSoundboardSound()) setCustom(await window.launcher.listSoundboard()); }
    catch (value) { setError(reason(value)); }
  }
  async function remove(id: string) {
    try { await window.launcher.removeSoundboardSound(id); setCustom(current => current.filter(sound => sound.id !== id)); }
    catch (value) { setError(reason(value)); }
  }
  const sounds = [...BUILTIN_SOUNDS.map(sound => ({ key: `builtin:${sound.id}`, name: sound.name, id: undefined as string | undefined })), ...custom.map(sound => ({ key: `custom:${sound.id}`, name: sound.name, id: sound.id }))];
  return <div className="social-invite">
    <header><button className="social-icon" onClick={back} aria-label="Back to party"><ArrowLeft /></button><strong>Soundboard</strong>
      <span className="soundboard-tools">
        {custom.length ? <button className="party-ask" aria-pressed={editing} onClick={() => setEditing(current => !current)}>{editing ? 'Done' : 'Edit'}</button> : null}
        <button className="party-primary" onClick={() => void add()} title="Add an MP3, OGG, WAV or other sound up to 5 MB"><Plus />Add sound</button>
      </span></header>
    <Paged className="social-list" label="sounds" items={chunk(sounds, 3)} keyOf={row => row[0].key} render={row => <div className="soundboard-row">
      {row.map(sound => editing && sound.id
        ? <button key={sound.key} className="soundboard-pad removing" onClick={() => void remove(sound.id!)} aria-label={`Remove ${sound.name}`}><Trash2 /><span>{sound.name}</span></button>
        : <button key={sound.key} className={`soundboard-pad ${sound.id ? 'custom' : ''}`} disabled={!ready || editing} aria-busy={playing === sound.key} onClick={() => void play(sound.key)}>
          {playing === sound.key ? <LoaderCircle className="spin" /> : <AudioLines />}<span>{sound.name}</span></button>)}
    </div>} />
    <label className="soundboard-volume">{volume === 0 ? <VolumeX /> : volume < 50 ? <Volume1 /> : <Volume2 />}<span>Volume</span>
      <input type="range" min={0} max={100} step={5} value={volume} aria-label="Soundboard volume"
        onChange={event => { const next = Number(event.target.value); setVolume(next); try { localStorage.setItem(VOLUME_KEY, String(next)); } catch {} }} />
      <output>{volume}%</output></label>
    <p className="social-note">{ready ? 'Everyone in the party hears the sound at this volume, and so do you. Sounds stop after 15 seconds.' : 'The soundboard unlocks once party audio connects.'}</p>
    {error ? <p className="social-error">{error}</p> : null}
  </div>;
}

/** A received photo at a fixed size, so loading it never moves the message list. */
export function photoBox(photo: Pick<XboxPhoto, 'width' | 'height'>, width = 200, height = 150) {
  if (!photo.width || !photo.height) return { width, height: Math.round(width * 0.75) };
  const scale = Math.min(width / photo.width, height / photo.height, 1);
  return { width: Math.max(48, Math.round(photo.width * scale)), height: Math.max(48, Math.round(photo.height * scale)) };
}
function Photo({ photo, open }: { photo: XboxPhoto; open: (src: string) => void }) {
  const [src, setSrc] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true; setSrc(undefined); setFailed(!photo.url);
    if (photo.url) void window.launcher.getXboxPhoto(photo.url).then(value => { if (current) setSrc(value); }, () => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [photo.url]);
  const size = photoBox(photo);
  if (failed) return <span className="social-photo unavailable" style={size}>Photo unavailable</span>;
  return <button type="button" className="social-photo" style={size} disabled={!src} onClick={() => src && open(src)} aria-label="Open photo">
    {src ? <img src={src} alt="" /> : <LoaderCircle className="spin" />}</button>;
}

/** "3:04 PM" today, "Yesterday 3:04 PM", "Tue 3:04 PM" this week, then "Mar 3, 3:04 PM" (with the year once it differs). */
export function messageTime(timestamp: string, now = new Date()): string {
  const when = new Date(timestamp);
  if (Number.isNaN(when.getTime())) return '';
  const time = when.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const day = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((day(now) - day(when)) / 86_400_000);
  if (days <= 0) return time;
  if (days === 1) return `Yesterday ${time}`;
  if (days < 7) return `${when.toLocaleDateString([], { weekday: 'short' })} ${time}`;
  return `${when.toLocaleDateString([], { month: 'short', day: 'numeric', ...(when.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) })}, ${time}`;
}

/** Messages deleted in Nexus K. Xbox has no delete for them, so they are hidden on this computer only. */
const deletedKey = (account: string) => `xodus-nexus.deleted-messages.${account}`;
export function deletedMessages(account: string): Set<string> {
  try { const value = JSON.parse(localStorage.getItem(deletedKey(account)) ?? '[]'); return new Set(Array.isArray(value) ? value.filter(id => typeof id === 'string') : []); }
  catch { return new Set(); }
}
export function deleteMessages(account: string, ids: Iterable<string>): Set<string> {
  const all = deletedMessages(account);
  for (const id of ids) { all.delete(id); all.add(id); }
  const kept = [...all].slice(-5000);
  try { localStorage.setItem(deletedKey(account), JSON.stringify(kept)); } catch { /* Still hidden for this session. */ }
  return new Set(kept);
}

function Conversation({ account, peer, back }: { account: string; peer: { xuid: string; name: string; avatar?: string | null }; back: () => void }) {
  const [messages, setMessages] = useState<XboxMessage[]>();
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [photo, setPhoto] = useState<{ token: string; preview: string }>();
  const [photos, setPhotos] = useState(false);
  const [viewing, setViewing] = useState<string>();
  const [deleted, setDeleted] = useState(() => deletedMessages(account));
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setSelected(current => { const next = new Set(current); if (!next.delete(id)) next.add(id); return next; });
  const stopSelecting = () => { setSelecting(false); setSelected(new Set()); };
  function removeSelected() { setDeleted(deleteMessages(account, selected)); setEnd(undefined); stopSelecting(); }
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { void window.launcher.canSendXboxPhotos().then(setPhotos, () => setPhotos(false)); }, []);
  async function pickPhoto() {
    setError('');
    try { const picked = await window.launcher.pickXboxPhoto(); if (picked) setPhoto(picked); }
    catch (value) { setError(reason(value)); }
    finally { input.current?.focus(); }
  }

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
    if ((!text && !photo) || sending) return;
    setSending(true); setError('');
    try {
      if (photo) { await window.launcher.sendXboxPhoto(account, peer.xuid, photo.token, text); setPhoto(undefined); }
      else await window.launcher.sendXboxMessage(account, peer.xuid, text);
      setDraft(''); setEnd(undefined); await refresh();
    }
    catch (value) { setError(reason(value)); }
    finally { setSending(false); input.current?.focus(); }
  }

  const ordered = [...(messages ?? [])].filter(message => !deleted.has(message.id)).sort((a, b) => Date.parse(a.timestamp ?? '') - Date.parse(b.timestamp ?? ''));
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
  }, [last, messages, deleted]);
  const older = first > 0, newer = last < ordered.length;
  return <div className="social-chat">
    <header><button className="social-icon" onClick={selecting ? stopSelecting : back} aria-label={selecting ? 'Cancel selection' : 'Back'}>{selecting ? <X /> : <ArrowLeft />}</button>
      {selecting ? <strong>{selected.size ? `${selected.size} selected` : 'Select messages'}</strong> : <><Avatar src={peer.avatar} name={peer.name} size={30} /><strong>{peer.name}</strong></>}
      {selecting ? <button type="button" className="social-icon chat-delete" disabled={!selected.size} onClick={removeSelected} aria-label={`Delete ${selected.size} selected ${selected.size === 1 ? 'message' : 'messages'}`}
        title="Delete from Nexus K on this computer. Xbox keeps its copy, and the other person still sees them."><Trash2 /></button>
        : <button type="button" className="social-icon" disabled={!ordered.length} onClick={() => setSelecting(true)} aria-label="Select messages" title="Select messages to delete"><ListChecks /></button>}
      {!selecting && (older || newer) ? <span className="overlay-pills social-chat-pages">
        <button type="button" disabled={!older} onClick={() => setEnd(first)}>Older</button>
        <button type="button" disabled={!newer} onClick={() => setEnd(current => { const next = (current ?? ordered.length) + Math.max(1, last - first); return next >= ordered.length ? undefined : next; })}>Newer</button>
      </span> : null}</header>
    <div className="social-messages" ref={list}>
      {!messages ? <LoaderCircle className="spin" /> : null}
      {shown.map(message => <p key={message.id} data-message className={`${message.mine ? 'mine' : ''}${selecting ? ' selectable' : ''}${selected.has(message.id) ? ' selected' : ''}`}
        {...(selecting ? { role: 'checkbox', 'aria-checked': selected.has(message.id), tabIndex: 0, onClick: () => toggle(message.id), onKeyDown: (event: ReactKeyboardEvent) => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); toggle(message.id); } } } : {})}>
        <span>{message.hidden ? <em>Message hidden by Xbox</em> : <>{message.images?.map((image, index) => <Photo key={index} photo={image} open={setViewing} />)}{message.text}</>}</span>
        {message.timestamp ? <small title={new Date(message.timestamp).toLocaleString()}>{messageTime(message.timestamp)}</small> : null}
      </p>)}
      {messages && !messages.length ? <p className="social-note">Say hi to {peer.name}.</p> : null}
    </div>
    {error ? <p className="social-error">{error}</p> : null}
    {photo ? <div className="social-chat-attachment"><img src={photo.preview} alt="" /><span>Photo ready to send{draft.trim() ? ' with your message' : ''}</span>
      <button type="button" className="social-icon" onClick={() => setPhoto(undefined)} aria-label="Remove photo"><X /></button></div> : null}
    {viewing ? <button type="button" className="social-photo-view" onClick={() => setViewing(undefined)} aria-label="Close photo"><img src={viewing} alt="" /></button> : null}
    <form onSubmit={event => void send(event)}>
      <button type="button" className="social-icon" disabled={sending || !photos} onClick={() => void pickPhoto()} aria-label="Add a photo"
        title={photos ? 'Send a photo' : 'Sending photos needs Nexus K backend 0.2.16 or newer. Update it in Settings → Xodus backend.'}><ImagePlus /></button>
      <input ref={input} value={draft} maxLength={256} onChange={event => setDraft(event.target.value)} placeholder={photo ? 'Add a caption (optional)' : `Message ${peer.name}`} aria-label={`Message ${peer.name}`}
        onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation(); }} />
      <button className="social-send" disabled={sending || (!draft.trim() && !photo)} aria-label="Send">{sending ? <LoaderCircle className="spin" /> : <Send />}</button>
    </form>
  </div>;
}

export function PartyPanel({ party, voice, invites, friends, join }: { party: XboxPartyState; voice: XboxVoiceState; invites: XboxInvite[]; friends: XboxFriend[]; join: JoinContext }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [existing, setExisting] = useState<string[]>([]);
  const [view, setView] = useState<'party' | 'invite' | 'kick' | 'sounds'>('party');
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (party.phase === 'idle') void window.launcher.getXboxActiveParties().then(setExisting, () => setExisting([])); }, [party.phase]);
  async function act(run: () => Promise<unknown>) {
    setBusy(true); setError('');
    try { await run(); } catch (value) { setError(reason(value)); } finally { setBusy(false); }
  }
  const connected = party.phase === 'connected';
  const partyActive = connected || party.phase === 'connecting';
  useEffect(() => { if (!partyActive) { setView('party'); setMenu(false); } }, [partyActive]);
  useEffect(() => {
    if (!menu) return;
    const close = (event: Event) => { if (event instanceof KeyboardEvent ? event.key === 'Escape' : !menuRef.current?.contains(event.target as Node)) { event.stopPropagation(); setMenu(false); } };
    document.addEventListener('pointerdown', close, true); document.addEventListener('keydown', close, true);
    return () => { document.removeEventListener('pointerdown', close, true); document.removeEventListener('keydown', close, true); };
  }, [menu]);
  const memberIds = new Set(party.members.map(member => member.xuid));
  const partying = friends.filter(friend => friend.inParty && !inviteFrom(invites, friend)).sort(byPresence);
  const profiles = usePartyProfiles(party.members.map(member => member.xuid), friends);
  const name = (xuid: string) => friends.find(friend => friend.xuid === xuid)?.gamertag ?? profiles[xuid]?.gamertag ?? (xuid === party.selfXuid ? 'You' : 'Player');
  const avatar = (xuid: string) => friends.find(friend => friend.xuid === xuid)?.avatarUrl ?? profiles[xuid]?.avatarUrl;
  const level = (xuid: string) => voice.levels?.[xuid === party.selfXuid ? 'self' : xuid] ?? 0;
  const bands = (xuid: string) => voice.bands?.[xuid === party.selfXuid ? 'self' : xuid];
  const fail = (message: string) => { setError(message); join.fail(''); };
  const leader = Boolean(party.selfXuid && (party.owner === party.selfXuid || party.members.some(member => member.xuid === party.selfXuid && member.role === 'owner')));
  // Xodus creates parties invite-only, so an unreported value is treated as that.
  const open = party.joinability === 'followedByMembers';
  const others = party.members.filter(member => member.xuid !== party.selfXuid);
  const back = () => setView('party');
  if (view === 'invite' && partyActive) return <InvitePicker friends={friends} members={memberIds} ready={connected} back={back} />;
  if (view === 'kick' && connected && leader) return <KickPicker members={others} name={name} avatar={avatar} back={back} />;
  if (view === 'sounds' && partyActive) return <SoundboardPanel ready={voice.connected} back={back} />;
  const pick = (next: () => void) => () => { setMenu(false); next(); };
  return <div className="social-party">
    {party.phase === 'idle' || party.phase === 'error' && !party.id ? existing.length
      ? <div className="social-party-card"><p>A voice party is already active on your account.</p>
        <div className="social-party-buttons">
          <button className="party-primary" disabled={busy} onClick={() => void act(() => window.launcher.controlXboxVoice({ type: 'start', partyId: existing[0] }))}>{busy ? <LoaderCircle className="spin" /> : <Headphones />}Connect here</button>
          <button disabled={busy} onClick={() => void act(async () => { await window.launcher.leaveExistingXboxParty(existing[0]); setExisting(await window.launcher.getXboxActiveParties()); })}><PhoneOff />Leave it</button>
        </div></div>
      : <div className="social-party-card"><p>Start a voice party, or join a friend's below.</p>
        <button className="party-primary" disabled={busy} onClick={() => void act(() => window.launcher.controlXboxVoice({ type: 'start' }))}>{busy ? <LoaderCircle className="spin" /> : <Headphones />}Start a party</button></div>
      : <div className="social-party-card">
        <p><strong>{connected ? 'In a party' : party.phase === 'connecting' ? 'Connecting…' : party.phase === 'leaving' ? 'Leaving…' : 'Party'}</strong>{connected ? ` · ${party.members.length} ${party.members.length === 1 ? 'person' : 'people'} · ${open ? 'Friends can join' : 'Invite only'}` : ''}</p>
        <div className="social-party-controls">
          <div className="social-party-buttons">
            <button disabled={busy || !voice.connected} onClick={() => void act(() => window.launcher.controlXboxVoice({ type: 'setMuted', muted: !voice.muted }))}>{voice.muted ? <MicOff /> : <Mic />}{voice.muted ? 'Unmute' : 'Mute'}</button>
            <button disabled={party.phase === 'leaving'} onClick={() => void act(() => window.launcher.controlXboxVoice({ type: 'leave' }))}><PhoneOff />Leave</button>
          </div>
          {partyActive ? <div className="social-party-buttons end compact" ref={menuRef}>
            <button className="social-icon party-tool" disabled={!voice.connected} onClick={() => setView('sounds')} aria-label="Soundboard" title={voice.connected ? 'Soundboard' : 'The soundboard unlocks once party audio connects'}><AudioLines /></button>
            <button className="social-icon party-tool" aria-label="Party options" title="Invite, kick and who can join" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(current => !current)}><Ellipsis /></button>
            {menu ? <PartyMenu connected={connected} leader={leader} open={open} others={others.length} busy={busy}
              invite={pick(() => setView('invite'))} kick={pick(() => setView('kick'))}
              toggle={pick(() => void act(() => window.launcher.setXboxPartyJoinability(open ? 'inviteOnly' : 'followedByMembers')))} /> : null}
          </div> : null}
        </div>
        {voice.audioBlocked ? <button onClick={() => void act(() => window.launcher.controlXboxVoice({ type: 'resume' }))}>Enable party audio</button> : null}
      </div>}
    {party.members.length ? <><h3>In this party</h3><Paged className="social-list" label="party members" style={{ flexGrow: party.members.length }} items={party.members} keyOf={member => member.xuid} render={member => {
      const self = member.xuid === party.selfXuid, muted = voice.mutedMembers.includes(member.xuid);
      return <div className="social-row">
        <span className="social-person static"><VoiceAvatar src={avatar(member.xuid)} name={name(member.xuid)} level={level(member.xuid)} bands={bands(member.xuid)} /><span className="social-name"><strong>{name(member.xuid)}</strong>{self || member.role === 'owner' ? <small>{[self ? 'You' : '', member.role === 'owner' ? 'Party leader' : ''].filter(Boolean).join(' · ')}</small> : null}</span></span>
        {self ? <span className="social-icon passive">{voice.muted ? <MicOff /> : <Mic />}</span>
          : <button className="social-icon" disabled={busy} aria-pressed={muted} aria-label={muted ? `Unmute ${name(member.xuid)}` : `Mute ${name(member.xuid)}`}
            onClick={() => void act(() => window.launcher.controlXboxVoice({ type: 'mute', xuid: member.xuid, muted: !muted }))}>{muted ? <MicOff /> : <Mic />}</button>}
      </div>;
    }} /></> : null}
    {invites.length ? <><h3>Party invites</h3><Paged className="social-list" label="party invites" style={{ flexGrow: invites.length }} items={invites} keyOf={invite => invite.id} render={invite => {
      const friend = friends.find(person => person.xuid === invite.sender || person.gamertag === invite.gamertag);
      return <div className="social-row">
        <span className="social-person static"><Avatar src={friend?.avatarUrl} name={invite.gamertag} /><span className="social-name"><strong>{invite.gamertag}</strong><small>Invited you · {invite.titleName ?? 'Voice party'}</small></span></span>
        <JoinButton invite={invite} inParty={Boolean(party.id)} fail={fail} />
        <DismissInvite invite={invite} fail={fail} />
      </div>;
    }} /></> : null}
    {!party.id ? <><h3>Friends in a party</h3>{partying.length ? <Paged className="social-list" label="friends in a party" style={{ flexGrow: partying.length }} items={partying} keyOf={friend => friend.xuid} render={friend => <div className="social-row">
      <span className="social-person static"><Avatar src={friend.avatarUrl} name={friend.gamertag} /><span className="social-name"><strong>{friend.gamertag}</strong><small>{friend.presence || 'In a party'}</small></span></span>
      <JoinAction friend={friend} {...join} fail={fail} />
    </div>} /> : <p className="social-note">{invites.length ? 'No other friends are in a party right now.' : 'None of your friends are in a party right now.'}</p>}</> : null}
    {error || party.error || voice.error ? <p className="social-error">{error || party.error || voice.error}</p> : null}
  </div>;
}
