import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { PartyStatus, socialReadiness } from './PartyStatus';
import { storePageState, storeRequested } from './store-pagination';
import { HomeGamePassSection, useRecentGamePassShelf } from './HomeGamePass';
import { recentlyInstalledGames } from './home-shelves';
import { NotificationBell, useNotifications } from './Notifications';
import { AccountOptions } from './AccountOptions';
import { TouchKeyboard } from './TouchKeyboard';
import { layouts, saveLayout, useLayout } from './handheld';
import { StoreGenreTiles, StoreHero, StoreRail, genreLabel } from './StoreShelves';
import { chartTakesGenre, storeChartLabel, storeCharts, storeGenres, type StoreChart, type StoreCollectionRequest, type StoreGenre } from '../shared/store-collections';
import {
  ArrowDownToLine, Check, ChevronRight, CircleAlert, CircleUserRound,
  Clock3, Cog, Download, FolderOpen, Gamepad2, GitBranch, HardDrive, Home, Library,
  LoaderCircle, LogIn, MoreHorizontal, PackageCheck, Pause, Play, Plus, RefreshCw, RotateCcw, FlaskConical, ImageIcon, ArrowLeft, TriangleAlert, Rocket, Search, Settings2,
  Store, Sun, Moon, Palette, Tag, Sparkles, Star, Terminal, Trash2, X, Film, Layers,
} from 'lucide-react';
import type { AccountLibraryPage, AppSnapshot, CatalogProduct, CatalogSearchResult, DiagnosticLog, Game, GameContentPlan, GameLaunchOptions, Page, Settings } from '../shared/types';
import { estimateTimeRemaining } from '../shared/utils';
import { nexusRuntimeUpdateAvailable, runtimeDisplay } from '../shared/runtime-display';
import { currentGamePassTier, gamePassTierLabels, gamePassTierRank, gamePassTiers, planIncludes, subscriptionBadge } from '../shared/subscription';
import { defaultLaunchTools, normalizeLaunchTools } from '../shared/launch-tools';
import { defaultFsr, fsrScales, type FsrSettings } from '../shared/fsr';
import type { ExperimentalUwpStatus, GameLaunchTools, GamePassTier } from '../shared/types';
import { PackageInstallProvider, usePackageInstall } from './PackageInstall';
import { defaultLibraryFilters, loadLibraryFilters, saveLibraryFilters, type LibraryFilters } from './library-preferences';
import { ReactiveBackground } from './ReactiveBackground';
import { liveBackgrounds, reactiveBackgrounds, defaultBackground, defaultTheme, isLight, readBackground, readTheme, saveBackground, saveTheme, themeAccents, themeModes, type BackgroundPreference, type ThemePreference } from './theme';
import { InstallQueueShortcut } from './InstallQueueShortcut';
import { GamepadNavigation } from './GamepadNavigation';
import { ConfirmationProvider, useConfirmation } from './Confirmation';
import { GameRemovalContents } from './GameRemovalContents';
import { GameDetails } from './GameDetails';
import { DownloadCancelDialog } from './DownloadCancelDialog';
import { KeyringSetup } from './KeyringSetup';
import type { DownloadCancelOptions } from '../shared/types';
export type { LibraryFilters } from './library-preferences';

const emptySnapshot: AppSnapshot = {
  backend: {
    available: false, source: 'none', updateAvailable: false, checking: false, updating: false,
    externalRoot: '',
    capabilities: { commands: [], account: false, login: false, logout: false, download: false, streaming: false, run: false },
    prerequisites: { git: false, cargo: false, rustc: false, protoc: false },
  },
  runtime: {
    installed: false, checking: false, updating: false,
    runtimeRoot: '', artifactAvailable: false,
    prerequisites: { gh: false, authenticated: false, tar: false, sha512sum: false },
  },
  games: [], downloads: [],
  settings: {
    installRoot: '', market: 'neutral', parallelDownloads: 4, winePath: '',
    externalXodusRoot: '', runtimeRoot: '', verboseLogs: false,
  },
  auth: { running: false, stored: null, note: '' },
};

type Toast = { kind: 'success' | 'error' | 'info'; message: string };
const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.replace(/^Error invoking remote method '[^']+': Error:\s*/, '');
}

function StatusDot({ tone = 'green' }: { tone?: 'green' | 'amber' | 'red' }) {
  return <span className={`status-dot ${tone}`} />;
}

export function GameTitle({ title }: { title: string }) {
  return <strong title={title}>{title}</strong>;
}

function NavItem({ active, icon, label, badge, onClick, autoSelect = false }: {
  active: boolean; icon: React.ReactNode; label: string; badge?: number; onClick: () => void; autoSelect?: boolean;
}) {
  return <button className={`nav-item ${active ? 'active' : ''}`} data-gamepad-auto-select={autoSelect ? '' : undefined} onClick={onClick}>
    {icon}<span>{label}</span>{badge ? <b>{badge}</b> : null}
  </button>;
}

export function Sidebar({ data, page, go, openGame }: { data: AppSnapshot; page: Page; go: (page: Page) => void; openGame?: (id: string) => void }) {
  const account = data.auth.gamertag ?? data.auth.username ?? (data.auth.stored === true ? 'Microsoft account' : 'Sign in');
  return <aside className="sidebar">
    <button className="account-summary" onClick={() => { showSettingsSection('account'); go('settings'); }}><AccountAvatar auth={data.auth} /><span><strong>{account}</strong><AccountMembership auth={data.auth} /></span><ChevronRight /></button>
    <nav><NavItem autoSelect active={page === 'home'} icon={<Home />} label="Home" onClick={() => go('home')} /><NavItem autoSelect active={page === 'library'} icon={<Library />} label="My Library" onClick={() => go('library')} /><NavItem autoSelect active={page === 'store'} icon={<Store />} label="Store" onClick={() => go('store')} /></nav>
    {data.games.length > 0 ? <div className="recents"><span>Most recent</span>{data.games.slice(0, 5).map(game => <button key={game.id} onClick={() => openGame ? openGame(game.id) : go('library')}><Cover game={game} /><GameTitle title={game.title} /></button>)}</div> : null}
    <div className="sidebar-bottom"><NavItem active={page === 'settings'} icon={<Cog />} label="Settings" onClick={() => go('settings')} /><InstallQueueShortcut downloads={data.downloads} games={data.games} active={page === 'downloads'} openQueue={() => go('downloads')} /></div>
  </aside>;
}

function AccountMembership({ auth }: { auth: AppSnapshot['auth'] }) {
  const label = auth.stored === true ? subscriptionBadge(auth.subscription) : undefined;
  if (label) return <small className="account-membership" title={`Subscription verified ${new Date(auth.subscription!.checkedAt).toLocaleString()}`}>{label}</small>;
  return auth.stored === true ? null : <small>{auth.stored === false ? 'Not signed in' : 'Status unavailable'}</small>;
}

function AccountAvatar({ auth, large = false }: { auth: AppSnapshot['auth']; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [auth.avatarDataUrl]);
  return <div className={`account-avatar${large ? ' large' : ''}`}>
    {auth.avatarDataUrl && !failed ? <img src={auth.avatarDataUrl} alt="Xbox profile picture" onError={() => setFailed(true)} /> : <CircleUserRound />}
  </div>;
}

export { applySavedTheme } from './theme';

function useTheme(): [ThemePreference, (theme: ThemePreference) => void] {
  const [theme, setTheme] = useState<ThemePreference>(() => typeof window === 'undefined' ? defaultTheme : readTheme());
  useEffect(() => { const sync = () => setTheme(readTheme()); window.addEventListener('xodus-theme', sync); return () => window.removeEventListener('xodus-theme', sync); }, []);
  return [theme, saveTheme];
}

function ThemeToggle() {
  const [theme, save] = useTheme();
  const light = typeof window !== 'undefined' && isLight(theme.mode);
  return <button title={light ? 'Dark mode' : 'Light mode'} aria-label={light ? 'Switch to dark mode' : 'Switch to light mode'} onClick={() => save({ ...theme, mode: light ? 'dark' : 'light' })}>{light ? <Moon /> : <Sun />}</button>;
}

function useBackground(): BackgroundPreference {
  const [background, setBackground] = useState<BackgroundPreference>(() => typeof window === 'undefined' ? defaultBackground : readBackground());
  useEffect(() => { const sync = () => setBackground(readBackground()); window.addEventListener('xodus-background', sync); return () => window.removeEventListener('xodus-background', sync); }, []);
  return background;
}

/** Whether a video background should be heard: its sound is on, the window is showing and no game is running. */
export const backgroundSound = (background: BackgroundPreference, hidden: boolean, gameRunning: boolean) =>
  background.kind === 'video' && Boolean(background.video) && background.audio && background.motion && background.volume > 0 && !hidden && !gameRunning;

/** The dynamic or video background drawn behind the launcher (Settings > Appearance). */
export function AppBackground({ gameRunning = false }: { gameRunning?: boolean }) {
  const background = useBackground();
  const video = useRef<HTMLVideoElement>(null);
  const [hidden, setHidden] = useState(() => typeof document !== 'undefined' && document.hidden);
  useEffect(() => { const sync = () => setHidden(document.hidden); document.addEventListener('visibilitychange', sync); return () => document.removeEventListener('visibilitychange', sync); }, []);
  const sound = backgroundSound(background, hidden, gameRunning);
  // React only sets `muted` when the element is created, so sound is switched on the element itself.
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    element.volume = background.volume / 100;
    element.muted = !sound;
    if (sound && element.paused) void element.play().catch(() => { element.muted = true; });
  }, [sound, background.volume, background.video]);
  if (background.kind === 'none') return null;
  return <div className="app-background" aria-hidden="true">
    {background.kind === 'video' && background.video
      ? <video ref={video} key={background.video} src={background.video} autoPlay={background.motion} loop muted playsInline />
      : background.kind === 'image' && background.image ? <img className="background-image" src={background.image} alt="" />
      : reactiveBackgrounds.includes(background.kind) ? <ReactiveBackground kind={background.kind} motion={background.motion} />
      : <div className={`ambient ambient-${background.kind}`} />}
  </div>;
}

const overlayShortcutOptions: [string, string][] = [['Shift+Tab', 'Shift+Tab'], ['Shift+F1', 'Shift+F1'], ['Control+Shift+O', 'Ctrl+Shift+O'], ['Super+Escape', 'Super+Esc'], ['F12', 'F12'], ['', 'Off']];

export function AppearanceSettings() {
  const [theme, save] = useTheme();
  const background = useBackground();
  const layout = useLayout();
  const [videoError, setVideoError] = useState('');
  const [importing, setImporting] = useState(false);
  const setBackground = (patch: Partial<BackgroundPreference>) => saveBackground({ ...background, ...patch });
  async function importMedia(kind: 'video' | 'image') {
    setImporting(true); setVideoError('');
    try {
      const url = kind === 'video' ? await window.launcher.importBackgroundVideo() : await window.launcher.importBackgroundImage();
      if (url) { setBackground(kind === 'video' ? { kind, video: url } : { kind, image: url }); setPicked(undefined); }
    } catch (error) { setVideoError(errorMessage(error)); }
    finally { setImporting(false); }
  }
  async function removeMedia(kind: 'video' | 'image') {
    setBackground(kind === 'video' ? { kind: 'none', video: undefined } : { kind: 'none', image: undefined });
    await (kind === 'video' ? window.launcher.removeBackgroundVideo() : window.launcher.removeBackgroundImage()).catch(() => undefined);
  }
  // Off, Image and Video are the main choices; every live background is in its own subsection.
  const live = liveBackgrounds.some(([kind]) => kind === background.kind);
  const [liveOpen, setLiveOpen] = useState(live);
  // Image or Video picked before anything is imported: show its Import button without switching the background yet.
  const [picked, setPicked] = useState<'image' | 'video'>();
  const mainChoice: 'none' | 'image' | 'video' | 'live' = picked ?? (live ? 'live' : background.kind === 'image' || background.kind === 'video' ? background.kind : 'none');
  const chooseMain = (choice: typeof mainChoice) => {
    setPicked(undefined);
    if (choice === 'live') { setLiveOpen(true); if (!live) setBackground({ kind: 'fusion' }); return; }
    setLiveOpen(false);
    if (choice === 'image' && !background.image || choice === 'video' && !background.video) { setPicked(choice); return; }
    setBackground({ kind: choice });
  };
  const mainChoices: [typeof mainChoice, string][] = [['none', 'Off'], ['image', 'Image'], ['video', 'Video'], ['live', 'Live backgrounds']];
  return <section className="settings-card compact appearance-card">
    <div className="settings-heading"><div className="settings-icon"><Palette /></div><div><h2>Appearance</h2><p>Theme, accent color and background. Saved on this device.</p></div></div>
    <h3 className="settings-subheading">Theme</h3>
    <FilterPills label="Theme" value={theme.mode} options={themeModes} change={mode => save({ ...theme, mode })} />
    <h3 className="settings-subheading">Layout</h3>
    <FilterPills label="Layout" value={layout} options={layouts} change={saveLayout} />
    <p className="fine-print">Handheld makes controls bigger for touch and controllers, and opens an on-screen keyboard when you tap a text field or press A on one. Mouse and keyboard still work.</p>
    <h3 className="settings-subheading">Accent color</h3>
    <div className="accent-swatches" role="radiogroup" aria-label="Accent color">{themeAccents.map(([accent, label, color]) =>
      <button key={accent} role="radio" aria-checked={theme.accent === accent} className={theme.accent === accent ? 'active' : ''} title={label}
        style={{ '--swatch': color } as React.CSSProperties} onClick={() => save({ ...theme, accent })}><i />{label}</button>)}
      <label role="radio" aria-checked={theme.accent === 'custom'} className={`custom-swatch ${theme.accent === 'custom' ? 'active' : ''}`} title="Pick any color"
        style={{ '--swatch': theme.customAccent ?? '#65a945' } as React.CSSProperties}>
        <i />Custom
        <input type="color" aria-label="Custom accent color" value={theme.customAccent ?? '#65a945'} onChange={event => save({ ...theme, accent: 'custom', customAccent: event.target.value.toLowerCase() })} />
      </label></div>
    <div className="background-options">
      <h3 className="settings-subheading">Background</h3>
      <FilterPills label="Background" value={mainChoice} options={mainChoices} change={chooseMain} />
      {mainChoice === 'image' ? <div className="background-row">
        <button className="secondary" disabled={importing} onClick={() => void importMedia('image')}>{importing ? <LoaderCircle className="spin" /> : <ImageIcon />}{background.image ? 'Replace image' : 'Import image'}</button>
        {background.image ? <button className="secondary" onClick={() => void removeMedia('image')}><Trash2 />Remove image</button> : null}
      </div> : null}
      {mainChoice === 'video' ? <div className="background-row">
        <button className="secondary" disabled={importing} onClick={() => void importMedia('video')}>{importing ? <LoaderCircle className="spin" /> : <Film />}{background.video ? 'Replace video' : 'Import video'}</button>
        {background.video ? <button className="secondary" onClick={() => void removeMedia('video')}><Trash2 />Remove video</button> : null}
        {background.video ? <label title="Plays the video's own sound while the launcher is showing (with Motion on). It goes quiet while a game is running or the window is hidden."><input type="checkbox" checked={background.audio} onChange={event => setBackground({ audio: event.target.checked })} />Play sound</label> : null}
        {background.video && background.audio ? <label>Volume<input type="range" min={0} max={100} step={5} value={background.volume} aria-valuetext={`${background.volume}%`} onChange={event => setBackground({ volume: Number(event.target.value) })} /><output>{background.volume}%</output></label> : null}
      </div> : null}
      {mainChoice === 'live' || liveOpen ? <details className="live-backgrounds" open={liveOpen} onToggle={event => setLiveOpen((event.target as HTMLDetailsElement).open)}>
        <summary>Live backgrounds</summary>
        <p className="muted-text">Drawn live. Reactive ones follow your pointer and pulse when you click, press keys or move between items with a controller.</p>
        <div className="live-background-grid" role="radiogroup" aria-label="Live background">{liveBackgrounds.map(([kind, label, note]) =>
          <button key={kind} type="button" role="radio" aria-checked={background.kind === kind} className={background.kind === kind ? 'active' : ''} onClick={() => { setPicked(undefined); setBackground({ kind }); }}>
            <i className={`live-swatch live-swatch-${kind}`} /><strong>{label}</strong><small>{note}</small></button>)}</div>
      </details> : null}
      <div className="background-row">
        {background.kind !== 'none' ? <>
          <label>Dim<input type="range" min={0} max={90} step={5} value={background.dim} onChange={event => setBackground({ dim: Number(event.target.value) })} /></label>
          <label title="Lower values let more of the background show through menus, cards and the sidebar.">Panel opacity<input type="range" min={20} max={100} step={5} value={background.panels} aria-valuetext={`${background.panels}%`} onChange={event => setBackground({ panels: Number(event.target.value) })} /><output>{background.panels}%</output></label>
          <label><input type="checkbox" checked={background.motion} onChange={event => setBackground({ motion: event.target.checked })} />Motion</label>
        </> : null}
      </div>
      {videoError ? <p className="error-text">{videoError}</p> : null}
    </div>
  </section>;
}

