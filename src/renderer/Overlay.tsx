import { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, Clock3, Headphones, Gamepad2, LayoutGrid, Play, Power, Trophy } from 'lucide-react';
import type { AppSnapshot, GameAchievements, OverlayNoticeData } from '../shared/types';
import { Avatar, OverlaySocial } from './OverlaySocial';

export function elapsed(since: string, now: number): string {
  const seconds = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
  const h = Math.floor(seconds / 3600), m = Math.floor(seconds / 60) % 60, s = seconds % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m ${String(s).padStart(2, '0')}s`;
}

const activeStatuses = ['preparing', 'running', 'stopping'];
/** How often the open overlay refreshes achievements, friends and messages. */
export const OVERLAY_REFRESH_MS = 30_000;

/** The click-through pop-up shown over a game for achievement unlocks and invites. */
export function NexusNoticeView() {
  const [notices, setNotices] = useState<OverlayNoticeData[]>([]);
  useEffect(() => window.launcher.onOverlayNotice(notice => {
    setNotices(list => [...list.filter(entry => entry.id !== notice.id), notice].slice(-2));
    setTimeout(() => setNotices(list => list.filter(entry => entry.id !== notice.id)), 6_500);
  }), []);
  return <div className="nexus-notices">{notices.map(notice => <div key={notice.id} className={`nexus-notice ${notice.kind}`}>
    <span className="nexus-notice-icon">{notice.iconUrl ? <img src={notice.iconUrl} alt="" /> : notice.kind === 'achievement' ? <Trophy /> : notice.kind === 'party-invite' ? <Headphones /> : <Gamepad2 />}</span>
    <span className="nexus-notice-copy"><b>{notice.title}</b><small>{notice.body}</small></span>
  </div>)}</div>;
}

/** The in-game Nexus overlay, shown in its own always-on-top window over a running game. */
export function NexusOverlayView() {
  const [data, setData] = useState<AppSnapshot>();
  const [now, setNow] = useState(Date.now());
  const [shortcut, setShortcut] = useState('');
  const [confirmStop, setConfirmStop] = useState(false);
  const [error, setError] = useState('');
  const [achievements, setAchievements] = useState<GameAchievements>();
  const [shown, setShown] = useState(0);
  const actions = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void window.launcher.getSnapshot().then(setData);
    const off = window.launcher.onSnapshot(setData);
    void window.launcher.overlayShortcut().then(setShortcut);
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => { off(); clearInterval(timer); };
  }, []);

  const operation = data?.gameOperation && activeStatuses.includes(data.gameOperation.status) ? data.gameOperation : undefined;
  const game = operation ? data?.games.find(entry => entry.id === operation.gameId) : undefined;

  useEffect(() => window.launcher.onOverlayShown(() => {
    setConfirmStop(false); setError(''); setShown(value => value + 1);
    void window.launcher.overlayShortcut().then(setShortcut);
    void window.launcher.getSnapshot().then(setData);
    requestAnimationFrame(() => actions.current?.querySelector('button')?.focus());
  }), []);

  useEffect(() => {
    setAchievements(undefined);
    if (!game) return;
    let current = true;
    const load = (refresh: boolean) => void window.launcher.getGameAchievements(game.id, refresh)
      .then(value => { if (current && value.status !== 'error') setAchievements(value); }, () => undefined);
    load(false);
    // Keep the count and "Latest" current while the overlay is open.
    const timer = setInterval(() => { if (!document.hidden) load(true); }, OVERLAY_REFRESH_MS);
    return () => { current = false; clearInterval(timer); };
  }, [game?.id, shown]);

  // Controller support while the overlay has focus: D-pad moves, A selects, B or Guide resumes.
  useEffect(() => {
    let frame = 0; let previous: boolean[] = [];
    const poll = () => {
      const pad = [...(navigator.getGamepads?.() ?? [])].find(entry => entry?.connected);
      if (pad) {
        const pressed = pad.buttons.map(button => button.pressed);
        const edge = (index: number) => pressed[index] && !previous[index];
        const buttons = [...document.querySelectorAll('.nexus-overlay :is(button, input):not(:disabled)')] as HTMLButtonElement[];
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        if (edge(12) || edge(13)) buttons[Math.max(0, Math.min(buttons.length - 1, (index < 0 ? 0 : index) + (edge(13) ? 1 : -1)))]?.focus();
        if (edge(0) && index >= 0) buttons[index].click();
        if (edge(1) || edge(16)) void window.launcher.overlayHide();
        previous = pressed;
      }
      frame = requestAnimationFrame(poll);
    };
    frame = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(frame);
  }, []);

  async function stop() {
    if (!confirmStop) { setConfirmStop(true); return; }
    try { await window.launcher.cancelGame(); await window.launcher.overlayHide(); }
    catch (reason) { setError(reason instanceof Error ? reason.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(reason)); }
    setConfirmStop(false);
  }

  const art = game?.heroUrl ?? game?.coverUrl ?? game?.coverDataUrl;
  const unlocked = achievements?.items?.filter(item => item.state === 'unlocked' && !item.revoked) ?? [];
  const total = achievements?.items?.length ?? 0;
  const score = unlocked.reduce((sum, item) => sum + (item.gamerscore ?? 0), 0);
  const download = data?.downloads.find(task => task.status === 'running' || task.status === 'paused');
  const clock = new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  return <div className="nexus-overlay" onClick={event => { if (event.target === event.currentTarget) void window.launcher.overlayHide(); }}>
    <header className="nexus-overlay-top"><div className="brand-mark">K</div><strong>Nexus overlay</strong>
      {data?.auth.stored ? <div className="overlay-account"><Avatar src={data.auth.avatarDataUrl} name={data.auth.gamertag ?? data.auth.username ?? 'Player'} size={38} />
        <span><b>{data.auth.gamertag ?? data.auth.username}</b><small>{data.auth.subscription?.status === 'active' ? 'Game Pass' : 'Xbox'}</small></span></div> : null}
      <span className="clock">{clock}</span></header>
    <div className="nexus-overlay-body"><div className="overlay-column">{operation ? <>
      <section className="overlay-card overlay-now">
        <div className="art" style={art ? { backgroundImage: `url("${art}")` } : undefined} />
        <div className="copy">
          <span className="overline">{operation.status === 'running' ? 'Now playing' : operation.status === 'stopping' ? 'Stopping' : 'Starting'}</span>
          <h1>{game?.title ?? operation.title}</h1>
          <div className="meta"><span><Clock3 />{elapsed(operation.startedAt, now)} this session</span>{total ? <span><Trophy />{unlocked.length} / {total}{score ? ` · ${score} G` : ''}</span> : null}</div>
          {operation.phase && operation.status !== 'running' ? <div className="meta"><span>{operation.phase}</span></div> : null}
        </div>
      </section>
      <section className="overlay-card">
        <div className="overlay-actions" ref={actions}>
          <button className="primary-action" onClick={() => void window.launcher.overlayHide()}><Play />Resume game<small>{shortcut || 'Esc'}</small></button>
          <button onClick={() => void window.launcher.overlayOpenLauncher()}><LayoutGrid />Open Nexus K</button>
          <button className="danger-action" disabled={operation.status === 'stopping'} onClick={() => void stop()}><Power />{confirmStop ? 'Press again to quit the game' : 'Quit game'}</button>
        </div>
        {error ? <div className="overlay-section"><span className="error-text">{error}</span></div> : null}
        {unlocked.length ? <div className="overlay-section"><h2>Achievements</h2>
          <div className="bar"><i style={{ width: `${Math.round(unlocked.length / Math.max(1, total) * 100)}%` }} /></div>
          <div className="row"><span>Latest</span><b>{[...unlocked].sort((a, b) => (b.unlockedAt ?? '').localeCompare(a.unlockedAt ?? ''))[0]?.name}</b></div>
        </div> : null}
        {download ? <div className="overlay-section"><h2><ArrowDownToLine style={{ width: 12, height: 12, verticalAlign: -2 }} /> Downloading</h2>
          <div className="row"><b>{download.title}</b><span>{download.status === 'paused' ? 'Paused' : download.progress === null ? 'Active' : `${Math.round(download.progress)}%`}</span></div>
          {download.progress !== null ? <div className="bar"><i style={{ width: `${download.progress}%` }} /></div> : null}
        </div> : null}
      </section>
    </> : <div className="overlay-card nexus-overlay-empty"><strong>No game is running.</strong><button className="primary" onClick={() => void window.launcher.overlayHide()}>Close</button></div>}</div>
    <OverlaySocial visibleKey={shown} /></div>
    <footer className="nexus-overlay-hints"><span><kbd>Esc</kbd>Resume</span>{shortcut ? <span><kbd>{shortcut}</kbd>Toggle overlay</span> : null}<span><kbd>B</kbd>Back on controller</span></footer>
  </div>;
}
