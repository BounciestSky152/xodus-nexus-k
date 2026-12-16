export type ThemeMode = 'dark' | 'light' | 'system';
export type ThemeAccent = 'green' | 'blue' | 'purple' | 'orange' | 'pink';
export interface ThemePreference { mode: ThemeMode; accent: ThemeAccent }

export const themeModes: [ThemeMode, string][] = [['dark', 'Dark'], ['light', 'Light'], ['system', 'Match system']];
export const themeAccents: [ThemeAccent, string, string][] = [
  ['green', 'Xbox green', '#65a945'], ['blue', 'Blue', '#3f8fe0'], ['purple', 'Purple', '#9b6bdf'],
  ['orange', 'Orange', '#e5893a'], ['pink', 'Pink', '#e0609a'],
];
const modeKey = 'xodus-nexus.theme';
const accentKey = 'xodus-nexus.accent';
export const defaultTheme: ThemePreference = { mode: 'dark', accent: 'green' };

export function readTheme(storage?: Storage): ThemePreference {
  try {
    const store = storage ?? window.localStorage;
    const mode = store.getItem(modeKey) as ThemeMode | null;
    const accent = store.getItem(accentKey) as ThemeAccent | null;
    return {
      mode: themeModes.some(([value]) => value === mode) ? mode! : defaultTheme.mode,
      accent: themeAccents.some(([value]) => value === accent) ? accent! : defaultTheme.accent,
    };
  } catch { return defaultTheme; }
}

const systemLight = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-color-scheme: light)').matches);
export const isLight = (mode: ThemeMode) => mode === 'light' || (mode === 'system' && systemLight());

export function applyTheme(theme: ThemePreference, root: HTMLElement = document.documentElement): void {
  if (isLight(theme.mode)) root.dataset.theme = 'light'; else delete root.dataset.theme;
  if (theme.accent === 'green') delete root.dataset.accent; else root.dataset.accent = theme.accent;
}

export function saveTheme(theme: ThemePreference, storage?: Storage): void {
  applyTheme(theme);
  try { const store = storage ?? window.localStorage; store.setItem(modeKey, theme.mode); store.setItem(accentKey, theme.accent); }
  catch { /* Applies for this session only. */ }
  window.dispatchEvent(new Event('xodus-theme'));
}

export function applySavedTheme(): void {
  applyTheme(readTheme());
  window.matchMedia?.('(prefers-color-scheme: light)').addEventListener?.('change', () => applyTheme(readTheme()));
}