export function ExperimentalUwpSettings({ settings, refresh }: { settings: Settings; refresh: () => void }) {
  const enabled = settings.experimentalUwp === true;
  const [status, setStatus] = useState<ExperimentalUwpStatus>();
  const [confirming, setConfirming] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    void window.launcher.experimentalUwpStatus().then(setStatus, () => undefined);
    return window.launcher.onExperimentalUwpStatus(setStatus);
  }, []);
  async function run(task: () => Promise<ExperimentalUwpStatus>) {
    setBusy(true); setError('');
    try { setStatus(await task()); refresh(); }
    catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }
  return <section className="settings-card compact experimental-uwp-card">
    <div className="settings-heading"><div className="settings-icon"><FlaskConical /></div><div><h2>Experimental UWP Mode</h2>
      <p>Runs older UWP and Windows 8 games that Xodus can't start yet with <a href="https://github.com/geoffwoollams/wine-pogue" target="_blank" rel="noreferrer">wine-pogue</a>, a patched Wine. After turning it on, choose <strong>Use Experimental UWP Mode</strong> in a game's settings.</p></div>
      <span className={`status-label ${enabled ? 'ready' : 'off'}`}><StatusDot tone={enabled ? 'amber' : 'red'} />{enabled ? 'On' : 'Off'}</span></div>
    {status?.installed ? <p className="muted-text">Installed: {status.version}</p> : null}
    {busy && status?.phase ? <p role="status" className="muted-text"><LoaderCircle className="spin" />{status.phase}</p> : null}
    <div className="button-row">
      {enabled
        ? <><button className="secondary" disabled={busy} onClick={() => void run(() => window.launcher.disableExperimentalUwp(false))}>Turn off</button>
          <button className="secondary" disabled={busy || !status?.installed} onClick={() => void run(() => window.launcher.disableExperimentalUwp(true))}><Trash2 />Turn off and remove wine-pogue</button></>
        : <button className="secondary" disabled={busy} onClick={() => { setUnderstood(false); setConfirming(true); }}>{busy ? <LoaderCircle className="spin" /> : <FlaskConical />}Turn on…</button>}
    </div>
    {error || status?.error ? <p className="error-text" role="alert">{error || status?.error}</p> : null}
    {confirming ? <div className="dialog-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setConfirming(false); }}>
      <section className="game-dialog experimental-uwp-dialog" role="alertdialog" aria-modal="true" aria-labelledby="uwp-confirm-title">
        <h2 id="uwp-confirm-title"><TriangleAlert />Turn on Experimental UWP Mode?</h2>
        <ul>
          <li><strong>Not tested.</strong> Experimental UWP Mode hasn't been tested with Xodus Nexus K. Games may not start, may crash, or may lose saves.</li>
          <li><strong>Online games could get you banned.</strong> wine-pogue answers Xbox Live and Store licence checks on your PC instead of Microsoft's servers. Online services or anti-cheat may treat that as tampering and ban the account.</li>
          <li>Only use it with games you own. It downloads about 160 MB from wine-pogue's GitHub releases and checks it against the release's SHA-256.</li>
        </ul>
        <label className="tool-checkbox"><input type="checkbox" checked={understood} onChange={event => setUnderstood(event.target.checked)} /><span>I understand this is untested and could get my account banned in online games.</span></label>
        <div className="dialog-actions">
          <button className="secondary" data-gamepad-cancel onClick={() => setConfirming(false)}>Cancel</button>
          <button className="secondary danger" disabled={!understood} onClick={() => { setConfirming(false); void run(() => window.launcher.enableExperimentalUwp()); }}>Turn on</button>
        </div>
      </section></div> : null}
  </section>;
}

export function OverlaySettings({ settings, saveSettings }: { settings: Settings; saveSettings: (patch: Partial<Settings>) => void }) {
  const shortcut = settings.overlayShortcut ?? 'Shift+Tab';
  const label = overlayShortcutOptions.find(([value]) => value === shortcut)?.[1] ?? shortcut;
  const [system, setSystem] = useState<Awaited<ReturnType<typeof window.launcher.overlaySystem>>>();
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string }>();
  const [copied, setCopied] = useState(false);
  useEffect(() => { void window.launcher.overlaySystem().then(setSystem, () => undefined); }, []);
  const desktopName = system?.desktop === 'kde' ? 'KDE Plasma' : system?.desktop === 'gnome' ? 'GNOME' : 'your desktop';
  async function askAgain() {
    setStatus(undefined);
    try {
      const grabbed = await window.launcher.overlayRebind();
      setStatus(grabbed
        ? { kind: 'ok', text: system?.session === 'wayland' ? `Asked ${desktopName} for ${label} again. If a shortcut prompt appears, accept or change the key there. The key works for the next 2 minutes even without a game, so you can try it.` : `${label} is registered again. Try it now; it works for the next 2 minutes even without a game.` }
        : { kind: 'error', text: `${desktopName === 'your desktop' ? 'Your desktop' : desktopName} did not give Nexus ${label}. Another app may use it: pick another key, change it in the system shortcut settings, or bind the command below.` });
    } catch (error) { setStatus({ kind: 'error', text: errorMessage(error) }); }
  }
  const [confirmReset, setConfirmReset] = useState(false);
  async function resetOverlay() {
    if (!confirmReset) { setConfirmReset(true); setTimeout(() => setConfirmReset(false), 4000); return; }
    setConfirmReset(false);
    setStatus(undefined);
    try {
      const result = await window.launcher.overlayReset();
      saveSettings({ overlayShortcut: 'Shift+Tab' });
      setStatus({ kind: 'ok', text: `Overlay settings cleared and set back to Shift+Tab.${result.cleared ? ` Removed ${result.cleared} old Nexus ${result.cleared === 1 ? 'entry' : 'entries'} from KDE shortcuts (a backup was kept); sign out and back in if Plasma still shows the old key.` : ''}` });
    } catch (error) { setStatus({ kind: 'error', text: errorMessage(error) }); }
  }
  async function openSystem() {
    setStatus(undefined);
    try { await window.launcher.openSystemShortcuts(); setStatus({ kind: 'ok', text: system?.desktop === 'kde' ? 'Opened Shortcuts. Find Xodus Nexus K (or add it with Add Application) and set the key for Toggle Kilohertz overlay.' : 'Opened keyboard settings. Add a custom shortcut that runs the command below.' }); }
    catch (error) { setStatus({ kind: 'error', text: errorMessage(error) }); }
  }
  return <section className="settings-card compact appearance-card">
    <div className="settings-heading"><div className="settings-icon"><Layers /></div><div><h2>Kilohertz overlay</h2>
      <p>{shortcut ? <>While a game is running, press <kbd>{label}</kbd> to open the overlay on top of it: play time, achievements, friends, messages and party.</> : 'The overlay shortcut is off. You can still open the overlay with the button below or the command.'}</p></div></div>
    <h3 className="settings-subheading">Shortcut</h3>
    <FilterPills label="Overlay shortcut" value={shortcut} options={overlayShortcutOptions} change={overlayShortcut => saveSettings({ overlayShortcut })} />
    <div className="button-row">
      <button className="secondary" onClick={() => void window.launcher.overlayShow()}><Layers />Open overlay now</button>
      <button className="secondary" disabled={!shortcut} onClick={() => void askAgain()} title="Release and register the shortcut again so your desktop asks for it."><RefreshCw />Ask the system again</button>
      {system?.canOpenSettings ? <button className="secondary" onClick={() => void openSystem()}><Settings2 />Open {desktopName} shortcuts</button> : null}
      <button className={`secondary overlay-reset${confirmReset ? ' danger' : ''}`} onClick={() => void resetOverlay()} title="Forget the saved key, release it, close the overlay window and clear old Nexus entries from the desktop's shortcut settings."><RotateCcw />{confirmReset ? 'Click again to reset' : 'Reset overlay settings'}</button>
    </div>
    {status ? <p className={status.kind === 'error' ? 'error-text' : 'muted-text'}>{status.text}</p> : null}
    <h3 className="settings-subheading">Any desktop or window manager</h3>
    <p className="muted-text">{system?.session === 'wayland' && system.desktop === 'other'
      ? 'Some Wayland window managers (Sway, Hyprland, niri and others) do not pass global shortcuts to apps. Bind this command to a key in your window manager instead:'
      : 'If the shortcut does not reach Nexus, bind this command to a key in your desktop or window manager:'}</p>
    <div className="overlay-command"><code>{system?.command ?? 'xodus-nexus-k --toggle-overlay'}</code>
      <button className="secondary" onClick={() => { void navigator.clipboard.writeText(system?.command ?? 'xodus-nexus-k --toggle-overlay').then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}>{copied ? <Check /> : null}{copied ? 'Copied' : 'Copy'}</button></div>
    {system ? <p className="muted-text">Detected: {desktopName} on {system.session === 'unknown' ? 'an unknown session' : system.session === 'wayland' ? 'Wayland' : 'X11'}.</p> : null}
    <h3 className="settings-subheading">Pop-ups</h3>
    <div className="background-row"><label title="Over the game while you play, as a desktop notification otherwise."><input type="checkbox" checked={settings.friendOnlineAlerts !== false} onChange={event => saveSettings({ friendOnlineAlerts: event.target.checked })} />Tell me when a friend comes online</label></div>
  </section>;
}

export function TopStatus({ data, go, openGame }: { data: AppSnapshot; go: (page: Page) => void; openGame?: (id: string) => void }) {
  const notifications = useNotifications(data);
  const restart = data.launcherUpdate?.restartRequired;
  const updates = [
    data.launcherUpdate?.latestVersion && !restart ? `Launcher ${data.launcherUpdate.latestVersion}` : '',
    data.backend.releaseAvailable && data.backend.updateAvailable ? `Backend ${data.backend.releaseVersion ?? ''}`.trim() : '',
    nexusRuntimeUpdateAvailable(data.runtime) ? `Runtime ${data.runtime.nexusVersion?.replace(/^runtime-/, '') ?? ''}`.trim() : '',
  ].filter(Boolean);
  const updateTitle = [restart ? 'Restart to finish launcher update.' : '', updates.length ? `Available updates: ${updates.join(', ')}` : ''].filter(Boolean).join(' ');
  return <div className="top-status">
    <NotificationBell notices={notifications.notices} failed={notifications.failed} unsupported={notifications.unsupported} onSelect={notice => {
      notifications.acknowledge(notice);
      // Chats live in the overlay; an update opens its game in the library.
      if (notice.kind === 'message') void window.launcher.overlayShow().catch(() => {});
      else if (openGame) openGame(notice.target); else go('library');
    }} />
    <PartyStatus readiness={socialReadiness(data)} />
    {updates.length || restart ? <button className="update-notice" title={updateTitle} aria-label={updateTitle} onClick={() => { showSettingsSection(restart || data.launcherUpdate?.latestVersion ? 'general' : data.backend.releaseAvailable && data.backend.updateAvailable ? 'backend' : 'runtime'); go('settings'); }}><ArrowDownToLine /><strong>{restart ? 'Restart available' : 'Update available'}</strong></button> : null}
    <StatusDot tone={data.backend.available ? 'green' : 'red'} /><span>{data.backend.available ? 'Xodus ready' : 'Backend offline'}</span><ThemeToggle /><button title="Settings" onClick={() => go('settings')}><Settings2 /></button>
  </div>;
}

export function DiagnosticDialog({ log, close, revealFile, copyLog }: { log: DiagnosticLog; close: () => void; revealFile?: () => Promise<void>; copyLog?: () => Promise<void> }) {
  const [copyStatus, setCopyStatus] = useState('Copy log');
  const [copying, setCopying] = useState(false);
  const [copyError, setCopyError] = useState('');
  const [fileError, setFileError] = useState(false);
  async function copy() {
    setCopying(true); setCopyError(''); setCopyStatus('Copy log');
    try {
      if (copyLog) await copyLog();
      else if (!log.truncated) await navigator.clipboard.writeText(log.content);
      else throw Error('The full log is no longer available.');
      setCopyStatus('Copied');
    } catch (error) {
      setCopyError(error instanceof Error && error.message.includes('too large for the clipboard')
        ? 'This log is too large for the clipboard. Use Show log file to attach the complete file.'
        : 'Could not copy the complete log. Try again or use Show log file.');
    } finally { setCopying(false); }
  }
  return <div className="dialog-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) close(); }}><section className="game-dialog diagnostic-dialog" role="dialog" aria-modal="true" aria-label="Diagnostic log"><h2>{log.name}</h2><p>Private diagnostic log, review before sharing.{log.truncated ? ' Preview shows the most recent 512 KiB. Copy log copies the complete file.' : ''}</p><pre>{log.content || 'The log is empty.'}</pre>{fileError ? <p role="alert">The log file is no longer available.</p> : null}{copyError ? <p role="alert">{copyError}</p> : null}<div className="dialog-actions">{revealFile ? <button className="secondary" onClick={() => { setFileError(false); void revealFile().catch(() => setFileError(true)); }}>Show log file</button> : null}<button className="secondary" disabled={copying} onClick={() => void copy()}>{copying ? 'Copying…' : copyStatus}</button><button className="secondary" data-gamepad-cancel onClick={close}>Close</button></div></section></div>;
}

export function BackendLogButton({ toast }: { toast: (value: Toast) => void }) {
  const [log, setLog] = useState<DiagnosticLog>();
  const [loading, setLoading] = useState(false);
  return <>
    <button className="secondary" disabled={loading} onClick={async () => {
      setLoading(true);
      try { setLog(await window.launcher.readBackendDiagnosticLog()); }
      catch { toast({ kind: 'error', message: 'Backend diagnostics could not be opened safely.' }); }
      finally { setLoading(false); }
    }}>{loading ? <LoaderCircle className="spin" /> : <Terminal />}Open backend diagnostic log</button>
    {log ? <DiagnosticDialog log={log} close={() => setLog(undefined)} /> : null}
  </>;
}

export function Cover({ game, className = '', variant = 'cover' }: { game: Game; className?: string; variant?: 'cover' | 'hero' }) {
  const sources = [...new Set([variant === 'hero' ? game.heroUrl : undefined, game.coverUrl, game.coverDataUrl].filter((url): url is string => Boolean(url)))];
  const key = sources.join('\n');
  const [failure, setFailure] = useState({ key: '', index: 0 });
  const index = failure.key === key ? failure.index : 0;
  const art = sources[index];
  if (art) return <img className={`game-cover ${art === game.coverDataUrl ? 'cover-local' : 'cover-store'} ${className}`} src={art} alt={`${game.title} artwork`} onError={() => setFailure({ key, index: index + 1 })} />;
  return <div className={`cover-placeholder ${className}`}><Gamepad2 /></div>;
}

function StatePill({ game }: { game: Game }) {
  const label = game.installState === 'ready' ? 'Ready' : game.installState === 'incomplete' ? 'Incomplete' : 'Imported';
  return <span className={`state-pill ${game.installState}`}>
    {game.installState === 'ready' ? <Check /> : <CircleAlert />}{label}
  </span>;
}

function SectionTitle({ title, action, onClick, children }: { title: string; action?: string; onClick?: () => void; children?: React.ReactNode }) {
  return <div className="section-title"><h2>{title}</h2>{action && onClick ? <button onClick={onClick}>{action}<ChevronRight /></button> : null}{children}</div>;
}

function useGameLaunchOptions(game: Game | undefined, data: AppSnapshot): GameLaunchOptions | undefined {
  const [options, setOptions] = useState<GameLaunchOptions>();
  useEffect(() => {
    setOptions(undefined);
    if (!game) return;
    let cancelled = false;
    window.launcher.getGameLaunchOptions(game.id)
      .then((value) => { if (!cancelled) setOptions(value); })
      .catch((error) => { if (!cancelled) setOptions({ cloudSaves: false, cloudReason: errorMessage(error), vcInstall: false, vcReason: errorMessage(error) }); });
    return () => { cancelled = true; };
  }, [game?.id, data.settings.winePath, data.settings.runtimeRoot, data.runtime.winePath, data.backend.binaryPath, data.backend.commit, data.backend.available]);
  return options;
}

export function HomePage({ data, go, action, openProduct }: {
  data: AppSnapshot; go: (page: Page) => void; action: (fn: () => Promise<unknown>, success?: string) => void; openProduct?: (product: CatalogProduct) => void;
}) {
  const recentInstalled = recentlyInstalledGames(data.games, data.downloads);
  const gamePass = useRecentGamePassShelf();
  const featured = data.games[0];
  const active = data.downloads.find((task) => task.status === 'running' || task.status === 'paused');
  const canPlay = Boolean(featured?.installState === 'ready' && data.backend.capabilities.run && (data.settings.winePath || data.runtime.winePath));
  const launchOptions = useGameLaunchOptions(featured, data);
  const spotlightArt = featured?.heroUrl ?? featured?.coverUrl;

  return <main className="page home-page">
    <section className={`spotlight ${spotlightArt ? 'has-art' : ''}`} style={spotlightArt ? { '--spotlight-art': `url(${spotlightArt})` } as React.CSSProperties : undefined}>
      <div className="spotlight-copy">
        <span className="overline">{featured ? 'CONTINUE PLAYING' : 'XODUS NEXUS K'}</span>
        <h1>{featured?.title ?? 'Your PC games, brought together.'}</h1>
        <p>{featured
          ? featured.installMessage ?? `${featured.publisher ?? 'Local Xbox PC installation'} · Ready in your library`
          : 'Import an existing Xodus installation or install a game you own using its Microsoft Store Product ID.'}</p>
        <div className="button-row">
          {featured && canPlay
            ? <button className="primary" onClick={() => action(() => window.launcher.launchGame(featured.id))}><Play fill="currentColor" />Play</button>
            : <button className="primary" onClick={() => go(featured ? 'settings' : 'library')}><ChevronRight />{featured ? 'Finish setup' : 'Import a game'}</button>}
          <button className="secondary" onClick={() => go('library')}><Library />View library</button>
        </div>
      </div>
      {featured ? <div className="spotlight-meta"><StatePill game={featured} />{launchOptions?.cloudSaves ? <span>Cloud saves</span> : null}<span>{featured.storeId ? `Store ID ${featured.storeId}` : 'Local import'}</span></div> : null}
    </section>

    <SectionTitle title="Recently installed" action="See all" onClick={() => go('library')} />
    {recentInstalled.length > 0 ? <div className="poster-row">
      {recentInstalled.slice(0, 6).map((game) => <button className="poster-card" key={game.id} onClick={() => go('library')}>
        <Cover game={game} /><GameTitle title={game.title} /><span>{game.publisher ?? (game.storeId ? 'Microsoft Store installation' : 'Local installation')}</span>
      </button>)}
    </div> : data.games.length > 0 ? <div className="empty-strip"><Gamepad2 /><div><strong>No completed installations yet.</strong><span>Games appear here when an installation finishes.</span></div></div>
      : <div className="empty-strip"><Gamepad2 /><div><strong>No games imported</strong><span>Your library is built only from real local manifests.</span></div><button className="secondary" onClick={() => go('library')}>Import folder</button></div>}

    <HomeGamePassSection {...gamePass} open={product => openProduct ? openProduct(product) : go('store')} />

    <SectionTitle title="Quick access" />
    <div className="quick-grid">
      <button onClick={() => go('store')}><Store /><span><strong>Install a game</strong><small>Use a verified Product ID</small></span><ChevronRight /></button>
      <button onClick={() => go('downloads')}><Download /><span><strong>{active ? active.title : 'Install queue'}</strong><small>{active ? active.phase : 'No active downloads'}</small></span><ChevronRight /></button>
      <button onClick={() => { showSettingsSection('runtime'); go('settings'); }}><Settings2 /><span><strong>Xodus runtime</strong><small>{data.runtime.installed ? 'Custom runtime ready' : 'Runtime setup required'}</small></span><ChevronRight /></button>
    </div>
    <div className="support-bar"><CircleAlert /><div><strong>Compatibility status</strong><span>Package ownership and installation do not guarantee Wine, GameRuntime, or anti-cheat compatibility. Unsupported features are labelled explicitly.</span></div></div>
  </main>;
}

