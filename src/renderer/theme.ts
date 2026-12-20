export type ThemeMode = 'dark' | 'light' | 'system';
export type ThemeAccent = 'green' | 'blue' | 'purple' | 'pink' | 'red' | 'orange' | 'custom';
export type BackgroundKind = 'none' | 'image' | 'video' | 'aurora' | 'waves' | 'nebula' | 'grid'
  | 'fusion' | 'metal' | 'era' | 'failure' | 'the-end' | 'seriesous';
export interface ThemePreference { mode: ThemeMode; accent: ThemeAccent; customAccent?: string }
/** `panels` is panel opacity in percent while a background is on (100 = solid). */
export interface BackgroundPreference {
  kind: BackgroundKind; video?: string; image?: string; dim: number; motion: boolean; panels: number;
  /** Play the video background's own sound, at this volume (0–100). */
  audio: boolean; volume: number;
}

export const themeModes: [ThemeMode, string][] = [['dark', 'Dark'], ['light', 'Light'], ['system', 'Match system']];
export const themeAccents: [Exclude<ThemeAccent, 'custom'>, string, string][] = [
  ['green', 'Xbox green', '#65a945'], ['blue', 'Blue', '#3f8fe0'], ['purple', 'Purple', '#9b6bdf'],
  ['pink', 'Pink', '#e0609a'], ['red', 'Red', '#e5484d'], ['orange', 'Orange', '#e5893a'],
];
/** Backgrounds drawn live, each with a short note for Settings. Reactive ones follow the pointer, keys and controller focus. */
export const liveBackgrounds: [BackgroundKind, string, string][] = [
  ['aurora', 'Aurora', 'Soft drifting light'], ['waves', 'Waves', 'Slow layered waves'], ['nebula', 'Nebula', 'Colored clouds'], ['grid', 'Grid', 'Receding grid'],
  ['fusion', 'Fusion', 'Reactive · glowing core and energy tubes, original Xbox era'],
  ['metal', 'Metal', 'Reactive · curved brushed-metal blades, Xbox 360 blades era'],
  ['era', 'ERA', 'Reactive · bright floating tiles, later Xbox 360 era'],
  ['failure', 'Failure', 'Reactive · dark flat tile wall, early Xbox One era'],
  ['the-end', 'The End', 'Reactive · glassy cards over soft light, late Xbox One era'],
  ['seriesous', 'Seriesous', 'Reactive · green light under a dotted black surface, Xbox Series X|S era'],
];
export const reactiveBackgrounds: BackgroundKind[] = ['fusion', 'metal', 'era', 'failure', 'the-end', 'seriesous'];
/** The main choices; every live background sits in its own subsection. */
export const backgroundKinds: [BackgroundKind, string][] = [
  ['none', 'Off'], ['image', 'Image'], ['video', 'Video'], ...liveBackgrounds.map(([kind, label]) => [kind, label] as [BackgroundKind, string]),
];
const modeKey = 'xodus-nexus.theme';
const accentKey = 'xodus-nexus.accent';
const customKey = 'xodus-nexus.accent-custom';
const backgroundKey = 'xodus-nexus.background';
export const defaultTheme: ThemePreference = { mode: 'dark', accent: 'green' };
export const defaultBackground: BackgroundPreference = { kind: 'none', dim: 55, motion: true, panels: 80, audio: false, volume: 60 };
const hexPattern = /^#[0-9a-f]{6}$/i;

const storageOf = (storage?: Storage) => storage ?? window.localStorage;

export function readTheme(storage?: Storage): ThemePreference {
  try {
    const store = storageOf(storage);
    const mode = store.getItem(modeKey) as ThemeMode | null;
    const accent = store.getItem(accentKey) as ThemeAccent | null;
    const custom = store.getItem(customKey);
    const customAccent = custom && hexPattern.test(custom) ? custom.toLowerCase() : undefined;
    return {
      mode: themeModes.some(([value]) => value === mode) ? mode! : defaultTheme.mode,
      accent: accent === 'custom' && customAccent ? 'custom' : themeAccents.some(([value]) => value === accent) ? accent! : defaultTheme.accent,
      ...(customAccent ? { customAccent } : {}),
    };
  } catch { return defaultTheme; }
}

export function readBackground(storage?: Storage): BackgroundPreference {
  try {
    const parsed = JSON.parse(storageOf(storage).getItem(backgroundKey) ?? 'null') as Partial<BackgroundPreference> | null;
    if (!parsed || typeof parsed !== 'object') return defaultBackground;
    const video = typeof parsed.video === 'string' && parsed.video.startsWith('nexus-media://background/') ? parsed.video : undefined;
    const image = typeof parsed.image === 'string' && parsed.image.startsWith('nexus-media://background/') ? parsed.image : undefined;
    let kind = backgroundKinds.some(([value]) => value === parsed.kind) ? parsed.kind! : 'none';
    if (kind === 'video' && !video || kind === 'image' && !image) kind = 'none';
    const dim = typeof parsed.dim === 'number' && Number.isFinite(parsed.dim) ? Math.max(0, Math.min(90, Math.round(parsed.dim))) : defaultBackground.dim;
    const panels = typeof parsed.panels === 'number' && Number.isFinite(parsed.panels) ? Math.max(20, Math.min(100, Math.round(parsed.panels))) : defaultBackground.panels;
    const volume = typeof parsed.volume === 'number' && Number.isFinite(parsed.volume) ? Math.max(0, Math.min(100, Math.round(parsed.volume))) : defaultBackground.volume;
    return { kind, dim, motion: parsed.motion !== false, panels, audio: parsed.audio === true, volume, ...(video ? { video } : {}), ...(image ? { image } : {}) };
  } catch { return defaultBackground; }
}

