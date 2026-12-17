import { BrowserWindow, globalShortcut, screen } from 'electron';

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
}

/**
 * The Nexus overlay: a frameless, transparent, always-on-top window that is
 * summoned over a running game with a global shortcut. It loads the normal
 * renderer with `#overlay` and reads the same snapshots as the launcher.
 */
export class NexusOverlay {
  private window?: BrowserWindow;
  private registered?: string;
  private shortcut = defaultOverlayShortcut;
  private active = false;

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
  }

  hide(): void {
    if (this.window && !this.window.isDestroyed() && this.window.isVisible()) this.window.hide();
  }

  openLauncher(): void {
    this.hide();
    this.host.showLauncher();
  }

  dispose(): void {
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
    const wanted = this.active && this.shortcut ? this.shortcut : undefined;
    if (wanted === this.registered) return;
    this.release();
    if (!wanted) return;
    try {
      if (globalShortcut.register(wanted, () => this.toggle())) this.registered = wanted;
      else console.error(`Nexus overlay: ${wanted} is taken by another app.`);
    } catch (error) {
      console.error('Nexus overlay shortcut failed', error);
    }
  }

  private release(): void {
    if (this.registered) globalShortcut.unregister(this.registered);
    this.registered = undefined;
  }
}
