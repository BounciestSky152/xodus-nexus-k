import { describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ registered: new Map<string, () => void>(), register: vi.fn(), windows: [] as any[] }));
vi.mock('electron', () => ({
  globalShortcut: {
    register: (key: string, callback: () => void) => { h.register(key); if (key === 'F12') return false; h.registered.set(key, callback); return true; },
    unregister: (key: string) => h.registered.delete(key),
  },
  screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => ({ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }) },
}));

import { NexusOverlay, overlayDesktop, stripKdeOverlayGroups, overlayShortcut, shortcutSettingsCommands } from './overlay.js';

function fakeWindow() {
  const window = { visible: false, destroyed: false, isDestroyed: () => window.destroyed, isVisible: () => window.visible,
    show: () => { window.visible = true; }, hide: () => { window.visible = false; }, focus: vi.fn(), setBounds: vi.fn(), setAlwaysOnTop: vi.fn(),
    setVisibleOnAllWorkspaces: vi.fn(), destroy: () => { window.destroyed = true; }, webContents: { send: vi.fn() } };
  h.windows.push(window);
  return window;
}

describe('Kilohertz overlay', () => {
  it('accepts only offered shortcuts', () => {
    expect(overlayShortcut('Shift+F1')).toBe('Shift+F1');
    expect(overlayShortcut('')).toBe('');
    expect(overlayShortcut('Alt+F4')).toBe('Shift+Tab');
    expect(overlayShortcut(undefined)).toBe('Shift+Tab');
  });

  it('grabs the shortcut only while a game runs and toggles the window', () => {
    const showLauncher = vi.fn();
    const overlay = new NexusOverlay({ createWindow: () => fakeWindow() as any, showLauncher });
    overlay.setShortcut('Shift+Tab');
    expect(h.registered.size).toBe(0);
    overlay.setGameActive(true);
    expect([...h.registered.keys()]).toEqual(['Shift+Tab']);
    h.registered.get('Shift+Tab')!();
    expect(overlay.visible).toBe(true);
    expect(h.windows[0].setAlwaysOnTop).toHaveBeenCalledWith(true, 'screen-saver');
    overlay.openLauncher();
    expect(overlay.visible).toBe(false);
    expect(showLauncher).toHaveBeenCalled();
    overlay.setShortcut('Shift+F1');
    expect([...h.registered.keys()]).toEqual(['Shift+F1']);
    overlay.show();
    overlay.setGameActive(false);
    expect(h.registered.size).toBe(0);
    expect(overlay.visible).toBe(false);
  });

  it('reports a shortcut another app holds and can be turned off', () => {
    const overlay = new NexusOverlay({ createWindow: () => fakeWindow() as any, showLauncher: vi.fn() });
    overlay.setGameActive(true);
    overlay.setShortcut('F12');
    expect(overlay.registeredShortcut).toBeUndefined();
    overlay.setShortcut('');
    expect(h.registered.size).toBe(0);
    overlay.dispose();
  });
});

describe('overlay system shortcuts', () => {
  it('detects KDE, GNOME and other sessions', () => {
    expect(overlayDesktop({ XDG_SESSION_TYPE: 'wayland', XDG_CURRENT_DESKTOP: 'KDE' })).toEqual({ session: 'wayland', desktop: 'kde' });
    expect(overlayDesktop({ XDG_SESSION_TYPE: 'x11', XDG_CURRENT_DESKTOP: 'ubuntu:GNOME' })).toEqual({ session: 'x11', desktop: 'gnome' });
    expect(overlayDesktop({ WAYLAND_DISPLAY: 'wayland-1', XDG_CURRENT_DESKTOP: 'Hyprland' })).toEqual({ session: 'wayland', desktop: 'other' });
    expect(shortcutSettingsCommands('kde')[0]).toEqual(['systemsettings', 'kcm_keys']);
    expect(shortcutSettingsCommands('other')).toEqual([]);
  });

  it('asks again by re-registering, even without a running game', () => {
    const overlay = new NexusOverlay({ createWindow: () => fakeWindow() as any, showLauncher: vi.fn() });
    overlay.setShortcut('Shift+F1');
    expect(overlay.registeredShortcut).toBeUndefined();
    h.register.mockClear();
    expect(overlay.rebind()).toBe('Shift+F1');
    expect(overlay.rebind()).toBe('Shift+F1');
    expect(h.register).toHaveBeenCalledTimes(2);
    overlay.dispose();
    expect(h.registered.size).toBe(0);
  });
  it('strips only Nexus groups from KDE shortcuts', () => {
    const input = '[kwin]\nShow Desktop=Meta+D\n\n[xodus-nexus-k]\ntoggle=Shift+Tab,none,Toggle\n\n[services][xodus-nexus-k.desktop]\ntoggle-overlay=Meta+O\n[plasmashell]\nx=y\n';
    const result = stripKdeOverlayGroups(input);
    expect(result.removed).toBe(2);
    expect(result.text).toBe('[kwin]\nShow Desktop=Meta+D\n\n[plasmashell]\nx=y\n');
  });
});
