import { BrowserWindow, globalShortcut, screen } from 'electron';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export type OverlayDesktop = 'kde' | 'gnome' | 'other';
export interface OverlaySystem { session: 'wayland' | 'x11' | 'unknown'; desktop: OverlayDesktop; command: string; canOpenSettings: boolean }

/** Which desktop handles global shortcuts, from the session environment. */
export function overlayDesktop(env: NodeJS.ProcessEnv = process.env): Pick<OverlaySystem, 'session' | 'desktop'> {
  const session = env.XDG_SESSION_TYPE === 'wayland' || env.WAYLAND_DISPLAY ? 'wayland' : env.XDG_SESSION_TYPE === 'x11' || env.DISPLAY ? 'x11' : 'unknown';
  const name = `${env.XDG_CURRENT_DESKTOP ?? ''}:${env.XDG_SESSION_DESKTOP ?? ''}:${env.DESKTOP_SESSION ?? ''}`.toLowerCase();
  const desktop = /kde|plasma/.test(name) ? 'kde' : /gnome|unity|ubuntu/.test(name) ? 'gnome' : 'other';
  return { session, desktop };
}

/** Commands that open the desktop's own keyboard-shortcut settings, best first. */
export function shortcutSettingsCommands(desktop: OverlayDesktop): string[][] {
  if (desktop === 'kde') return [['systemsettings', 'kcm_keys'], ['kcmshell6', 'kcm_keys'], ['systemsettings5', 'keys'], ['kcmshell5', 'keys']];
  if (desktop === 'gnome') return [['gnome-control-center', 'keyboard']];
  return [];
}

export async function openShortcutSettings(desktop: OverlayDesktop): Promise<void> {
  for (const [command, ...args] of shortcutSettingsCommands(desktop)) {
    const started = await new Promise<boolean>(resolve => {
      const child = spawn(command, args, { detached: true, stdio: 'ignore' });
      child.once('error', () => resolve(false));
      child.once('spawn', () => { child.unref(); resolve(true); });
    });
    if (started) return;
  }
  throw new Error('Could not open your desktop\'s shortcut settings. Bind the command shown in Settings to a key instead.');
}

// Shortcuts offered in Settings. Each one is grabbed system-wide only while a
// game is running, so it never steals the key from other apps otherwise.
export const overlayShortcuts = ['Shift+Tab', 'Shift+F1', 'Control+Shift+O', 'Super+Escape', 'F12'] as const;
export const defaultOverlayShortcut = 'Shift+Tab';

export function overlayShortcut(value: unknown): string {
  if (value === '') return '';
  return typeof value === 'string' && (overlayShortcuts as readonly string[]).includes(value) ? value : defaultOverlayShortcut;
}

export interface OverlayHost {
  createWindow(): BrowserWindow;
  showLauncher(): void;
  /** Called each time the overlay opens. */
  shown?(): void;
}

/**
 * The Kilohertz overlay: a frameless, transparent, always-on-top window that is
 * summoned over a running game with a global shortcut. It loads the normal
 * renderer with `#overlay` and reads the same snapshots as the launcher.
 */
export class NexusOverlay {
  private window?: BrowserWindow;
  private registered?: string;
  private shortcut = defaultOverlayShortcut;
  private active = false;
  /** Keeps the shortcut registered briefly after "Ask the system again", even without a game. */
  private pinnedUntil = 0;
  private pinTimer?: ReturnType<typeof setTimeout>;

  constructor(private readonly host: OverlayHost) {}

  get webContents() { return this.window && !this.window.isDestroyed() ? this.window.webContents : undefined; }
  get visible() { return Boolean(this.window && !this.window.isDestroyed() && this.window.isVisible()); }
  get registeredShortcut() { return this.registered; }

  setShortcut(value: unknown): void {
    this.shortcut = overlayShortcut(value);
    this.sync();
  }

  /** Called on every snapshot: grab the shortcut while a game runs, release it after. */
  setGameActive(active: boolean): void {
    if (this.active === active) return;
    this.active = active;
    if (!active) this.hide();
    this.sync();
  }