export type StoreSort = 'relevance' | 'pass-tier' | 'title' | 'newest' | 'rating' | 'price-low' | 'price-high';
export const storeSorts: [StoreSort, string][] = [['relevance', 'Featured'], ['pass-tier', 'Game Pass tier'], ['title', 'Title A–Z'], ['newest', 'Newest'], ['rating', 'Highest rated'], ['price-low', 'Price: low to high'], ['price-high', 'Price: high to low']];
/** Store price as a number: free is 0, unknown prices sort last. */
export function storePriceValue(product: CatalogProduct): number {
  if (isFree(product)) return 0;
  const match = /(\d[\d\s.,]*)/.exec(product.purchasePrice ?? '');
  if (!match) return Number.POSITIVE_INFINITY;
  const digits = match[1].replace(/\s/g, '');
  const decimal = /[.,](\d{1,2})$/.exec(digits);
  const whole = (decimal ? digits.slice(0, decimal.index) : digits).replace(/[.,]/g, '');
  return Number(`${whole}.${decimal?.[1] ?? '0'}`);
}

/** Stable, so Microsoft Store relevance still orders games within each group. */
export function sortCatalogProducts(products: CatalogProduct[], sort: StoreSort): CatalogProduct[] {
  // A Store pass name without a known PC tier still ranks ahead of retail-only games.
  const rank = (product: CatalogProduct) => gamePassTierRank(product.includedWith ? 'gamepass' : undefined, product.gamePassTier);
  const date = (product: CatalogProduct) => Date.parse(product.releaseDate ?? '') || 0;
  const compare: Partial<Record<StoreSort, (a: CatalogProduct, b: CatalogProduct) => number>> = {
    'pass-tier': (a, b) => rank(a) - rank(b),
    title: (a, b) => a.title.localeCompare(b.title),
    newest: (a, b) => date(b) - date(a),
    rating: (a, b) => (b.averageRating ?? -1) - (a.averageRating ?? -1),
    'price-low': (a, b) => storePriceValue(a) - storePriceValue(b),
    'price-high': (a, b) => { const pa = storePriceValue(a), pb = storePriceValue(b); return (Number.isFinite(pb) ? pb : -1) - (Number.isFinite(pa) ? pa : -1); },
  };
  return compare[sort] ? [...products].sort(compare[sort]) : products;
}

export interface StoreFilters { shelf: StoreShelf; tier: 'any' | 'mine' | GamePassTier; genre: string; rating: 0 | 3 | 4 }
export const defaultStoreFilters: StoreFilters = { shelf: 'all', tier: 'any', genre: '', rating: 0 };
export function filterCatalogProducts(products: CatalogProduct[], filters: StoreFilters, myTier?: GamePassTier): CatalogProduct[] {
  const plan = filters.tier === 'mine' ? myTier : filters.tier === 'any' ? undefined : filters.tier;
  return storeShelf(products, filters.shelf)
    .filter(product => !plan || planIncludes(plan, product.gamePassTier))
    .filter(product => !filters.genre || product.categories.includes(filters.genre))
    .filter(product => !filters.rating || (product.averageRating ?? 0) >= filters.rating);
}

const passName = (product: CatalogProduct) => product.gamePassTier ? gamePassTierLabels[product.gamePassTier] : product.includedWith;

export type StoreShelf = 'all' | 'gamepass' | 'free' | 'paid' | 'ready';
const storeShelves: [StoreShelf, string][] = [['all', 'All'], ['gamepass', 'Game Pass'], ['free', 'Free'], ['paid', 'Paid'], ['ready', 'Ready to install']];
const isFree = (product: CatalogProduct) => /^(free|\$?0([.,]0+)?)$/i.test(product.purchasePrice?.trim() ?? '');
export function storeShelf(products: CatalogProduct[], shelf: StoreShelf): CatalogProduct[] {
  if (shelf === 'gamepass') return products.filter(product => passName(product));
  if (shelf === 'free') return products.filter(isFree);
  if (shelf === 'paid') return products.filter(product => !isFree(product) && Number.isFinite(storePriceValue(product)));
  if (shelf === 'ready') return products.filter(product => product.installability === 'supported');
  return products;
}

/** A dropdown styled like the filter pills beside it. */
/** "/" (when not typing) or Ctrl+F jumps to the page's search field. */
export function searchShortcut(event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>, target: unknown): boolean {
  if (event.altKey) return false;
  if (event.ctrlKey || event.metaKey) return event.key.toLowerCase() === 'f';
  const element = target as { tagName?: string; isContentEditable?: boolean } | null;
  const typing = Boolean(element?.isContentEditable) || ['INPUT', 'TEXTAREA', 'SELECT'].includes(element?.tagName ?? '');
  return event.key === '/' && !typing;
}

/** A search field shaped like the filter pills beside it. Enter submits; Esc clears; "/" or Ctrl+F focuses it. */
export function PillSearch({ label, placeholder, value, change, submit, className }: { label: string; placeholder: string; value: string; change: (value: string) => void; submit?: (value: string) => void; className?: string }) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const jump = (event: KeyboardEvent) => {
      const input = field.current;
      if (!input || event.defaultPrevented || !searchShortcut(event, event.target)) return;
      // Not behind an open dialog.
      if (document.querySelector('[role="dialog"][aria-modal="true"], .dialog-backdrop')) return;
      // Only the first visible search field on the page answers.
      if ([...document.querySelectorAll<HTMLInputElement>('.pill-search input')].find(entry => entry.offsetParent) !== input) return;
      event.preventDefault(); input.focus(); input.select();
    };
    window.addEventListener('keydown', jump);
    return () => window.removeEventListener('keydown', jump);
  }, []);
  return <label className={`pill-search${className ? ` ${className}` : ''}`}><Search />
    <input ref={field} type="search" aria-label={label} placeholder={placeholder} value={value} onChange={event => change(event.target.value)}
      onKeyDown={event => { if (event.key === 'Enter') submit?.(value.trim()); else if (event.key === 'Escape' && value) { event.preventDefault(); change(''); } }} />
    {value ? <button type="button" aria-label="Clear search" onClick={() => change('')}><X /></button> : null}
  </label>;
}

export function PillSelect<T extends string>({ label, value, options, change, groups }: { label: string; value: T; options: [T, string][]; change: (value: T) => void; groups?: { label: string; options: [T, string][] }[] }) {
  return <label className="pill-select"><span>{label}</span><select aria-label={label} value={value} onChange={event => change(event.target.value as T)}>
    {options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}
    {groups?.filter(group => group.options.length).map(group => <optgroup key={group.label} label={group.label}>{group.options.map(([option, text]) => <option key={option} value={option}>{text}</option>)}</optgroup>)}
  </select></label>;
}

export function StoreFilterBar({ products, filters, change, sort, onSortChange, myTier, genres: showGenres = true }: { products: CatalogProduct[]; filters: StoreFilters; change: (filters: StoreFilters) => void; sort: StoreSort; onSortChange: (sort: StoreSort) => void; myTier?: GamePassTier; genres?: boolean }) {
  const genres = [...new Set(products.flatMap(product => product.categories))].sort((a, b) => a.localeCompare(b)).slice(0, 40);
  const update = (patch: Partial<StoreFilters>) => change({ ...filters, ...patch });
  const tiers: [StoreFilters['tier'], string][] = [['any', 'Any plan'], ...(myTier ? [['mine', `My plan (${gamePassTierLabels[myTier]})`] as [StoreFilters['tier'], string]] : []), ...gamePassTiers.map(tier => [tier, gamePassTierLabels[tier]] as [StoreFilters['tier'], string])];
  const active = filters.shelf !== 'all' || filters.tier !== 'any' || filters.genre || filters.rating;
  return <div className="store-filters" data-gamepad-filters>
    <FilterPills label="Show" value={filters.shelf} change={shelf => update({ shelf })} options={storeShelves} />
    <PillSelect label="Game Pass" value={filters.tier === 'mine' && !myTier ? 'any' : filters.tier} options={tiers} change={tier => update({ tier })} />
    {showGenres ? <PillSelect label="Genre" value={genres.includes(filters.genre) ? filters.genre : ''} options={[['', 'All genres'], ...genres.map(genre => [genre, genre] as [string, string])]} change={genre => update({ genre })} /> : null}
    <PillSelect label="Rating" value={String(filters.rating) as '0' | '3' | '4'} options={[['0', 'Any'], ['3', '3★ and up'], ['4', '4★ and up']]} change={rating => update({ rating: Number(rating) as StoreFilters['rating'] })} />
    <PillSelect label="Sort" value={sort} options={storeSorts} change={onSortChange} />
    {active ? <button type="button" className="store-filters-clear" onClick={() => change(defaultStoreFilters)}>Clear filters</button> : null}
  </div>;
}

export function StorePrice({ product }: { product: CatalogProduct }) {
  return <span className="store-price">{passName(product) ? <b className="pass-tag">{passName(product)}</b> : null}<b className={isFree(product) ? 'free' : ''}>{isFree(product) ? 'Free' : product.purchasePrice ?? 'See price'}</b></span>;
}

export function StoreProductCard({ product, selected, disabled, label, select, install }: {
  product: CatalogProduct; selected: boolean; disabled: boolean; label: string;
  select: (product: CatalogProduct) => void; install: (product: CatalogProduct) => void;
}) {
  return <article className={`catalog-card ${selected ? 'selected' : ''}`} data-gamepad-card>
    <button className="catalog-card-main" data-gamepad-auto-select="focus" data-gamepad-card-activate
      onFocus={() => select(product)} onClick={() => select(product)}>
      {product.posterUrl ? <img src={product.posterUrl} alt={`${product.title} cover`} /> : <div className="catalog-cover-placeholder"><Gamepad2 /></div>}
      <span className={`catalog-support ${product.installability}`}>{product.installability === 'supported' ? 'PC' : product.installability === 'unknown' ? '?' : 'Unsupported'}</span>
      {passName(product) ? <span className="catalog-pass-ribbon">Game Pass</span> : null}
      <div><GameTitle title={product.title} /><small>{product.publisher ?? product.productId}</small><StorePrice product={product} /></div>
    </button>
    <button className="catalog-card-install" data-gamepad-skip data-gamepad-card-action disabled={disabled} onClick={() => install(product)}>
      {label === 'Preparing…' ? <LoaderCircle className="spin" /> : label === 'Installed' ? <Check /> : <Download />}{label}
    </button>
  </article>;
}