const systemLight = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-color-scheme: light)').matches);
export const isLight = (mode: ThemeMode) => mode === 'light' || (mode === 'system' && systemLight());

type Rgb = [number, number, number];
function parseHex(hex: string): Rgb {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}
const toHex = (rgb: Rgb) => `#${rgb.map(part => Math.round(Math.max(0, Math.min(255, part))).toString(16).padStart(2, '0')).join('')}`;
const mix = (from: Rgb, to: Rgb, amount: number): Rgb => from.map((part, index) => part + (to[index] - part) * amount) as Rgb;
const white: Rgb = [255, 255, 255];
const black: Rgb = [0, 0, 0];
const darkInk: Rgb = [17, 20, 23];

export function luminance([r, g, b]: Rgb): number {
  const channel = (value: number) => { const v = value / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}
export function contrast(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** Moves `color` toward `target` until it reaches `ratio` against `surface`. */
function readableOn(color: Rgb, surface: Rgb, target: Rgb, ratio: number): Rgb {
  for (let step = 0; step <= 20; step++) {
    const candidate = mix(color, target, step / 20);
    if (contrast(candidate, surface) >= ratio) return candidate;
  }
  return target;
}

export interface AccentPalette { base: string; hover: string; strong: string; rgb: string; onAccent: string; text: string }

/**
 * Builds every accent variable from one color: the fills used for buttons,
 * the text drawn on those fills (white or near-black, whichever reads better)
 * and an accent text color that stays readable on the current theme's surfaces.
 */
export function accentPalette(hex: string, light: boolean): AccentPalette {
  const base = parseHex(hexPattern.test(hex) ? hex : '#65a945');
  const strong = mix(base, black, 0.16);
  // White text (the Xbox look) whenever it reads on the button fill; bright
  // accents such as yellow or lime get near-black text instead.
  const whiteText = contrast(white, strong) >= 3;
  const onAccent = whiteText ? white : darkInk;
  const hover = whiteText ? mix(strong, white, 0.1) : mix(base, white, 0.14);
  const surface: Rgb = light ? [246, 247, 249] : [17, 19, 22];
  const text = readableOn(base, surface, light ? black : white, 4.5);
  return { base: toHex(base), hover: toHex(hover), strong: toHex(strong), rgb: base.join(', '), onAccent: toHex(onAccent), text: toHex(text) };
}

export function accentColor(theme: ThemePreference): string {
  if (theme.accent === 'custom' && theme.customAccent) return theme.customAccent;
  return themeAccents.find(([value]) => value === theme.accent)?.[2] ?? '#65a945';
}

export function applyTheme(theme: ThemePreference, root: HTMLElement = document.documentElement): void {
  const light = isLight(theme.mode);
  if (light) root.dataset.theme = 'light'; else delete root.dataset.theme;
  root.dataset.accent = theme.accent;
  const palette = accentPalette(accentColor(theme), light);
  const vars: Record<string, string> = {
    '--green': palette.base, '--green-hover': palette.hover, '--accent-strong': palette.strong,
    '--accent-rgb': palette.rgb, '--on-accent': palette.onAccent, '--accent-text': palette.text,
  };
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
}

export function applyBackground(background: BackgroundPreference, root: HTMLElement = document.documentElement): void {
  if (background.kind === 'none') delete root.dataset.background; else root.dataset.background = background.kind;
  root.dataset.motion = background.motion ? 'on' : 'off';
  root.style.setProperty('--bg-dim', String(background.dim / 100));
  root.style.setProperty('--panel-opacity', String(background.panels / 100));
}

export function saveTheme(theme: ThemePreference, storage?: Storage): void {
  applyTheme(theme);
  try {
    const store = storageOf(storage);
    store.setItem(modeKey, theme.mode); store.setItem(accentKey, theme.accent);
    if (theme.customAccent) store.setItem(customKey, theme.customAccent);
  } catch { /* Applies for this session only. */ }
  window.dispatchEvent(new Event('xodus-theme'));
}

export function saveBackground(background: BackgroundPreference, storage?: Storage): void {
  applyBackground(background);
  try { storageOf(storage).setItem(backgroundKey, JSON.stringify(background)); } catch { /* Applies for this session only. */ }
  window.dispatchEvent(new Event('xodus-background'));
}

export function applySavedTheme(): void {
  applyTheme(readTheme());
  applyBackground(readBackground());
  window.matchMedia?.('(prefers-color-scheme: light)').addEventListener?.('change', () => applyTheme(readTheme()));
  // Keep the launcher and the overlay window in step when either changes a setting.
  window.addEventListener('storage', () => { applyTheme(readTheme()); applyBackground(readBackground()); window.dispatchEvent(new Event('xodus-theme')); window.dispatchEvent(new Event('xodus-background')); });
}