  /**
   * Drops and re-registers the shortcut so the desktop's shortcut service
   * (on Wayland, the global-shortcuts portal) is asked for it again. It stays
   * registered for two minutes so the desktop's prompt can be answered.
   */
  rebind(): string | undefined {
    clearTimeout(this.pinTimer);
    this.pinnedUntil = Date.now() + 120_000;
    this.pinTimer = setTimeout(() => { this.pinnedUntil = 0; this.sync(); }, 120_000);
    this.pinTimer.unref?.();
    this.release();
    this.sync();
    return this.registered;
  }

  toggle(): void {
    if (this.visible) this.hide();
    else this.show();
  }

  show(): void {
    const window = this.ensureWindow();
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    window.setBounds(display.bounds);
    window.setAlwaysOnTop(true, 'screen-saver');
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    window.show();
    window.focus();
    window.webContents.send('overlay-shown');
    this.host.shown?.();
  }

  /** Shows the overlay again as it was, without the fresh-open reset (focus, refresh). */
  reveal(): void {
    if (!this.window || this.window.isDestroyed() || this.window.isVisible()) return;
    this.window.setAlwaysOnTop(true, 'screen-saver');
    this.window.show();
    this.window.focus();
  }

  hide(): void {
    if (this.window && !this.window.isDestroyed() && this.window.isVisible()) this.window.hide();
  }

  openLauncher(): void {
    this.hide();
    this.host.showLauncher();
  }

  /** Forgets everything the overlay set up: pinned rebind, grabbed key and window. */
  reset(): void {
    clearTimeout(this.pinTimer);
    this.pinnedUntil = 0;
    this.shortcut = defaultOverlayShortcut;
    this.release();
    if (this.window && !this.window.isDestroyed()) this.window.destroy();
    this.window = undefined;
    this.sync();
  }

  dispose(): void {
    clearTimeout(this.pinTimer);
    this.release();
    if (this.window && !this.window.isDestroyed()) this.window.destroy();
    this.window = undefined;
  }

  private ensureWindow(): BrowserWindow {
    if (!this.window || this.window.isDestroyed()) {
      this.window = this.host.createWindow();
    }
    return this.window;
  }

  private sync(): void {
    const wanted = (this.active || Date.now() < this.pinnedUntil) && this.shortcut ? this.shortcut : undefined;
    if (wanted === this.registered) return;
    this.release();
    if (!wanted) return;
    try {
      if (globalShortcut.register(wanted, () => this.toggle())) this.registered = wanted;
      else console.error(`Kilohertz overlay: ${wanted} is taken by another app.`);
    } catch (error) {
      console.error('Kilohertz overlay shortcut failed', error);
    }
  }

  private release(): void {
    if (this.registered) globalShortcut.unregister(this.registered);
    this.registered = undefined;
  }
}

/** Drops every Xodus Nexus group (portal grabs and desktop actions) from a kglobalshortcutsrc. */
export function stripKdeOverlayGroups(text: string): { text: string; removed: number } {
  const kept: string[] = [];
  let skipping = false;
  let removed = 0;
  for (const line of text.split('\n')) {
    const header = /^\s*\[.*\]\s*$/.test(line);
    if (header) {
      skipping = /xodus-nexus/i.test(line);
      if (skipping) removed += 1;
    }
    if (!skipping) kept.push(line);
  }
  return { text: kept.join('\n'), removed };
}

/** Clears stale KDE shortcut entries for Nexus, keeping a .bak of the old file. */
export async function clearKdeOverlayShortcuts(env = process.env): Promise<number> {
  const file = path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'kglobalshortcutsrc');
  const text = await fs.readFile(file, 'utf8').catch(() => undefined);
  if (text === undefined) return 0;
  const result = stripKdeOverlayGroups(text);
  if (!result.removed) return 0;
  await fs.writeFile(`${file}.xodus-nexus-k.bak`, text);
  await fs.writeFile(file, result.text);
  return result.removed;
}