function StorePage({ data, toast, go, initialProduct, onInitialProductShown, initialQuery, sort, onSortChange, onClearSearch, onSearch }: {
  data: AppSnapshot; toast: (value: Toast) => void; go: (page: Page) => void; initialProduct?: CatalogProduct; onInitialProductShown?: () => void; initialQuery: string; sort: StoreSort; onSortChange: (sort: StoreSort) => void; onClearSearch?: () => void; onSearch?: (query: string) => void;
}) {
  const startPackageInstall = usePackageInstall();
  const mainRef = useRef<HTMLElement>(null);
  // `requested`: the page tokens this search has used, so a repeated one can't reload a page forever.
  const [catalog, setCatalog] = useState<CatalogSearchResult & { requested?: readonly string[] }>();
  // Every Store chart is a shelf on the Store home: the list, or the error that kept it from loading.
  const [shelves, setShelves] = useState<Partial<Record<StoreChart, CatalogSearchResult | string>>>({});
  const [collection, setCollection] = useState<{ request: StoreCollectionRequest; result?: CatalogSearchResult; error?: string; requested?: readonly string[] }>();
  const [filters, setFilters] = useState<StoreFilters>(defaultStoreFilters);
  const myTier = data.auth.stored === true ? currentGamePassTier(data.auth.subscription) : undefined;
  const view = (products: CatalogProduct[]) => sortCatalogProducts(filterCatalogProducts(products, filters, myTier), sort);
  const [query, setQuery] = useState(initialQuery);
  function storeHome() { setCatalog(undefined); setCollection(undefined); setSelected(undefined); setFilters(defaultStoreFilters); setQuery(''); onClearSearch?.(); }
  const [selected, setSelected] = useState<CatalogProduct>();
  const [loadingMore, setLoadingMore] = useState(false);
  const [manualProductId, setManualProductId] = useState('');
  const [manualTitle, setManualTitle] = useState('');
  const [destination, setDestination] = useState(data.settings.installRoot);
  const [busy, setBusy] = useState<string>();
  useEffect(() => { if (!selected) setDestination(data.settings.installRoot); }, [data.settings.installRoot, selected]);
  useEffect(() => {
    if (initialQuery.trim().length < 2) return;
    let cancelled = false;
    window.launcher.searchCatalog(initialQuery).then((result) => {
      if (!cancelled) { setCatalog(result); setCollection(undefined); setSelected(undefined); }
    }).catch((error) => { if (!cancelled) toast({ kind: 'error', message: errorMessage(error) }); });
    return () => { cancelled = true; };
  }, [initialQuery]);
  useEffect(() => {
    let cancelled = false;
    for (const { id } of storeCharts) window.launcher.getCatalogCollection({ chart: id })
      .then(result => { if (!cancelled) setShelves(current => ({ ...current, [id]: result })); })
      .catch(error => { if (!cancelled) setShelves(current => ({ ...current, [id]: errorMessage(error) })); });
    return () => { cancelled = true; };
  }, []);
  const viewKey = catalog ? `search\u0000${catalog.query}` : collection ? `${collection.request.chart}\u0000${collection.request.genre ?? ''}` : 'home';
  useEffect(() => { mainRef.current?.closest('.page-scroll')?.scrollTo?.({ top: 0 }); }, [viewKey]);

  function installDestination(product: CatalogProduct): string {
    const folder = product.title.normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 80) || product.productId;
    return `${data.settings.installRoot.replace(/\/+$/, '')}/${folder}`;
  }

  function selectProduct(product: CatalogProduct) {
    setSelected(product);
    setDestination(installDestination(product));
  }
  useEffect(() => {
    if (!initialProduct) return;
    selectProduct(initialProduct);
    onInitialProductShown?.();
  }, [initialProduct]);

  async function openCollection(chart: StoreChart, genre?: StoreGenre) {
    const request: StoreCollectionRequest = genre && chartTakesGenre(chart) ? { chart, genre } : { chart };
    setCatalog(undefined); onClearSearch?.(); setFilters(defaultStoreFilters);
    setCollection({ request });
    try {
      const result = await window.launcher.getCatalogCollection(request);
      setCollection(current => current?.request === request ? { request, result } : current);
    } catch (error) {
      setCollection(current => current?.request === request ? { request, error: errorMessage(error) } : current);
    }
  }

  async function loadMore() {
    const shown = catalog;
    if (!shown?.cursor) return;
    const requested = storeRequested({ requested: shown.requested ?? [] }, shown.cursor);
    setLoadingMore(true);
    try {
      const next = await window.launcher.searchCatalog(shown.query, shown.cursor);
      const page = storePageState(shown.products, next, requested);
      setCatalog(current => current === shown ? { ...next, products: page.products, cursor: page.cursor, hasMore: page.hasMore, requested } : current);
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
    finally { setLoadingMore(false); }
  }

  async function loadMoreCollection() {
    const shown = collection;
    if (!shown?.result?.cursor) return;
    const requested = storeRequested({ requested: shown.requested ?? [] }, shown.result.cursor);
    setLoadingMore(true);
    try {
      const next = await window.launcher.getCatalogCollection({ ...shown.request, page: Number(shown.result.cursor) });
      setCollection(current => {
        if (current?.request !== shown.request || !current.result) return current;
        const page = storePageState(current.result.products, next, requested);
        return { ...current, requested, result: { ...next, products: page.products, cursor: page.cursor, hasMore: page.hasMore } };
      });
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
    finally { setLoadingMore(false); }
  }

  const uwpMode = data.settings.experimentalUwp === true;
  const [uwpPhase, setUwpPhase] = useState<string>();
  useEffect(() => window.launcher.onExperimentalUwpStatus(status => setUwpPhase(status.phase)), []);
  const uwpInstall = (product: CatalogProduct) => uwpMode && product.installability !== 'supported';
  async function install(product: CatalogProduct, target = installDestination(product)) {
    if (uwpInstall(product)) {
      setBusy(product.productId);
      try {
        selectProduct(product);
        const game = await window.launcher.installUwpPackage({ productId: product.installProductId ?? product.productId, title: product.title });
        if (game) { toast({ kind: 'success', message: `${game.title} was added with Experimental UWP Mode.` }); go('library'); }
      } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
      finally { setBusy(undefined); }
      return;
    }
    setBusy(product.productId);
    try {
      if (!await startPackageInstall({ productId: product.installProductId ?? product.productId, title: product.title, destination: target })) return;
      toast({ kind: 'success', message: `Xodus is checking the license and installing ${product.title}.` });
      go('downloads');
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
    finally { setBusy(undefined); }
  }

  async function manualInstall(event: FormEvent) {
    event.preventDefault(); setBusy('manual');
    try {
      if (!await startPackageInstall({ productId: manualProductId, title: manualTitle, destination })) return;
      toast({ kind: 'success', message: 'Xodus streaming started.' }); go('downloads');
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
    finally { setBusy(undefined); }
  }

  async function chooseDestination() {
    let selected: string | null;
    try { selected = await window.launcher.chooseDirectory(destination); }
    catch (error) { toast({ kind: 'error', message: errorMessage(error) }); return; }
    if (selected) setDestination(selected);
  }

  const installedIds = new Set(data.games.flatMap((game) => game.storeId?.toUpperCase() ?? []));
  const isInstalled = (product: CatalogProduct) => installedIds.has(product.productId) || Boolean(product.installProductId && installedIds.has(product.installProductId));
  const queuedIds = new Set(data.downloads.filter(task => ['running', 'queued', 'paused'].includes(task.status)).map(task => task.productId.toUpperCase()));
  const isQueued = (product: CatalogProduct) => queuedIds.has(product.productId) || Boolean(product.installProductId && queuedIds.has(product.installProductId));
  const productCard = (product: CatalogProduct) => {
    const installed = isInstalled(product);
    return <StoreProductCard key={product.productId} product={product} selected={selected?.productId === product.productId}
      disabled={uwpInstall(product) ? Boolean(busy) || installed : product.installability !== 'supported' || Boolean(busy) || !data.backend.capabilities.streaming || installed || isQueued(product)}
      label={installed ? 'Installed' : isQueued(product) ? 'In Install Queue' : busy === product.productId ? 'Preparing…' : uwpInstall(product) ? 'Install (UWP Mode)…' : 'Install'}
      select={selectProduct} install={install} />;
  };
  const productGrid = (products: CatalogProduct[]) => <div className="catalog-grid" data-gamepad-grid>{products.map(productCard)}</div>;
  const noMatches = (total: number) => <div className="empty-state compact"><div><Tag /></div><h2>Nothing matches these filters</h2><p>Clear a filter to see all {total} games.</p></div>;

  const trending = shelves.TopTrending;
  const storeDown = storeCharts.every(({ id }) => typeof shelves[id] === 'string');
  const home = storeDown ? <div className="catalog-empty"><Store /><h2>The Store lists are temporarily unavailable</h2><p>{String(shelves.TopTrending)} Search still works with live Microsoft Store data.</p></div> : <>
    {typeof trending === 'object' ? <StoreHero products={trending.products} price={product => <StorePrice product={product} />} open={selectProduct} />
      : trending === undefined ? <div className="store-hero-carousel loading"><LoaderCircle className="spin" /><span>Loading the Microsoft Store…</span></div> : null}
    {storeCharts.map(({ id, label }) => {
      const shelf = shelves[id];
      const products = typeof shelf === 'object' ? (id === 'TopTrending' ? shelf.products.slice(5) : shelf.products) : [];
      if (typeof shelf === 'object' && products.length === 0) return null;
      return <StoreRail key={id} title={label} products={products} card={productCard} loading={shelf === undefined} error={typeof shelf === 'string' ? shelf : undefined} onSeeAll={() => openCollection(id)} />;
    })}
    <SectionTitle title="Browse by category" />
    <StoreGenreTiles open={genre => openCollection('TopTrending', genre)} />
  </>;

  const request = collection?.request;
  const collectionTitle = request ? request.genre ? `${genreLabel(request.genre)} · ${storeChartLabel(request.chart)}` : storeChartLabel(request.chart) : '';
  const list = collection?.result;
  const collectionView = collection ? <>
    <SectionTitle title={collectionTitle}><button type="button" className="secondary store-home" onClick={storeHome}><ArrowLeft />Store home</button></SectionTitle>
    {list ? <>
      <StoreFilterBar products={list.products} filters={filters} change={setFilters} sort={sort} onSortChange={onSortChange} myTier={myTier} genres={false} />
      {productGrid(view(list.products))}
      {list.products.length > 0 && view(list.products).length === 0 ? noMatches(list.products.length) : null}
      {list.products.length === 0 ? <div className="empty-state compact"><div><Store /></div><h2>No games in this list right now</h2><p>Try another chart or category.</p></div> : null}
      {list.hasMore ? <div className="load-more"><button className="secondary" disabled={loadingMore} onClick={loadMoreCollection}>{loadingMore ? <LoaderCircle className="spin" /> : <Plus />}Load more games</button></div> : null}
    </> : collection.error ? <div className="catalog-empty"><Store /><h2>This list is temporarily unavailable</h2><p>{collection.error}</p></div>
      : <div className="catalog-loading"><LoaderCircle className="spin" /><span>Loading {collectionTitle}…</span></div>}
  </> : null;

  const searchView = catalog ? <><SectionTitle title={`Results for “${catalog.query}”`}><button type="button" className="secondary store-home" onClick={storeHome}><ArrowLeft />Store home</button></SectionTitle><StoreFilterBar products={catalog.products} filters={filters} change={setFilters} sort={sort} onSortChange={onSortChange} myTier={myTier} />{productGrid(view(catalog.products))}{catalog.products.length > 0 && view(catalog.products).length === 0 ? noMatches(catalog.products.length) : null}{catalog.products.length === 0 ? <div className="empty-state compact"><div><Search /></div><h2>No games found</h2><p>Try a different title or a Microsoft Store Product ID.</p></div> : null}{catalog.hasMore ? <div className="load-more"><button className="secondary" disabled={loadingMore} onClick={loadMore}>{loadingMore ? <LoaderCircle className="spin" /> : <Plus />}Load more results</button></div> : null}</> : null;

  const installDisabled = (product: CatalogProduct) => uwpInstall(product) ? Boolean(busy) || isInstalled(product) : product.installability !== 'supported' || Boolean(busy) || !data.backend.capabilities.streaming || isInstalled(product) || isQueued(product);
  const art = selected?.heroUrl ?? selected?.posterUrl;
  const detail = selected ? <aside className="store-detail" aria-label={`${selected.title} details`}>
    <div className="store-detail-art">{art ? <img src={art} alt="" /> : <Gamepad2 />}<button type="button" className="store-detail-close" aria-label="Close details" onClick={() => setSelected(undefined)}><X /></button></div>
    <div className="store-detail-body">
      <span className="overline">{selected.categories.slice(0, 2).join(' · ') || 'Game'}</span>
      <h2>{selected.title}</h2>
      <small className="store-detail-publisher">{selected.publisher ?? 'Publisher unavailable'}{selected.averageRating ? <><span aria-hidden="true">·</span><Star />{selected.averageRating.toFixed(1)}</> : null}</small>
      <div className="store-detail-price"><StorePrice product={selected} /><span className={`store-detail-support ${selected.installability}`}>{selected.installability === 'supported' ? 'PC MSIXVC verified' : selected.installability === 'unknown' ? 'Not checked' : 'Unsupported'}</span></div>
      <div className="catalog-install-box"><p className={selected.installability === 'supported' ? 'supported' : 'unsupported'}>{selected.supportNote}</p>{uwpInstall(selected) ? <p className="uwp-install-note"><FlaskConical />Experimental UWP Mode: if your account owns this game, Install downloads its UWP package from the Microsoft Store and runs it with wine-pogue. Encrypted packages can't be used. Untested; online play could get the account banned.</p> : null}{uwpPhase && busy === selected.productId ? <p className="uwp-install-note" role="status"><LoaderCircle className="spin" />{uwpPhase}</p> : null}<label>Install location<div className="input-action"><input value={destination} onChange={(event) => setDestination(event.target.value)} /><button type="button" onClick={chooseDestination} title="Choose folder"><FolderOpen /></button></div></label><div className="button-row"><button className="primary" disabled={installDisabled(selected)} onClick={() => install(selected, destination)}>{busy === selected.productId ? <LoaderCircle className="spin" /> : isInstalled(selected) ? <Check /> : <ArrowDownToLine />}{isInstalled(selected) ? 'Installed' : isQueued(selected) ? 'In Install Queue' : uwpInstall(selected) ? 'Install with UWP Mode…' : 'Install with Xodus'}</button>{selected.storeUrl ? <button className="secondary" onClick={() => window.open(selected.storeUrl, '_blank')}>Store page</button> : null}</div></div>
      {selected.description ? <p className="store-detail-description">{selected.description}</p> : null}
      <small className="store-detail-ids">Store ID {selected.productId}{selected.installProductId ? ` · Package ID ${selected.installProductId}` : ''}</small>
    </div>
  </aside> : null;

  const section = catalog ? 'search' : request?.chart ?? 'home';
  return <main className="page store-page" ref={mainRef}>
    <header className="page-header"><div><h1>Store</h1></div>
      <span className="catalog-source"><StatusDot />Microsoft Store</span></header>
    <nav className="store-nav" aria-label="Store lists">
      <FilterPills label="Store lists" value={section} options={[['home', 'Home'], ...storeCharts.map(({ id, label }) => [id, label] as [string, string])]} change={value => value === 'home' ? storeHome() : openCollection(value as StoreChart, request?.genre)} />
      <PillSelect label="Category" value={request?.genre ?? ''} options={[['', 'All categories'], ...storeGenres.map(genre => [genre, genreLabel(genre)] as [string, string])]}
        change={genre => { if (genre) openCollection(request && chartTakesGenre(request.chart) ? request.chart : 'TopTrending', genre as StoreGenre); else if (request) openCollection(request.chart); }} />
      <PillSearch className="filter-search" label="Search the Store" placeholder="Search the Store" value={query} change={setQuery}
        submit={value => { if (value.length >= 2) onSearch?.(value); }} />
    </nav>
    <div className={`store-layout ${selected ? 'has-detail' : ''}`}>
      <div className="store-main">
        {catalog ? searchView : collection ? collectionView : home}
        <SectionTitle title="Install by Product ID" />
        <form className="manual-install" onSubmit={manualInstall}><label>Product ID<input value={manualProductId} onChange={(event) => setManualProductId(event.target.value)} placeholder="For example: 9N4PT8HGCDHQ" required /></label><label>Queue name <em>Optional</em><input value={manualTitle} onChange={(event) => setManualTitle(event.target.value)} /></label><label>Install location<div className="input-action"><input value={destination} onChange={(event) => setDestination(event.target.value)} required /><button type="button" onClick={chooseDestination}><FolderOpen /></button></div></label><button className="secondary" disabled={Boolean(busy) || !data.backend.capabilities.streaming}>{busy === 'manual' ? <LoaderCircle className="spin" /> : <Terminal />}Install unlisted ID</button></form>
      </div>
      {detail}
    </div>
  </main>;
}

interface GameMenuActionsProps {
  game: Game; options?: GameLaunchOptions; busy: boolean;
  onBrowse: () => void; onSettings: () => void; onInstallVc: () => void; onRemove: () => void;
  onShortcut?: (destination: 'desktop' | 'applications' | 'steam') => void;
  onUpdate?: () => void; updateDisabled?: boolean; updateLabel?: string;
  onContent?: () => void; contentDisabled?: boolean;
}

export function GameMenuActions({ game, options, busy, onBrowse, onSettings, onInstallVc, onRemove, onShortcut, onUpdate, updateDisabled, updateLabel, onContent, contentDisabled }: GameMenuActionsProps) {
  return <>
    {onUpdate ? <button role="menuitem" disabled={busy || updateDisabled} onClick={onUpdate}><RefreshCw />{updateLabel ?? 'Check for updates'}</button> : null}
    <button role="menuitem" onClick={onBrowse}><FolderOpen />Browse game files</button>
    {onContent ? <button role="menuitem" disabled={busy || contentDisabled} onClick={onContent}><PackageCheck />Manage content</button> : null}
    <button role="menuitem" onClick={onSettings}><Settings2 />Game settings</button>
    <button role="menuitem" disabled={!onShortcut || game.installState !== 'ready'} onClick={() => onShortcut?.('desktop')}><Plus />Create desktop shortcut</button>
    <button role="menuitem" disabled={!onShortcut || game.installState !== 'ready'} onClick={() => onShortcut?.('applications')}><Plus />Add to applications menu</button>
    <button role="menuitem" disabled={!onShortcut || game.installState !== 'ready'} title="Add a shortcut with available artwork, including while Steam is running." onClick={() => onShortcut?.('steam')}><Plus />Add to Steam</button>
    <button role="menuitem" disabled={busy || game.installState !== 'ready' || !options?.vcInstall} title={options?.vcReason} onClick={onInstallVc}><Download />Install / update VC++</button>
    <button role="menuitem" className="danger" disabled={busy} onClick={onRemove}><Trash2 />Remove game…</button>
  </>;
}

export function GameContextMenu({ x, y, ...actions }: GameMenuActionsProps & { x: number; y: number }) {
  return <div className="game-context-menu" data-game-menu role="menu" style={{ left: x, top: y }} onClick={(event) => event.stopPropagation()}><GameMenuActions {...actions} /></div>;
}

interface AccountGamesProps {
  data: AppSnapshot; toast: (value: Toast) => void; selectedId?: string;
  select?: (game: Game, openDetails?: boolean) => void; menu?: (game: Game, x: number, y: number) => void;
  filters?: LibraryFilters; onFiltersChange?: (filters: LibraryFilters) => void;
}

export function LibraryPagination({ loading, hasMore, load, searching = false }: { loading: boolean; hasMore: boolean; load: () => void; searching?: boolean }) {
  if (searching) return <div className="library-pagination"><span className="library-loading" role="status"><LoaderCircle className="spin" />Searching all library games…</span></div>;
  if (!loading && !hasMore) return null;
  return <div className="library-pagination">
    {hasMore ? <button className="secondary" disabled={loading} onClick={load}>
      {loading ? <><LoaderCircle className="spin" />Loading games…</> : 'Load more games'}
    </button> : <span className="library-loading" role="status"><LoaderCircle className="spin" />Loading account games…</span>}
  </div>;
}

export function LibraryProductCard({ product, present, downloading, installing, canInstall, install }: {
  product: AccountLibraryPage['products'][number]; present: boolean; downloading: boolean; installing?: string; canInstall: boolean; install: (product: CatalogProduct) => void;
}) {
  const disabled = present || downloading || Boolean(installing) || !canInstall;
  const label = present ? 'Installed' : downloading ? 'In Install Queue' : installing === product.productId ? 'Preparing…' : 'Install';
  const card = useRef<HTMLElement>(null);
  useBrowserLayoutEffect(() => {
    if (!disabled && document.activeElement === card.current) card.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }, [disabled]);
  return <article ref={card} className="catalog-card" data-gamepad-card tabIndex={disabled ? 0 : -1} aria-label={disabled ? `${product.title}, ${label}. Action unavailable` : undefined}>
    <div className="catalog-card-main">{product.posterUrl ? <img src={product.posterUrl} alt={`${product.title} cover`} loading="lazy" /> : <div className="catalog-cover-placeholder"><Gamepad2 /></div>}<span className="catalog-support supported">PC</span><div><GameTitle title={product.title} /><small>{product.publisher ?? product.productId}</small><span>{product.access === 'owned' ? 'Owned' : product.gamePassTier ? gamePassTierLabels[product.gamePassTier] : 'Game Pass'}</span></div></div>
    <button className="catalog-card-install" disabled={disabled} onClick={() => install(product)}>{present ? <Check /> : <Download />}{label}</button>
  </article>;
}

/** Installed games first unless sorting by tier. Installed games only know their tier once their library page has loaded. */
/** Xbox-style pill row: one tap picks a filter, unlike a dropdown. */
export function FilterPills<T extends string>({ label, value, options, change }: { label: string; value: T; options: [T, string][]; change: (value: T) => void }) {
  return <div className="filter-pills" role="radiogroup" aria-label={label}>{options.map(([option, text]) =>
    <button key={option} type="button" role="radio" aria-checked={value === option} className={value === option ? 'active' : undefined} onClick={() => change(option)}>{text}</button>)}</div>;
}

/** `recentGamePass`: the official PC Game Pass "recently added" order (Store IDs, newest first). */
export function libraryRows(games: Game[], page: Pick<AccountLibraryPage, 'products' | 'accessByProductId'> | undefined, { kind, playState, sort, query }: LibraryFilters, myTier?: GamePassTier, recentGamePass?: readonly string[]) {
  const installed = new Set(games.flatMap(game => game.storeId?.toUpperCase() ?? []));
  const products = (page?.products ?? []).filter(product => !installed.has(product.productId) && !installed.has(product.installProductId ?? ''));
  const access = (game: Game) => game.storeId ? page?.accessByProductId[game.storeId.toUpperCase()] : undefined;
  const passTier = (game: Game) => {
    const id = game.storeId?.toUpperCase();
    return id ? page?.products.find(product => product.productId === id || product.installProductId === id)?.gamePassTier : undefined;
  };
  const rows = [
    ...games.filter(game => playState !== 'installable' && (kind === 'all' || access(game) === kind)).sort((a, b) => a.title.localeCompare(b.title))
      .map(game => { const tier = passTier(game); return { id: game.id, title: game.title, game, product: undefined, tier, access: access(game), rank: gamePassTierRank(access(game), tier) }; }),
    ...products.filter(() => playState !== 'installed').map(product => ({ id: product.productId, title: product.title, product, game: undefined, tier: product.gamePassTier, access: product.access, rank: gamePassTierRank(product.access, product.gamePassTier) })),
  ].filter(row => row.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  // A tier choice shows the Game Pass games that plan can play, cheapest tier first.
  const plan = sort === 'tier-mine' ? myTier : sort.startsWith('tier-') ? sort.slice(5) as GamePassTier : undefined;
  if (sort.startsWith('tier-')) {
    if (!plan) return rows;
    return rows.filter(row => planIncludes(plan, row.tier)).sort((a, b) => a.rank - b.rank || a.title.localeCompare(b.title));
  }
  if (sort === 'pass-tier') rows.sort((a, b) => a.rank - b.rank || a.title.localeCompare(b.title));
  // Game Pass games only, newest addition first; games no longer in the official list follow by title.
  if (sort === 'recent-gamepass') {
    const order = new Map((recentGamePass ?? []).map((id, index) => [id, index]));
    const position = (row: typeof rows[number]) => order.get((row.game?.storeId ?? row.product?.productId ?? '').toUpperCase())
      ?? order.get(row.product?.installProductId?.toUpperCase() ?? '') ?? Number.POSITIVE_INFINITY;
    return rows.filter(row => row.access === 'gamepass').sort((a, b) => (position(a) - position(b)) || a.title.localeCompare(b.title));
  }
  return rows;
}

export function AccountGames({ data, toast, selectedId, select, menu, filters, onFiltersChange }: AccountGamesProps) {
  const startPackageInstall = usePackageInstall();
  const [localFilters, setLocalFilters] = useState<LibraryFilters>(defaultLibraryFilters);
  const selectedFilters = filters ?? localFilters;
  const { kind, playState, sort, query } = selectedFilters;
  const updateFilters = (patch: Partial<LibraryFilters>) => (onFiltersChange ?? setLocalFilters)({ ...selectedFilters, ...patch });
  const setKind = (kind: LibraryFilters['kind']) => updateFilters({ kind });
  const setPlayState = (playState: LibraryFilters['playState']) => updateFilters({ playState });
  const setSort = (sort: LibraryFilters['sort']) => updateFilters({ sort });
  const [result, setResult] = useState<AccountLibraryPage>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [installing, setInstalling] = useState<string>();
  const [searchTerm, setSearchTerm] = useState('');
  useEffect(() => {
    if (!query.trim()) { setSearchTerm(''); return; }
    const timer = window.setTimeout(() => setSearchTerm(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);
  const identity = `${data.auth.stored}:${data.auth.username}:${data.auth.running}:${data.settings.market}:${data.backend.binaryPath}:${kind}`;
  const currentIdentity = useRef(identity);
  currentIdentity.current = identity;
  const [loadedIdentity, setLoadedIdentity] = useState(identity);
  const available = data.auth.stored === true && !data.auth.running && data.backend.capabilities.library;
  useEffect(() => {
    let cancelled = false;
    setResult(undefined); setLoadedIdentity(identity); setError(undefined);
    if (!available) { setBusy(false); return; }
    setBusy(true);
    window.launcher.getAccountLibrary(kind).then(value => { if (!cancelled) setResult(value); })
      .catch(error => { if (!cancelled) setError(errorMessage(error)); })
      .finally(() => { if (!cancelled) setBusy(false); });
    return () => { cancelled = true; };
  }, [identity, available]);
  // Never display the previous account's cards while the identity effect settles.
  const visible = loadedIdentity === identity ? result : undefined;
  // Installed games are already in the snapshot. Account searches must also
  // resolve every remaining licensed page before reporting no matches.
  const searching = available && playState !== 'installed' && Boolean(query.trim()) && !error && (busy || Boolean(visible?.cursor));
  useEffect(() => {
    if (!searching || busy || !visible?.cursor || searchTerm !== query.trim()) return;
    void load();
  }, [identity, searching, busy, visible?.cursor, searchTerm, query]);
  const installed = new Set(data.games.flatMap(game => game.storeId?.toUpperCase() ?? []));
  const queued = new Set(data.downloads.filter(task => ['running', 'queued', 'paused'].includes(task.status)).map(task => task.productId.toUpperCase()));
  const access = (game: Game) => game.storeId ? visible?.accessByProductId[game.storeId.toUpperCase()] : undefined;
  const myTier = data.auth.stored === true ? currentGamePassTier(data.auth.subscription) : undefined;
  // The official "recently added" order loads once, when that order is first chosen.
  const [recentGamePass, setRecentGamePass] = useState<string[]>();
  useEffect(() => {
    if (sort !== 'recent-gamepass' || recentGamePass) return;
    let active = true;
    window.launcher.getRecentGamePassOrder().then(ids => { if (active) setRecentGamePass(ids); },
      error => { if (active) toast({ kind: 'error', message: errorMessage(error) }); });
    return () => { active = false; };
  }, [sort, recentGamePass]);
  const rows = libraryRows(data.games, visible, selectedFilters, myTier, recentGamePass);
  async function load(refresh = false) {
    setBusy(true); setError(undefined);
    try {
      const next = await window.launcher.getAccountLibrary(kind, refresh ? undefined : visible?.cursor, refresh);
      if (currentIdentity.current !== identity) return;
      if (!refresh && visible?.cursor && next.cursor === visible.cursor) throw Error('Library pagination did not advance. Refresh the library to try again.');
      // This instance is remounted on identity changes, so pending callbacks
      // cannot publish another account's products into the active component.
      setResult(old => ({ ...next, products: refresh ? next.products : [...(old?.products ?? []), ...next.products.filter(p => !old?.products.some(old => old.productId === p.productId))] }));
    } catch (error) { if (currentIdentity.current === identity) setError(errorMessage(error)); }
    finally { if (currentIdentity.current === identity) setBusy(false); }
  }
  async function install(product: CatalogProduct) {
    setInstalling(product.productId);
    try {
      const folder = product.title.normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 80) || product.productId;
      if (!await startPackageInstall({ productId: product.installProductId ?? product.productId, title: product.title,
        destination: `${data.settings.installRoot.replace(/\/+$/, '')}/${folder}` })) return;
      toast({ kind: 'success', message: `${product.title} added to Install Queue.` });
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
    finally { setInstalling(undefined); }
  }
  return <section className="account-games">
    <div className="library-filters" data-gamepad-filters>
      <FilterPills label="Access" value={kind} change={setKind} options={[['all', 'All games'], ['owned', 'Owned'], ['gamepass', 'In Game Pass']]} />
      <FilterPills label="Play state" value={playState} change={setPlayState} options={[['all', 'All states'], ['installed', 'Installed'], ['installable', 'Ready to install']]} />
      <PillSelect label="Sort" value={sort === 'tier-mine' && !myTier ? 'installed-first' : sort} change={setSort}
        options={[['installed-first', 'Installed first'], ['pass-tier', 'Game Pass tier'], ['recent-gamepass', 'Recently added to Game Pass']]}
        groups={[{ label: 'Games in a Game Pass plan', options: [...(myTier ? [['tier-mine', `My plan (${gamePassTierLabels[myTier]})`] as [LibraryFilters['sort'], string]] : []), ...gamePassTiers.map(tier => [`tier-${tier}`, gamePassTierLabels[tier]] as [LibraryFilters['sort'], string])] }]} />
      <PillSearch className="filter-search" label="Search library" placeholder="Search your games" value={query} change={query => updateFilters({ query })} />
      <button className="secondary library-refresh" aria-label="Refresh library" title="Refresh library" disabled={!available || busy} onClick={() => load(true)}>{busy ? <LoaderCircle className="spin" /> : <RefreshCw />}</button>
    </div>
    <div className="account-games-results">
    {!available ? <p>{data.auth.stored !== true ? 'Sign in to load your account games. Installed games remain available.' : !data.backend.capabilities.library ? 'Update the Xodus backend to load account licenses.' : 'Wait for sign-in to finish.'}</p> : null}
      {error ? <div className="alert amber"><CircleAlert /><span>{error}</span><BackendLogButton toast={toast} /></div> : null}
      {visible?.skippedEntitlements ? <div className="alert amber"><CircleAlert /><span>Some license records could not be verified and were omitted. This list may be incomplete.</span><BackendLogButton toast={toast} /></div> : null}
      <div className="catalog-grid" data-gamepad-grid>{rows.map(row => {
        if (row.game) {
          const game = row.game;
          const license = access(game);
          return <div className={`library-card-wrap catalog-card ${selectedId === game.id ? 'selected' : ''}`} data-gamepad-card key={game.id} onContextMenu={event => { event.preventDefault(); menu?.(game, event.clientX, event.clientY); }}>
            <button className="library-card catalog-card-main" data-gamepad-auto-select="focus" data-gamepad-detail-target={game.id} onFocus={() => select?.(game, false)} onClick={() => select?.(game, true)} onKeyDown={event => { if (event.key === 'F10' && event.shiftKey) { event.preventDefault(); const rect = event.currentTarget.getBoundingClientRect(); menu?.(game, rect.left + 16, rect.top + 16); } }}><Cover game={game} /><div><GameTitle title={game.title} /><small>{game.publisher ?? 'Local installation'}</small><span>{license === 'owned' ? 'Owned' : license === 'gamepass' ? row.tier ? gamePassTierLabels[row.tier] : 'Game Pass' : 'Local installation'}</span></div></button>
            <span className="catalog-card-status" title={game.installMessage}>{game.installState === 'incomplete' ? <><CircleAlert />Incomplete</> : game.installState === 'imported' ? <><FolderOpen />Imported</> : <><Check />{data.gameUpdates?.[game.id]?.available ? 'Update available' : 'Installed'}</>}</span>
            <button className="library-card-menu-button" data-game-menu-trigger data-gamepad-skip aria-label={`Options for ${game.title}`} aria-haspopup="menu" title={`Options for ${game.title}`} onClick={event => { const rect = event.currentTarget.getBoundingClientRect(); menu?.(game, rect.right, rect.bottom); }}><MoreHorizontal /></button>
          </div>;
        }
        const product = row.product!;
        const present = installed.has(product.productId) || installed.has(product.installProductId ?? '');
        const downloading = queued.has(product.productId) || queued.has(product.installProductId ?? '');
        return <LibraryProductCard key={product.productId} product={product} present={present} downloading={downloading} installing={installing} canInstall={data.backend.capabilities.streaming} install={install} />;
      })}</div>
      {!busy && !searching && !error && !rows.length ? <p>{visible?.cursor && playState !== 'installed' ? 'No games match these filters in the loaded results. Load more to continue.' : 'No games match these filters.'}</p> : null}
      <div data-gamepad-library-footer><LibraryPagination loading={busy} hasMore={Boolean(visible?.cursor)} searching={searching} load={() => { void load(); }} />
      <p className="account-library-note">Only licensed games with a verified, supported PC package are listed. Add-ons and unsupported packages are excluded. Installation checks your license again.</p></div>
    </div>
  </section>;
}

function AccountGamesForUser(props: AccountGamesProps) {
  const { data } = props;
  return <AccountGames key={`${data.auth.username}:${data.auth.stored}:${data.auth.running}:${data.settings.market}:${data.backend.binaryPath}`} {...props} />;
}

export function ContentList({ plan, disabled, pending, install }: { plan: GameContentPlan; disabled: boolean; pending?: string; install: (id: string) => void }) {
  return <div className="content-list">{plan.items.length ? plan.items.map(item => <article key={item.productId}>
    <div><strong title={item.title}>{item.title}</strong><small>{item.access === 'owned' ? 'Owned' : item.access === 'gamepass' ? 'Game Pass' : 'License not verified'} · {item.status === 'installed' ? 'Installed' : item.status === 'available' ? 'Not installed' : item.status === 'unsupported' ? 'Unsupported package' : item.status === 'bundle' ? 'Bundle' : item.status === 'license-only' ? 'License only, nothing to download' : 'Unavailable'}</small>
      {item.downloadBytes ? <small>Download: {(item.downloadBytes / 1024 ** 2).toFixed(1)} MiB</small> : null}<small>{item.note}</small></div>
    <button className="secondary" disabled={disabled || Boolean(pending) || !item.access || !['available', 'installed'].includes(item.status)} onClick={() => install(item.productId)}><Download />{pending === item.productId ? 'Preparing…' : item.status === 'installed' ? 'Repair' : 'Install'}</button>
  </article>) : <p>No related content packages are declared by this game.</p>}</div>;
}

function GameContentDialog({ game, data, close, toast }: { game: Game; data: AppSnapshot; close: () => void; toast: (value: Toast) => void }) {
  const confirm = useConfirmation();
  const [plan, setPlan] = useState<GameContentPlan>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<string>();
  const [revision, setRevision] = useState(0);
  const queue = data.downloads.filter(task => task.kind === 'content' && task.gameId === game.id);
  const queueState = queue.map(task => task.id + ':' + task.status).join(',');
  const busy = data.downloads.some(task => ['running', 'paused', 'queued'].includes(task.status)) || Boolean(data.gameOperation && ['preparing', 'running', 'stopping'].includes(data.gameOperation.status));
  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError(undefined); setPlan(undefined);
    window.launcher.getGameContent(game.id).then(value => { if (!cancelled) setPlan(value); })
      .catch(error => { if (!cancelled) setError(errorMessage(error)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [game.id, data.auth.username, data.auth.stored, data.auth.running, data.backend.binaryPath, data.settings.market, revision, queueState]);
  async function install(id: string) {
    const item = plan?.items.find(item => item.productId === id);
    if (!item || !await confirm({ title: `${item.status === 'installed' ? 'Repair' : 'Install'} ${item.title}?`, message: 'This downloads licensed content into a separate managed folder. Close the game first.', confirmLabel: item.status === 'installed' ? 'Repair' : 'Install' })) return;
    setPending(id); setError(undefined);
    try { await window.launcher.installGameContent(game.id, id); toast({ kind: 'success', message: 'Content added to Install Queue.' }); }
    catch (error) { setError(errorMessage(error)); }
    finally { setPending(undefined); }
  }
  return <div className="dialog-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !pending) close(); }}><section className="game-dialog content-dialog" role="dialog" aria-modal="true" aria-label={`Content for ${game.title}`}>
    <h2>Manage content</h2><p>{game.title}</p><p>Only verified licensed PC content can be installed. Content stays separate from the base game. Restart the game after installation. Requires a runtime with Store content support.</p>
    {loading ? <p role="status"><LoaderCircle className="spin" />Checking account licenses and packages…</p> : null}
    {error ? <p role="alert" className="error-text">{error}</p> : null}
    {plan?.runtimeSupported === false ? <p className="error-text">Update the Nexus runtime in Settings before installing related content.</p> : null}
    {plan && !loading ? <ContentList plan={plan} disabled={busy || !data.backend.capabilities.streaming || plan.runtimeSupported === false} pending={pending} install={id => { void install(id); }} /> : null}
    {queue.some(task => ['running', 'paused', 'queued'].includes(task.status)) ? <p>Content download is in Install Queue. Pause, resume or cancel it there.</p> : null}
    <div className="dialog-actions"><button className="secondary" disabled={loading || Boolean(pending)} onClick={() => setRevision(value => value + 1)}><RefreshCw />Refresh</button><button className="secondary" disabled={Boolean(pending)} data-gamepad-cancel onClick={close}>Close</button></div>
  </section></div>;
}

/** FSR 1 through gamescope, for any game: on/off, internal resolution and sharpness. */
export function FsrFields({ value, change }: { value: FsrSettings; change: (value: FsrSettings) => void }) {
  const update = (patch: Partial<FsrSettings>) => change({ ...value, ...patch });
  const listed = fsrScales.some(([scale]) => scale === value.renderScale);
  const [custom, setCustom] = useState(!listed);
  return <>
    <label className="tool-checkbox"><input type="checkbox" checked={value.enabled} onChange={event => update({ enabled: event.target.checked })} /><span>FSR upscaling (any game)</span></label>
    <small>Runs the game in gamescope at a lower resolution and upscales it to your display with AMD FSR 1 and sharpening. Works on every game, even ones without their own upscaler, and on any GPU. Needs gamescope installed.</small>
    {value.enabled ? <div className="fsr4-options">
      <label>Internal resolution<select value={custom ? 'custom' : String(value.renderScale)} onChange={event => {
        const next = event.target.value;
        setCustom(next === 'custom');
        if (next !== 'custom') update({ renderScale: Number(next) });
      }}>{fsrScales.map(([scale, label]) => <option key={scale} value={scale}>{label}</option>)}<option value="custom">Custom…</option></select></label>
      {custom ? <label>Custom resolution (%)<input type="number" min={50} max={100} step={1} value={value.renderScale}
        onChange={event => update({ renderScale: Math.min(100, Math.max(50, Math.round(Number(event.target.value) || 77))) })} /></label> : null}
      <label>Sharpness<select value={value.sharpness} onChange={event => update({ sharpness: Number(event.target.value) })}>
        {[[0, 'Sharpest'], [2, 'Sharp (default)'], [5, 'Medium'], [10, 'Soft'], [20, 'Softest']].map(([level, label]) => <option key={level} value={level}>{label}</option>)}
        {[0, 2, 5, 10, 20].includes(value.sharpness) ? null : <option value={value.sharpness}>Level {value.sharpness}</option>}
      </select></label>
      <small>Internal resolution is what the game renders before FSR upscales it, as a share of your display's resolution. The game runs fullscreen in gamescope; the Kilohertz overlay stays at your display's size. Set the game itself to fullscreen or borderless at its highest resolution.</small>
    </div> : null}
  </>;
}

export function GameLaunchToolFields({ value, change, experimentalUwp = false }: { value: GameLaunchTools; change: (value: GameLaunchTools) => void; experimentalUwp?: boolean }) {
  const update = (patch: Partial<GameLaunchTools>) => change({ ...value, ...patch });
  return <fieldset className="game-launch-tools"><legend>Launch tools</legend>
    {experimentalUwp || value.experimentalUwp ? <>
      <label className="tool-checkbox"><input type="checkbox" checked={value.experimentalUwp === true} onChange={event => update({ experimentalUwp: event.target.checked })} /><span>Use Experimental UWP Mode (wine-pogue)</span></label>
      <small>{experimentalUwp ? 'Untested. Runs this game with wine-pogue instead of Xodus, in its own prefix. Avoid online play: it could get your account banned.' : 'Experimental UWP Mode is off in Settings, so this game runs with Xodus.'}</small>
    </> : null}
    <label className="tool-checkbox"><input type="checkbox" checked={value.dualSenseCompatibility === true} onChange={event => update({ dualSenseCompatibility: event.target.checked })} /><span>DualSense compatibility mode</span></label>
    <small>Try this if a standard DualSense controller is not detected. Disables its native HIDRAW input for this game only. Advanced haptics and adaptive triggers may be unavailable. Does not change Xbox controller settings.</small>
    <label className="tool-checkbox"><input type="checkbox" checked={value.mangoHud} onChange={event => update({ mangoHud: event.target.checked })} /><span>Enable MangoHud</span></label>
    <label className="tool-checkbox"><input type="checkbox" checked={value.gamescope} onChange={event => update({ gamescope: event.target.checked })} /><span>Run in gamescope</span></label>
    {value.gamescope ? <label>Gamescope options<input value={value.gamescopeArgs} maxLength={2048} placeholder="-W 1920 -H 1080 -f" onChange={event => update({ gamescopeArgs: event.target.value })} /><small>Only options. Nexus adds the game command. MangoHud with gamescope requires mangoapp.</small></label> : null}
    <FsrFields value={value.fsr ?? defaultFsr} change={fsr => update({ fsr })} />
    <label>Launch options<textarea rows={3} value={value.launchOptions} maxLength={2048} placeholder="PROTON_ENABLE_WAYLAND=1 gamemoderun %command% --launcher-skip" onChange={event => update({ launchOptions: event.target.value })} /><small>NAME=value and wrappers before %command%, game arguments after it. Quotes are supported, not shell expansion. Variables are passed to Wine; Proton-script-only options depend on runtime support.</small></label>
    <small>Tools must already be installed. Applies to this game and its shortcuts, not the launcher.</small>
  </fieldset>;
}

export function LibraryPage({ data, toast, filters, onFiltersChange, selection }: Pick<AccountGamesProps, 'data' | 'toast' | 'filters' | 'onFiltersChange'> & { selection?: { id: string } }) {
  const confirm = useConfirmation();
  const [selectedId, setSelectedId] = useState<string | undefined>(selection?.id);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number }>();
  const [dialogGame, setDialogGame] = useState<{ id: string; kind: 'settings' | 'remove' }>();
  const [editTitle, setEditTitle] = useState('');
  const [editLocale, setEditLocale] = useState('');
  const [editTools, setEditTools] = useState<GameLaunchTools>({ ...defaultLaunchTools });
  const [localeOptions, setLocaleOptions] = useState<string[]>([]);
  const [dialogBusy, setDialogBusy] = useState(false);
  const [diagnosticLog, setDiagnosticLog] = useState<{ log: DiagnosticLog; operationId: string }>();
  const [contentGameId, setContentGameId] = useState<string>();
  const [detailOpen, setDetailOpen] = useState(Boolean(selection));
  const pageRef = useRef<HTMLElement>(null);
  const savedScroll = useRef(0);
  const wasOpen = useRef(false);
  const selected = data.games.find((game) => game.id === selectedId) ?? data.games[0];
  function selectGame(game: Game, openDetails = false) {
    setSelectedId(game.id);
    if (openDetails) { savedScroll.current = pageRef.current?.closest('.page-scroll')?.scrollTop ?? 0; setDetailOpen(true); }
  }
  useBrowserLayoutEffect(() => {
    const scroll = pageRef.current?.closest('.page-scroll');
    if (detailOpen) {
      if (scroll) scroll.scrollTop = 0;
      pageRef.current?.querySelector<HTMLElement>('[data-gamepad-play]:not(:disabled),[data-gamepad-detail-back]')?.focus({ preventScroll: true });
    } else if (wasOpen.current) {
      if (scroll) scroll.scrollTop = savedScroll.current;
      [...pageRef.current?.querySelectorAll<HTMLElement>('[data-gamepad-detail-target]') ?? []].find(card => card.getAttribute('data-gamepad-detail-target') === selected?.id)?.focus({ preventScroll: true });
    }
    wasOpen.current = detailOpen;
  }, [detailOpen, selected?.id]);
  useEffect(() => { if (!selectedId && data.games[0]) setSelectedId(data.games[0].id); }, [data.games, selectedId]);
  useEffect(() => {
    if (!selection || !data.games.some(game => game.id === selection.id)) return;
    if (!detailOpen) savedScroll.current = pageRef.current?.closest('.page-scroll')?.scrollTop ?? 0;
    setSelectedId(selection.id);
    setMenu(undefined);
    setDetailOpen(true);
  }, [selection]);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(undefined);
    const outside = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest('[data-game-menu], [data-game-menu-trigger]')) close();
    };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    window.addEventListener('pointerdown', outside);
    window.addEventListener('scroll', close, true);
    window.addEventListener('keydown', escape);
    return () => { window.removeEventListener('pointerdown', outside); window.removeEventListener('scroll', close, true); window.removeEventListener('keydown', escape); };
  }, [menu]);

  function openMenu(game: Game, x: number, y: number) {
    setSelectedId(game.id);
    setMenu({ id: game.id, x: Math.max(8, Math.min(x, window.innerWidth - 230)), y: Math.max(8, Math.min(y, window.innerHeight - 380)) });
  }

  function openDialog(game: Game, kind: 'settings' | 'remove') {
    setMenu(undefined);
    setEditTitle(game.title);
    setEditLocale(game.locale ?? '');
    setEditTools({ ...defaultLaunchTools, ...game.launchTools });
    setLocaleOptions([]);
    if (kind === 'settings') void window.launcher.getGameLocales(game.id).then(setLocaleOptions).catch((error) => toast({ kind: 'error', message: errorMessage(error) }));
    setDialogGame({ id: game.id, kind });
  }

  async function saveGameSettings(event: FormEvent) {
    event.preventDefault();
    if (!dialogGame) return;
    setDialogBusy(true);
    try {
      await window.launcher.updateGame(dialogGame.id, { title: editTitle.trim(), locale: editLocale, launchTools: normalizeLaunchTools(editTools) });
      toast({ kind: 'success', message: 'Game settings saved.' });
      setDialogGame(undefined);
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
    finally { setDialogBusy(false); }
  }

  async function removeGame(mode: 'library' | 'delete-files') {
    if (!dialogGame) return;
    setDialogBusy(true);
    try {
      await window.launcher.removeGame(dialogGame.id, mode);
      setSelectedId(undefined);
      setDialogGame(undefined);
      toast({ kind: 'success', message: mode === 'library' ? 'Removed from library. Game files were kept.' : 'Game files permanently deleted.' });
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
    finally { setDialogBusy(false); }
  }

  async function importGame() {
    try {
      const game = await window.launcher.importGame();
      if (game) { setSelectedId(game.id); toast({ kind: 'success', message: `Imported ${game.title}.` }); }
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
  }

  async function play() {
    if (!selected) return;
    try { await window.launcher.launchGame(selected.id); }
    catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
  }

  async function stopGame() {
    try { await window.launcher.cancelGame(); }
    catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
  }

  async function installVc(game: Game) {
    try {
      await window.launcher.installGameVcRuntime(game.id);
      toast({ kind: 'success', message: 'Microsoft VC++ is ready in this game’s Proton prefix. Press Play.' });
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
  }

  async function updateInstalledGame(game = selected) {
    if (!game || !await confirm({ title: `Update ${game.title}?`, message: 'Xodus may replace changed game files in place. Do not run the game until the update finishes.', confirmLabel: 'Update game' })) return;
    try {
      await window.launcher.updateInstalledGame(game.id);
      toast({ kind: 'success', message: `Update started for ${game.title}. See Install Queue.` });
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
  }

  async function checkUpdates(id?: string) {
    try { await window.launcher.checkGameUpdates(id); }
    catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
  }
  async function openDiagnosticLog(id: string) {
    try { setDiagnosticLog({ log: await window.launcher.readDiagnosticLog(id), operationId: id }); }
    catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
  }

  const selectedOperation = selected && data.gameOperation?.gameId === selected.id ? data.gameOperation : undefined;
  const gameBusy = Boolean(selectedOperation && ['preparing', 'running', 'stopping'].includes(selectedOperation.status));
  const launchOptions = useGameLaunchOptions(selected, data);
  const menuGame = data.games.find((game) => game.id === menu?.id);
  const modalGame = data.games.find((game) => game.id === dialogGame?.id);
  const managementProps = (game: Game): GameMenuActionsProps => ({
    game, options: launchOptions, busy: gameBusy,
    onBrowse: () => { setMenu(undefined); void window.launcher.openPath(game.path).catch(error => toast({ kind: 'error', message: errorMessage(error) })); },
    onSettings: () => openDialog(game, 'settings'),
    onInstallVc: () => { setMenu(undefined); void installVc(game); },
    onRemove: () => openDialog(game, 'remove'),
    onShortcut: destination => {
      setMenu(undefined);
      void (destination === 'steam' ? window.launcher.addToSteam(game.id) : window.launcher.createGameShortcut(game.id, destination))
        .then(() => toast({ kind: 'success', message: destination === 'steam' ? 'Game added to Steam with available artwork.' : destination === 'desktop' ? 'Desktop shortcut created. Your desktop may ask you to allow launching it.' : 'Game added to applications menu.' }))
        .catch(error => toast({ kind: 'error', message: errorMessage(error) }));
    },
    onUpdate: () => { setMenu(undefined); if (data.gameUpdates?.[game.id]?.available) void updateInstalledGame(game); else void checkUpdates(game.id); },
    updateLabel: data.gameUpdates?.[game.id]?.checking ? 'Checking…' : data.gameUpdates?.[game.id]?.available ? 'Update game' : 'Check for updates',
    updateDisabled: Boolean(data.gameUpdates?.[game.id]?.checking || !game.storeId || game.installState !== 'ready' || !data.backend.capabilities.streaming || data.downloads.some(task => task.status === 'running')),
    onContent: () => { setMenu(undefined); setContentGameId(game.id); },
    contentDisabled: !game.storeId || data.auth.stored !== true || !data.backend.capabilities.library,
  });
  const selectedPanel = selected && detailOpen ? <GameDetails key={`${selected.id}:${data.auth.username}:${data.auth.stored}:${data.auth.running}:${data.backend.binaryPath}:${data.settings.market}`} game={selected} data={data} back={() => setDetailOpen(false)} play={<>
          <button className="primary" data-gamepad-play disabled={gameBusy || selected.installState !== 'ready' || !data.backend.capabilities.run || !(data.settings.winePath || data.runtime.winePath)} onClick={() => play()}>{gameBusy ? <LoaderCircle className="spin" /> : <Play fill="currentColor" />}{gameBusy ? 'Working…' : 'Play'}</button>
          {gameBusy && !(selectedOperation?.kind === 'prerequisite' && selectedOperation.status === 'running') ? <button className="secondary danger" onClick={stopGame}><X />Stop</button> : null}
        </>} manage={<GameMenuActions {...managementProps(selected)} />} technical={<dl><div><dt>Store ID</dt><dd>{selected.storeId ?? 'Not found'}</dd></div><div><dt>Executable</dt><dd>{selected.executable ?? 'Not found'}</dd></div><div><dt>Location</dt><dd>{selected.path}</dd></div></dl>} notices={<>
      {selected.installMessage ? <div className="alert amber"><CircleAlert /><span>{selected.installMessage}</span></div> : null}
      <div className="game-update-status">{data.gameUpdates?.[selected.id]?.available ? <p className="success-text">Update available · {selected.installedVersion ?? 'Installed version'} → {data.gameUpdates[selected.id].latestVersion}</p> : data.gameUpdates?.[selected.id]?.available === false ? <p>Up to date · {data.gameUpdates[selected.id].latestVersion}</p> : null}{data.gameUpdates?.[selected.id]?.error ? <p className="error-text">{data.gameUpdates[selected.id].error}</p> : null}</div>
      {selectedOperation ? <details key={selectedOperation.id} className={`game-operation ${selectedOperation.status}`}><summary><strong>{selectedOperation.kind === 'prerequisite' ? selectedOperation.status === 'failed' ? 'Prerequisite failed' : selectedOperation.status === 'complete' ? 'Prerequisite ready' : 'Installing prerequisite' : selectedOperation.status === 'failed' ? 'Launch failed' : selectedOperation.status === 'complete' ? 'Game exited' : 'Launching game'}</strong><span>{selectedOperation.phase}</span></summary>{selectedOperation.log.length > 0 ? <pre>{selectedOperation.log.slice(-12).join('\n')}</pre> : null}{selectedOperation.logPath ? <button className="secondary" onClick={() => openDiagnosticLog(selectedOperation.id)}><FolderOpen />Open diagnostic log</button> : null}</details> : null}
    </>} /> : null;
  return <main ref={pageRef} className={`page library-page${detailOpen && selected ? ' library-detail-open' : ''}`}>
    <div hidden={Boolean(detailOpen && selected)}>
    <header className="page-header" data-gamepad-library-header><div><h1>My Library</h1><p>Your owned games, Game Pass games and local installations.</p></div>
      <div className="button-row"><button className="secondary" disabled={data.auth.stored !== true || gameBusy || Object.values(data.gameUpdates ?? {}).some(update => update.checking)} onClick={() => checkUpdates()}><RefreshCw />Check game updates</button><button className="secondary" onClick={importGame}><Plus />Import game</button></div></header>
    <div className="library-layout">
      <AccountGamesForUser data={data} toast={toast} filters={filters} onFiltersChange={onFiltersChange} selectedId={selected?.id} select={selectGame} menu={openMenu} />
    </div>
    </div>
    {selectedPanel}
    {menu && menuGame ? <GameContextMenu x={menu.x} y={menu.y} {...managementProps(menuGame)} /> : null}
{diagnosticLog ? <DiagnosticDialog log={diagnosticLog.log} close={() => setDiagnosticLog(undefined)} revealFile={() => window.launcher.revealDiagnosticLog(diagnosticLog.operationId)} copyLog={() => window.launcher.copyDiagnosticLog(diagnosticLog.operationId)} /> : null}
    {contentGameId && data.games.find(game => game.id === contentGameId) ? <GameContentDialog key={`${contentGameId}:${data.auth.username}:${data.auth.stored}`} game={data.games.find(game => game.id === contentGameId)!} data={data} close={() => setContentGameId(undefined)} toast={toast} /> : null}
    {dialogGame && modalGame ? <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !dialogBusy) setDialogGame(undefined); }}><section className="game-dialog" role="dialog" aria-modal="true" aria-label={dialogGame.kind === 'remove' ? `Remove ${modalGame.title}` : `Settings for ${modalGame.title}`}>
      {dialogGame.kind === 'remove' ? <GameRemovalContents game={modalGame} busy={dialogBusy} close={() => setDialogGame(undefined)} remove={mode => { void removeGame(mode); }} /> : <form onSubmit={saveGameSettings}>
        <h2>Game settings</h2>
        <label>Display name<input required value={editTitle} onChange={(event) => setEditTitle(event.target.value)} /></label>
        <label>Game language<select value={editLocale} onChange={(event) => setEditLocale(event.target.value)}><option value="">System default</option>{localeOptions.map((locale) => <option key={locale} value={locale}>{locale}</option>)}{editLocale && !localeOptions.some((locale) => locale.toLowerCase() === editLocale.toLowerCase()) ? <option value={editLocale}>{editLocale}</option> : null}</select></label>
        <p>Available languages come from the game manifest. All games use the active Xodus Runtime.</p>
        <GameLaunchToolFields value={editTools} change={setEditTools} experimentalUwp={data.settings.experimentalUwp === true} />
        <div className="dialog-actions"><button type="button" className="secondary" disabled={dialogBusy} data-gamepad-cancel onClick={() => setDialogGame(undefined)}>Cancel</button><button className="primary" disabled={dialogBusy || !editTitle.trim()}><Check />Save</button></div>
      </form>}
    </section></div> : null}
  </main>;
}

export function DownloadsPage({ data, toast }: { data: AppSnapshot; toast: (value: Toast) => void }) {
  const startPackageInstall = usePackageInstall();
  const [expanded, setExpanded] = useState<string>();
  const [retrying, setRetrying] = useState<string>();
  const [cancelId, setCancelId] = useState<string>(), [cancelOptions, setCancelOptions] = useState<DownloadCancelOptions>();
  const [checkingCancel, setCheckingCancel] = useState(false), [cancelling, setCancelling] = useState(false), [cancelError, setCancelError] = useState<string>();
  const cancelTask = data.downloads.find(task => task.id === cancelId);
  useEffect(() => {
    if (!cancelId) return;
    let current = true; setCancelOptions(undefined); setCheckingCancel(true); setCancelError(undefined);
    void window.launcher.getDownloadCancelOptions(cancelId).then(options => { if (current) setCancelOptions(options); })
      .catch(() => { if (current) setCancelOptions({ deleteFilesAllowed: false, reason: 'File ownership could not be verified. You can still cancel and keep the files.' }); })
      .finally(() => { if (current) setCheckingCancel(false); });
    return () => { current = false; };
  }, [cancelId]);
  async function cancel(mode: 'keep' | 'delete-files') {
    if (!cancelId || cancelling) return;
    setCancelling(true); setCancelError(undefined);
    try { await window.launcher.cancelDownload(cancelId, mode); setCancelId(undefined); toast({ kind: 'success', message: mode === 'delete-files' ? 'Download cancelled. Downloaded files were deleted.' : 'Download cancelled. Files were kept.' }); }
    catch (error) { setCancelError(errorMessage(error)); }
    finally { setCancelling(false); }
  }
  async function pauseOrResume(task: AppSnapshot['downloads'][number]) {
    try {
      if (task.status === 'paused') await window.launcher.resumeDownload(task.id);
      else await window.launcher.pauseDownload(task.id);
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
  }
  async function remove(id: string) {
    try { await window.launcher.removeDownload(id); if (expanded === id) setExpanded(undefined); }
    catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
  }
  async function clearFinished() {
    try { await window.launcher.clearFinishedDownloads(); setExpanded(undefined); toast({ kind: 'success', message: 'Finished queue entries cleared. Game files were kept.' }); }
    catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
  }
  async function retry(task: AppSnapshot['downloads'][number]) {
    setRetrying(task.id);
    try {
      if (task.kind === 'update' && task.gameId) await window.launcher.updateInstalledGame(task.gameId);
      else if (task.kind === 'content') {
        if (!task.gameId) throw Error('This content download has no parent game.');
        await window.launcher.installGameContent(task.gameId, task.productId);
      }
      else if (!await startPackageInstall({ productId: task.productId, title: task.title, destination: task.destination })) return;
      toast({ kind: 'success', message: `Retrying ${task.title} with Xodus.` });
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
    finally { setRetrying(undefined); }
  }

  const size = (bytes: number) => bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GiB` : bytes >= 1024 ** 2 ? `${(bytes / 1024 ** 2).toFixed(1)} MiB` : `${Math.round(bytes / 1024)} KiB`;
  const finishedCount = data.downloads.filter((task) => !['running', 'paused', 'queued'].includes(task.status)).length;
  const ordered = [
    ...data.downloads.filter(task => task.status === 'running' || task.status === 'paused'),
    ...data.downloads.filter(task => task.status === 'queued').reverse(),
    ...data.downloads.filter(task => !['running', 'paused', 'queued'].includes(task.status)),
  ];
  return <main className="page downloads-page">
    <header className="page-header"><div><h1>Install Queue</h1></div>{finishedCount ? <button className="secondary" disabled={data.downloads.some(task => task.cancelling)} onClick={clearFinished}><Trash2 />Clear finished</button> : null}</header>
    {data.downloadProgressSupported === false ? <div className="alert amber"><CircleAlert /><span>Update the Nexus backend in Settings for numeric download progress and Pause/Resume. Downloads still work with an older backend.</span></div> : null}
    {data.downloads.length === 0 ? <div className="empty-state"><div><Download /></div><h2>Nothing in the queue</h2><p>Installations started from Store will appear here.</p></div> : <div className="download-list">{ordered.map((task) => {
      const running = task.status === 'running'; const paused = task.status === 'paused'; const queued = task.status === 'queued'; const active = running || paused || queued; const failed = task.status === 'failed';
      return <article className={`download-item ${task.status}`} key={task.id}>
        <div className="download-status">{task.coverUrl ? <img className="download-cover" src={task.coverUrl} alt={`${task.title} artwork`} /> : running ? <LoaderCircle className="spin" /> : queued ? <Clock3 /> : paused ? <Pause /> : failed ? <CircleAlert /> : task.status === 'complete' ? <PackageCheck /> : <X />}{task.coverUrl && (running || failed) ? <span className={`download-badge ${failed ? 'failed' : ''}`}>{running ? <LoaderCircle className="spin" /> : <CircleAlert />}</span> : null}</div>
        <div className="download-main"><div className="download-heading"><div><h3>{task.kind === 'update' ? `Update · ${task.title}` : task.title}</h3><span>{task.productId} · {task.destination}</span></div><strong>{task.progress === null ? (running ? 'Active' : task.status) : `${Math.round(task.progress)}%`}</strong></div><div className={`progress-track ${task.progress === null && running ? 'indeterminate' : ''}`}><i style={task.progress !== null ? { width: `${task.progress}%` } : undefined} /></div><p className={failed ? 'error-text' : ''}>{task.error ?? task.phase}{task.totalBytes ? ` · ${size(task.downloadedBytes ?? 0)} / ${size(task.totalBytes)}` : ''}{task.transferRate ? ` · ${task.transferRate}` : ''}{running && estimateTimeRemaining(task.transferRate, task.downloadedBytes, task.totalBytes) ? ` · ${estimateTimeRemaining(task.transferRate, task.downloadedBytes, task.totalBytes)}` : ''}</p>{expanded === task.id ? <pre className="task-log">{task.log.length ? task.log.join('\n') : 'Xodus has not emitted text output yet.'}</pre> : null}</div>
        <div className="download-actions">{active ? <>{!queued ? <button disabled={task.cancelling || !task.canPause || task.controlPending} onClick={() => pauseOrResume(task)} title={paused ? 'Resume download' : task.canPause ? 'Pause download' : 'Pause is available while downloading game files'}>{task.controlPending ? <LoaderCircle className="spin" /> : paused ? <Play /> : <Pause />}</button> : null}<button disabled={task.cancelling} onClick={() => setCancelId(task.id)} title="Cancel download">{task.cancelling ? <LoaderCircle className="spin" /> : <X />}</button></> : null}{failed || task.status === 'cancelled' ? <button disabled={task.cancelling || Boolean(retrying) || (task.kind === 'update' || task.kind === 'content') && data.downloads.some((entry) => ['running', 'paused', 'queued'].includes(entry.status))} onClick={() => retry(task)} title="Retry installation"><RefreshCw className={retrying === task.id ? 'spin' : ''} /></button> : null}<button onClick={() => setExpanded(expanded === task.id ? undefined : task.id)} title="Show log"><Terminal /></button><button onClick={() => window.launcher.openPath(task.destination)} title="Open folder"><FolderOpen /></button>{!active ? <button disabled={task.cancelling} onClick={() => remove(task.id)} title="Remove from queue"><Trash2 /></button> : null}</div>
      </article>;
    })}</div>}
    {cancelTask ? <DownloadCancelDialog task={cancelTask} options={cancelOptions} loading={checkingCancel} busy={cancelling || Boolean(cancelTask.cancelling)} error={cancelError} close={() => setCancelId(undefined)} choose={mode => { void cancel(mode); }} /> : null}
  </main>;
}

function ToggleStatus({ ok, label }: { ok: boolean; label: string }) {
  return <span className={`dependency ${ok ? 'ok' : ''}`}>{ok ? <Check /> : <X />}{label}</span>;
}

export type SettingsSection = 'general' | 'account' | 'appearance' | 'overlay' | 'downloads' | 'runtime' | 'backend' | 'advanced';
const settingsSections: { id: SettingsSection; label: string; description: string; icon: ReactNode }[] = [
  { id: 'general', label: 'General', description: 'Nexus K version, updates and Steam shortcut.', icon: <Rocket /> },
  { id: 'account', label: 'Account', description: 'Your Microsoft account and where its sign-in is stored.', icon: <CircleUserRound /> },
  { id: 'appearance', label: 'Appearance', description: 'Theme, accent color, background and layout. Saved on this device.', icon: <Palette /> },
  { id: 'overlay', label: 'Kilohertz overlay', description: 'The in-game overlay and its shortcut.', icon: <Layers /> },
  { id: 'downloads', label: 'Downloads & storage', description: 'Download speed and where games are installed.', icon: <HardDrive /> },
  { id: 'runtime', label: 'Runtime', description: 'The Wine runtime your games run with.', icon: <Gamepad2 /> },
  { id: 'backend', label: 'Backend', description: 'The Xodus backend that signs in, downloads and launches games.', icon: <Terminal /> },
  { id: 'advanced', label: 'Advanced', description: 'Logging and technical details for troubleshooting.', icon: <Settings2 /> },
];
/** The Settings section shown next; kept while the launcher runs. */
let settingsSection: SettingsSection = 'general';
const settingsSectionEvent = 'nexus-settings-section';
/** Shows a section of Settings: call it before going to the Settings page. */
export function showSettingsSection(section: SettingsSection) {
  settingsSection = section;
  window.dispatchEvent(new CustomEvent(settingsSectionEvent, { detail: section }));
}
function SettingsPane({ id, active, children }: { id: SettingsSection; active: SettingsSection; children: ReactNode }) {
  const item = settingsSections.find(entry => entry.id === id)!;
  return <div className="settings-pane" id={`settings-pane-${id}`} aria-label={item.label} hidden={active !== id}>
    <header className="settings-pane-header"><h2>{item.label}</h2><p>{item.description}</p></header>
    {children}
  </div>;
}

export function SettingsPage({ data, toast }: { data: AppSnapshot; toast: (value: Toast) => void }) {
  const confirm = useConfirmation();
  const [form, setForm] = useState<Settings>(data.settings);
  const [busy, setBusy] = useState<string>();
  const [logs, setLogs] = useState<string[]>([]);
  const [runtimeLogs, setRuntimeLogs] = useState<string[]>([]);
  useEffect(() => setForm(data.settings), [data.settings]);
  useEffect(() => window.launcher.onOperationLog(({ scope, line }) => {
    if (scope === 'backend') setLogs((items) => [...items.slice(-199), line]);
    if (scope === 'runtime') setRuntimeLogs((items) => [...items.slice(-199), line]);
  }), []);

  async function invoke(name: string, fn: () => Promise<unknown>, success?: string) {
    setBusy(name);
    try { await fn(); if (success) toast({ kind: 'success', message: success }); }
    catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
    finally { setBusy(undefined); }
  }

  async function pick(kind: 'install' | 'backend' | 'runtime' | 'wine') {
    let selected: string | null;
    try {
      selected = kind === 'wine'
        ? await window.launcher.chooseFile(form.winePath)
        : await window.launcher.chooseDirectory(kind === 'install' ? form.installRoot : kind === 'backend' ? form.externalXodusRoot : form.runtimeRoot);
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); return; }
    if (selected) setForm((current) => ({ ...current, [kind === 'install' ? 'installRoot' : kind === 'backend' ? 'externalXodusRoot' : kind === 'runtime' ? 'runtimeRoot' : 'winePath']: selected }));
  }

  const caps = data.backend.capabilities;
  const runtimeInfo = runtimeDisplay(data.runtime);
  const [section, setSection] = useState<SettingsSection>(settingsSection);
  useEffect(() => {
    const listener = (event: Event) => setSection((event as CustomEvent<SettingsSection>).detail);
    window.addEventListener(settingsSectionEvent, listener);
    return () => window.removeEventListener(settingsSectionEvent, listener);
  }, []);
  const choose = (next: SettingsSection) => { settingsSection = next; setSection(next); };
  // A dot on a section that needs attention: ['update' | 'warn', what it is].
  const alerts: Partial<Record<SettingsSection, [string, string]>> = {
    ...(data.launcherUpdate?.restartRequired ? { general: ['update', 'Restart to finish the update'] } : data.launcherUpdate?.latestVersion ? { general: ['update', 'Update available'] } : {}),
    ...(data.auth.stored === false ? { account: ['warn', 'Not signed in'] } : {}),
    ...(!data.runtime.installed ? { runtime: ['warn', 'No runtime selected'] } : nexusRuntimeUpdateAvailable(data.runtime) ? { runtime: ['update', 'Update available'] } : {}),
    ...(!data.backend.available ? { backend: ['warn', 'Backend not installed'] } : data.backend.releaseAvailable && data.backend.updateAvailable ? { backend: ['update', 'Update available'] } : {}),
  };
  return <main className="page settings-page">
    <header className="page-header"><div><h1>Settings</h1></div></header>
    <div className="settings-layout">
      <nav className="settings-nav" aria-label="Settings sections">
        {settingsSections.map(item => { const alert = alerts[item.id]; return <button key={item.id} aria-current={section === item.id ? 'page' : undefined} aria-controls={`settings-pane-${item.id}`} onClick={() => choose(item.id)}>
          {item.icon}<span>{item.label}</span>{alert ? <i className={`settings-nav-dot ${alert[0]}`} title={alert[1]} aria-label={alert[1]} /> : null}</button>; })}
      </nav>
      <div className="settings-panes">
      <SettingsPane id="general" active={section}>
        <section className="settings-card compact launcher-card">
          {data.launcherUpdate?.phase ? <p>{data.launcherUpdate.phase}</p> : null}
          {data.launcherUpdate?.updating ? <div className="progress-track"><i style={{ width: `${data.launcherUpdate.progress ?? 0}%` }} /></div> : null}
          {data.launcherUpdate?.error ? <div className="alert amber"><CircleAlert /><span>{data.launcherUpdate.error}</span></div> : null}
          <div className="settings-heading"><div className="settings-icon"><Rocket /></div><div><span className="overline">XODUS NEXUS K</span><h2>{data.launcherUpdate?.currentVersion ?? 'Development build'}</h2><p>{data.launcherUpdate?.latestVersion ? `Version ${data.launcherUpdate.latestVersion} is available.` : 'Check GitHub for launcher updates.'}</p></div></div>
          <div className="button-row">
            {data.launcherUpdate?.latestVersion && data.launcherUpdate.canInstall && !data.launcherUpdate.restartRequired ? <button className="primary" disabled={data.launcherUpdate.updating || Boolean(busy)} onClick={async () => { if (await confirm({ title: 'Install launcher update?', message: 'The current version is kept so you can restore it. Games and downloads must be stopped first.', confirmLabel: 'Install update' })) void invoke('launcher-install', () => window.launcher.installLauncherUpdate()); }}><ArrowDownToLine />{data.launcherUpdate.updating ? 'Updating…' : 'Install launcher update'}</button> : null}
            {data.launcherUpdate?.releaseUrl && !data.launcherUpdate.canInstall ? <a className="primary" href={data.launcherUpdate.releaseUrl} target="_blank" rel="noreferrer"><ArrowDownToLine />Download update</a> : null}
            {data.launcherUpdate?.restartRequired ? <button className="primary" onClick={() => invoke('launcher-restart', () => window.launcher.restartLauncher())}><RefreshCw />Restart launcher</button> : null}
            {data.launcherUpdate?.canRollback ? <button className="secondary" disabled={data.launcherUpdate.updating || Boolean(busy)} onClick={async () => { if (await confirm({ title: 'Restore previous launcher?', message: 'Your settings and games will not change.', confirmLabel: 'Restore launcher' })) void invoke('launcher-rollback', () => window.launcher.rollbackLauncherUpdate()); }}>Restore previous launcher</button> : null}
            <button className="secondary" disabled={data.launcherUpdate?.checking || data.launcherUpdate?.updating || data.launcherUpdate?.restartRequired} onClick={() => invoke('update-check', () => window.launcher.checkLauncherUpdate(), 'Update check finished.')}>{data.launcherUpdate?.checking ? <LoaderCircle className="spin" /> : <RefreshCw />}Check for updates</button>
            <button className="secondary" disabled={Boolean(busy)} title="Add Nexus K with artwork, including while Steam is running." onClick={() => invoke('steam-launcher', () => window.launcher.addToSteam(), 'Nexus K added to Steam.')}><Plus />Add Nexus K to Steam</button>
          </div>
        </section>
      </SettingsPane>
      <SettingsPane id="account" active={section}>
        <section className="settings-card account-card">
          <div className="settings-heading"><AccountAvatar auth={data.auth} large /><div><span className="overline">MICROSOFT ACCOUNT</span><h2>{data.auth.gamertag ?? data.auth.username ?? (data.auth.stored === false ? 'Not signed in' : 'Account status unavailable')}</h2><p>{data.auth.stored === true ? 'Credentials stored by Xodus' : 'Authentication uses the original Xodus webview'}</p></div><span className={`status-label ${data.auth.stored === true ? 'ready' : data.auth.stored === false ? 'off' : 'unknown'}`}><StatusDot tone={data.auth.stored === true ? 'green' : data.auth.stored === false ? 'red' : 'amber'} />{data.auth.stored === true ? 'STORED' : data.auth.stored === false ? 'SIGNED OUT' : 'UNKNOWN'}</span></div>
          <div className="account-note"><CircleAlert /><span>{data.auth.note}</span></div>
          {data.settings.credentialStore === 'portable' ? null : <KeyringSetup compact disabled={data.auth.running} />}
          <div className="button-row"><button className="primary" disabled={!caps.login || data.auth.running} onClick={() => invoke('login', () => window.launcher.login(), 'Xodus sign-in completed.')}>{data.auth.running ? <LoaderCircle className="spin" /> : <LogIn />}{data.auth.stored ? 'Sign in again' : 'Sign in with Xodus'}</button><button className="secondary" disabled={!caps.logout || data.auth.running || data.auth.stored === false} title={caps.logoutDevice ? 'Signs out every account. This PC stays registered with Microsoft.' : undefined} onClick={() => invoke('logout', () => window.launcher.logout(), 'Stored Xodus user credentials were removed.')}>Sign out</button><button className="secondary" disabled={!caps.account || data.auth.running} onClick={() => invoke('account', () => window.launcher.refreshAccount())}><RefreshCw />Refresh status</button></div>
          <PasskeySignInNotice />
          <AccountOptions data={data} invoke={invoke} />
        </section>
      </SettingsPane>
      <SettingsPane id="appearance" active={section}>
        <AppearanceSettings />
      </SettingsPane>
      <SettingsPane id="overlay" active={section}>
        <OverlaySettings settings={data.settings} saveSettings={patch => invoke('overlay-shortcut', () => window.launcher.updateSettings(patch), 'Overlay shortcut saved.')} />
      </SettingsPane>
      <SettingsPane id="downloads" active={section}>
        <div className="settings-storage">
          <section className="settings-card compact">
            <div className="settings-heading"><div className="settings-icon"><Download /></div><div><h2>Downloads</h2><p>Limit the combined game download speed across all parallel streams.</p></div></div>
            <div className="form-grid"><label>Download speed limit (MiB/s)<input type="number" min="0" max="1024" step="0.1" value={form.downloadLimitMiB ?? 0} onChange={event => setForm({...form, downloadLimitMiB:Number(event.target.value)})} /></label></div>
            <div className="save-row"><span>0 = unlimited. Applies to active and future game downloads.</span><button className="primary" disabled={Boolean(busy) || Boolean((form.downloadLimitMiB ?? 0) > 0 && !data.backend.capabilities.streamingBandwidthLimit)} onClick={() => invoke('save-bandwidth', () => window.launcher.updateSettings({downloadLimitMiB:form.downloadLimitMiB ?? 0}), 'Download speed limit saved.')}>{busy === 'save-bandwidth' ? <LoaderCircle className="spin" /> : <Check />}Save download limit</button></div>
          </section>
          <section className="settings-card compact"><div className="settings-heading"><div className="settings-icon"><HardDrive /></div><div><h2>Storage and launch paths</h2><p>The external Xodus checkout is never modified.</p></div></div><div className="form-grid"><label>Default game location<div className="input-action"><input value={form.installRoot} onChange={(event) => setForm({ ...form, installRoot: event.target.value })} /><button onClick={() => pick('install')}><FolderOpen /></button></div></label><label>Market<input value={form.market} onChange={(event) => setForm({ ...form, market: event.target.value })} /></label><label>Parallel streams<input type="number" min="1" max="16" value={form.parallelDownloads} onChange={(event) => setForm({ ...form, parallelDownloads: Number(event.target.value) })} /></label><label>External Xodus source<div className="input-action"><input value={form.externalXodusRoot} onChange={(event) => setForm({ ...form, externalXodusRoot: event.target.value })} /><button onClick={() => pick('backend')}><FolderOpen /></button></div></label><label>Versioned runtime directory<div className="input-action"><input value={form.runtimeRoot} onChange={(event) => setForm({ ...form, runtimeRoot: event.target.value })} /><button onClick={() => pick('runtime')}><FolderOpen /></button></div></label><label>Wine / Xodus Proton binary<div className="input-action"><input value={form.winePath} onChange={(event) => setForm({ ...form, winePath: event.target.value })} placeholder="Selected automatically by the runtime manager" /><button onClick={() => pick('wine')}><FolderOpen /></button></div></label></div><div className="save-row"><span>Settings are stored locally in Electron userData.</span><button className="primary" disabled={busy === 'save'} onClick={() => invoke('save', () => window.launcher.updateSettings(form), 'Settings saved.')}>{busy === 'save' ? <LoaderCircle className="spin" /> : <Check />}Save</button></div></section>
        </div>
      </SettingsPane>
      <SettingsPane id="runtime" active={section}>
        <section className="settings-card">
          <div className="settings-heading"><div className="settings-icon"><Gamepad2 /></div><div><h2>Nexus runtime</h2><p>{data.runtime.installed ? `Active: ${runtimeInfo.title} · ${runtimeInfo.version}` : 'No runtime selected'}</p></div><span className={`status-label ${data.runtime.installed && runtimeInfo.source === 'Nexus runtime' ? 'ready' : 'unknown'}`}><StatusDot tone={data.runtime.installed && runtimeInfo.source === 'Nexus runtime' ? 'green' : 'amber'} />{!data.runtime.installed ? 'MISSING' : runtimeInfo.source === 'Nexus runtime' ? 'READY' : 'OTHER RUNTIME'}</span></div>
          <div className="runtime-channel" role="radiogroup" aria-label="Runtime channel">
            {([['stable', 'Stable', 'The tested Nexus runtime release.'], ['experimental', 'Experimental', 'The newest runtime build: the latest Wine, DXVK and other tools, plus fixes that aren\u2019t in the main release yet. Untested with Nexus K; games may break. Switch back to Stable any time.']] as const).map(([channel, label, note]) =>
              <label key={channel} className={`runtime-channel-option ${(data.settings.runtimeChannel ?? 'stable') === channel ? 'active' : ''}`}>
                <input type="radio" name="runtime-channel" value={channel} checked={(data.settings.runtimeChannel ?? 'stable') === channel} disabled={Boolean(busy) || data.runtime.updating}
                  onChange={() => invoke('runtime-channel', () => window.launcher.setRuntimeChannel(channel), channel === 'experimental' ? 'Experimental runtime channel selected. Install it below.' : 'Stable runtime channel selected.')} />
                <span><strong>{label}</strong><small>{note}</small></span>
              </label>)}
          </div>
          {data.runtime.nexusError ? <div className="alert amber"><CircleAlert /><span>{data.runtime.nexusError}</span></div> : null}
          {data.runtime.error ? <div className="alert amber"><CircleAlert /><span>{data.runtime.error}</span></div> : null}{data.runtime.phase ? <div className="runtime-phase"><LoaderCircle className={data.runtime.updating ? 'spin' : ''} /><span>{data.runtime.phase}</span></div> : null}
          <div className="button-row end">
            <button className="secondary" disabled={Boolean(busy) || data.runtime.nexusChecking} onClick={() => invoke('runtime-check', () => window.launcher.checkNexusRuntime())}>{busy === 'runtime-check' || data.runtime.nexusChecking ? <LoaderCircle className="spin" /> : <RefreshCw />}Check for updates</button>
            {nexusRuntimeUpdateAvailable(data.runtime) ? <button className="primary" disabled={Boolean(busy) || data.runtime.updating} onClick={() => invoke('runtime-install-nexus', () => window.launcher.installNexusRuntime(), 'Nexus runtime was verified, installed, and selected.')}>{busy === 'runtime-install-nexus' || data.runtime.updating ? <LoaderCircle className="spin" /> : <ArrowDownToLine />}Install {data.runtime.channel === 'experimental' ? 'experimental' : 'Nexus'} runtime{data.runtime.nexusVersion ? ` ${data.runtime.nexusVersion.replace(/^runtime-/, '')}` : ''}</button> : null}
          </div>
          {data.runtime.updating || runtimeLogs.length > 0 ? <pre className="build-log">{runtimeLogs.join('\n') || 'Waiting for output…'}</pre> : null}
        </section>
        <ExperimentalUwpSettings settings={data.settings} refresh={() => undefined} />
      </SettingsPane>
      <SettingsPane id="backend" active={section}>
        <section className="settings-card">
          <div className="settings-heading"><div className="settings-icon"><Terminal /></div><div><h2>Xodus backend</h2><p>{data.backend.version ? `Nexus backend ${data.backend.version}` : data.backend.available ? `Backend CLI ${data.backend.capabilities.version ?? 'unknown version'}` : 'Install the prebuilt Nexus backend'}</p></div><span className={`status-label ${data.backend.available ? 'ready' : 'off'}`}><StatusDot tone={data.backend.available ? 'green' : 'red'} />{data.backend.available ? 'VALIDATED' : 'OFFLINE'}</span></div>
          {data.backend.blockReason ? <div className="alert amber"><CircleAlert /><span>{data.backend.blockReason}</span></div> : null}
          {data.backend.phase ? <p className="runtime-phase">{data.backend.phase}</p> : null}
          <div className="backend-diagnostic-action"><BackendLogButton toast={toast} /><p className="fine-print">Local operation results and safe error codes. No passwords, tokens or account contents are recorded.</p></div>
          <div className="button-row end"><button className="secondary" disabled={Boolean(busy) || data.backend.checking || data.backend.updating} onClick={() => invoke('backend-check', () => window.launcher.checkBackendUpdate())}>{busy === 'backend-check' || data.backend.checking ? <LoaderCircle className="spin" /> : <RefreshCw />}Check for updates</button>{data.backend.releaseAvailable && data.backend.updateAvailable ? <button className="primary" disabled={Boolean(busy) || data.backend.updating || data.backend.checking} onClick={() => invoke('backend-update', () => window.launcher.updateBackend(), 'The Nexus backend was verified, installed and activated.')}>{busy === 'backend-update' || data.backend.updating ? <LoaderCircle className="spin" /> : <ArrowDownToLine />}{data.backend.available ? 'Update backend' : 'Install backend'}</button> : null}</div>
        </section>
      </SettingsPane>
      <SettingsPane id="advanced" active={section}>
        <section className="settings-card advanced-card">
          <div className="diagnostics-content">
            <section><h3>Game logging</h3><div className="toggle-row"><label className="toggle"><input type="checkbox" checked={form.verboseLogs} onChange={(event) => setForm({ ...form, verboseLogs: event.target.checked })} /><span>Verbose game logs</span></label><p>Writes full Wine, vkd3d-proton and Xodus diagnostics to the per-game log file and stops coalescing repeated lines. Slower and much larger logs; use temporarily when diagnosing a crash.</p></div><div className="button-row"><button className="secondary" disabled={Boolean(busy)} onClick={() => invoke('save-diagnostics', () => window.launcher.updateSettings({ verboseLogs: form.verboseLogs }), 'Logging settings saved.')}>Save diagnostics</button></div></section>
            <section><h3>Backend details</h3><p className="diagnostic-path mono">{data.backend.binaryPath ?? 'No backend selected'}</p><div className="meta-grid"><div><span>SOURCE</span><strong>{data.backend.source === 'external' ? 'External installation · read-only' : data.backend.delivery === 'release' ? 'Nexus GitHub Release' : data.backend.source === 'managed' ? 'Local versioned build' : '—'}</strong></div><div><span>COMMIT</span><strong className="mono">{data.backend.commit?.slice(0, 12) ?? '—'}</strong></div></div><div className="button-row"><button className="secondary" disabled={Boolean(busy) || data.backend.updating || data.backend.checking} onClick={() => invoke('backend-rebuild', () => window.launcher.rebuildBackend(), 'Pinned backend source was built and activated.')}><GitBranch />Build backend from source</button></div>{data.backend.updating || logs.length > 0 ? <pre className="build-log">{logs.join('\n') || 'Waiting for backend output…'}</pre> : null}</section>
            <section><h3>Runtime details</h3><p className="diagnostic-path mono">{data.runtime.winePath ?? 'No runtime selected'}</p><div className="meta-grid"><div><span>SOURCE</span><strong>{runtimeInfo.source}</strong></div><div><span>BUILD</span><strong className="mono">{data.runtime.commit ?? '—'}</strong></div></div></section>
            <section><h3>Build dependencies</h3><div className="dependency-grid"><ToggleStatus ok={data.backend.prerequisites.git} label="Git" /><ToggleStatus ok={data.backend.prerequisites.cargo} label="Cargo" /><ToggleStatus ok={data.backend.prerequisites.rustc} label="Rust 1.100" /><ToggleStatus ok={data.backend.prerequisites.protoc} label="protoc" /></div><p className="fine-print">Building Xodus also requires a C/C++ toolchain, CMake, OpenSSL 3 and D-Bus development packages.</p></section>
          </div>
        </section>
      </SettingsPane>
      </div>
    </div>
  </main>;
}

function backendSetupHint(backend: AppSnapshot['backend']): string {
  if (backend.checking) return 'Checking for the Xodus backend…';
  if (backend.updating) return backend.phase ? `Installing the Xodus backend… ${backend.phase}` : 'Installing the Xodus backend…';
  if (backend.blockReason) return backend.blockReason;
  return 'Sign-in unlocks once the Xodus backend is installed.';
}

function PasskeySignInNotice() {
  return <p className="passkey-sign-in-notice">Passkey sign-in requires Google Chrome installed on this computer. Other browsers are not supported. If Microsoft sign-in gets stuck, choose Continue in browser in the sign-in window.</p>;
}

export function FirstRunWizard({ data, toast }: { data: AppSnapshot; toast: (value: Toast) => void }) {
  const [installRoot, setInstallRoot] = useState(data.settings.installRoot);
  const [saving, setSaving] = useState(false);
  const [signingIn, setSigningIn] = useState(false);

  async function browse() {
    try {
      const picked = await window.launcher.chooseDirectory(installRoot);
      if (picked) setInstallRoot(picked);
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
  }
  async function signIn() {
    setSigningIn(true);
    try { await window.launcher.login(); }
    catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
    finally { setSigningIn(false); }
  }
  async function finish() {
    setSaving(true);
    try {
      await window.launcher.updateSettings({ installRoot, firstRunCompleted: true });
      toast({ kind: 'success', message: 'Welcome to Xodus Nexus K. Install a game from the Store to get started.' });
    } catch (error) { toast({ kind: 'error', message: errorMessage(error) }); }
    finally { setSaving(false); }
  }

  return <div className="wizard-overlay">
    <div className="wizard" role="dialog" aria-modal="true" aria-label="Set up Xodus Nexus K">
      <div><span className="overline">WELCOME</span><h1>Set up Xodus Nexus K</h1></div>
      <section className="wizard-disclaimer" role="note" aria-labelledby="wizard-disclaimer-title">
        <CircleAlert aria-hidden="true" />
        <div><h2 id="wizard-disclaimer-title">Independent, unofficial project</h2>
          <p>Xodus Nexus K is a fork of Xodus Nexus, built on Xodus, but it is <strong>not an official Xodus project</strong> and is not developed or maintained by the upstream Xodus developers.</p>
          <p>Please report Nexus issues only in the <a href="https://github.com/BounciestSky152/xodus-nexus-k/issues" target="_blank" rel="noopener noreferrer">Nexus repository</a>, not upstream. A problem in Nexus may not exist in upstream Xodus.</p>
        </div>
      </section>
      <p>Choose where games install. Everything else can be changed later in Settings.</p>
      <label className="wizard-field">Games folder
        <div className="input-action"><input data-gamepad-initial value={installRoot} onChange={(event) => setInstallRoot(event.target.value)} /><button onClick={() => void browse()} title="Browse"><FolderOpen /></button></div>
        <small>New games download and extract into this folder.</small>
      </label>
      {data.settings.credentialStore === 'portable' ? null : <KeyringSetup compact disabled={signingIn || data.auth.running} />}
      <div className="wizard-account">
        <div><strong>Microsoft account</strong><small>{data.backend.available ? (data.auth.stored === true ? `Signed in as ${data.auth.username ?? 'stored account'}` : data.auth.stored === false ? 'Not signed in yet — Store browsing works without an account' : 'Account status is still being checked') : backendSetupHint(data.backend)}</small></div>
        <button className="secondary" disabled={!data.backend.capabilities.login || signingIn || data.auth.running} onClick={() => void signIn()}>{signingIn ? <LoaderCircle className="spin" /> : <LogIn />}{data.auth.stored ? 'Sign in again' : 'Sign in'}</button>
      </div>
      <div className="wizard-actions">
        <PasskeySignInNotice />
        <span>Signing in can also be done later from Settings.</span>
        <button className="primary" disabled={saving} onClick={() => void finish()}>{saving ? <LoaderCircle className="spin" /> : <Check />}Start using Xodus Nexus K</button>
      </div>
    </div>
  </div>;
}

export default function App() {
  const [page, setPage] = useState<Page>(() => window.location.hash === '#store' ? 'store' : 'home');
  // A Store product opened from elsewhere (the Home Game Pass row), shown once the Store page mounts.
  const [storeProduct, setStoreProduct] = useState<CatalogProduct>();
  const [data, setData] = useState<AppSnapshot>(emptySnapshot);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<Toast>();
  const [submittedSearch, setSubmittedSearch] = useState('');
  const [storeSort, setStoreSort] = useState<StoreSort>('relevance');
  // App stays mounted while pages change, unlike LibraryPage/AccountGames.
  const [libraryFilters, setLibraryFilters] = useState<LibraryFilters>(() => loadLibraryFilters());
  const [librarySelection, setLibrarySelection] = useState<{ id: string }>();

  useEffect(() => {
    void window.launcher.getSnapshot().then((value) => { setData(value); setLoading(false); }).catch((error) => { setToast({ kind: 'error', message: errorMessage(error) }); setLoading(false); });
    return window.launcher.onSnapshot(setData);
  }, []);
  useEffect(() => { if (!toast) return; const timeout = window.setTimeout(() => setToast(undefined), 5000); return () => window.clearTimeout(timeout); }, [toast]);
  useEffect(() => {
    // XODUS_DEMO_TOUR=1 cycles through the pages for screenshot capture.
    if (!window.launcher.isDemoTour()) return;
    const order: Page[] = ['home', 'library', 'store', 'downloads', 'settings'];
    let index = 0;
    const timer = window.setInterval(() => { index = (index + 1) % order.length; setPage(order[index]); }, 7000);
    return () => window.clearInterval(timer);
  }, []);


  function changeLibraryFilters(filters: LibraryFilters) {
    setLibraryFilters(filters);
    if (!saveLibraryFilters(filters)) setToast({ kind: 'error', message: 'Library filters could not be saved. They may reset after restarting Nexus.' });
  }

  function openLibraryGame(id: string) {
    if (!data.games.some(game => game.id === id)) return;
    setLibrarySelection({ id });
    changeLibraryFilters({ ...defaultLibraryFilters, playState: 'installed', sort: libraryFilters.sort });
    setPage('library');
  }

  function action(fn: () => Promise<unknown>, success?: string) { void fn().then(() => success && setToast({ kind: 'success', message: success })).catch((error) => setToast({ kind: 'error', message: errorMessage(error) })); }

  if (loading) return <div className="boot"><div className="brand-mark">K</div><LoaderCircle className="spin" /><span>Loading Xodus Nexus K</span></div>;
  return <ConfirmationProvider><PackageInstallProvider><AppBackground gameRunning={Boolean(data.gameOperation && ['preparing', 'running', 'stopping'].includes(data.gameOperation.status))} /><div className="app-shell">
    {!data.settings.firstRunCompleted ? <FirstRunWizard data={data} toast={(value) => setToast(value)} /> : null}
    <Sidebar data={data} page={page} go={setPage} openGame={openLibraryGame} />

    <section className="content-shell">
      <header className="topbar"><TopStatus data={data} go={setPage} openGame={openLibraryGame} /></header>
      <div className="page-scroll">{page === 'home' ? <HomePage data={data} go={setPage} action={action} openProduct={product => { setStoreProduct(product); setPage('store'); }} /> : null}{page === 'store' ? <StorePage data={data} toast={setToast} go={setPage} initialProduct={storeProduct} onInitialProductShown={() => setStoreProduct(undefined)} initialQuery={submittedSearch} sort={storeSort} onSortChange={setStoreSort} onClearSearch={() => setSubmittedSearch('')} onSearch={setSubmittedSearch} /> : null}{page === 'library' ? <LibraryPage data={data} toast={setToast} filters={libraryFilters} onFiltersChange={changeLibraryFilters} selection={librarySelection} /> : null}{page === 'downloads' ? <DownloadsPage data={data} toast={setToast} /> : null}{page === 'settings' ? <SettingsPage data={data} toast={setToast} /> : null}</div>
    </section>
    {toast ? <div className={`toast ${toast.kind}`}>{toast.kind === 'success' ? <Check /> : toast.kind === 'error' ? <CircleAlert /> : <Terminal />}<span>{toast.message}</span><button onClick={() => setToast(undefined)}><X /></button></div> : null}
  </div><TouchKeyboard /><GamepadNavigation back={() => setPage('home')} page={delta => setPage(current => {
    const pages: Page[] = ['home', 'library', 'store'];
    const index = pages.indexOf(current);
    return index === -1 ? pages[delta > 0 ? 0 : pages.length - 1] : pages[(index + delta + pages.length) % pages.length];
  })} /></PackageInstallProvider></ConfirmationProvider>;
}
