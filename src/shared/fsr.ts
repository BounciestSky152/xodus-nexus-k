/**
 * FSR 1 through gamescope. The game renders at a lower internal resolution and gamescope upscales the
 * finished frame to the display with AMD FidelityFX Super Resolution 1 and sharpening, so it works on
 * any game, with or without its own upscaler, and on any GPU. The game runs fullscreen inside gamescope
 * at the display's size; the Kilohertz overlay is a separate window and keeps its size.
 */
export interface FsrSettings {
  enabled: boolean;
  /** Internal resolution in percent of the display (50–100). */
  renderScale: number;
  /** gamescope sharpness: 0 is sharpest, 20 is softest. */
  sharpness: number;
}

export const defaultFsr: FsrSettings = { enabled: false, renderScale: 77, sharpness: 2 };
/** FSR 1's quality modes, then native. */
export const fsrScales: [number, string][] = [
  [100, '100% (native, sharpening only)'], [77, '77% (Ultra Quality)'], [67, '67% (Quality)'], [59, '59% (Balanced)'], [50, '50% (Performance)'],
];

const scaleOk = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 50 && value <= 100;
const sharpOk = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 20;

export function normalizeFsr(value: unknown): FsrSettings {
  if (value === undefined) return { ...defaultFsr };
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid FSR settings.');
  const input = value as Record<string, unknown>;
  if (typeof input.enabled !== 'boolean' || !scaleOk(input.renderScale) || !sharpOk(input.sharpness)) throw Error('Invalid FSR settings.');
  return { enabled: input.enabled, renderScale: input.renderScale, sharpness: input.sharpness };
}

/** Keeps "on" and the internal resolution from the FSR 4 settings of earlier versions. */
export function fsrFromFsr4(value: unknown): FsrSettings | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const input = value as Record<string, unknown>;
  if (typeof input.enabled !== 'boolean') return undefined;
  const scale = typeof input.renderScale === 'number' && input.renderScale > 0 ? Math.round(input.renderScale) : defaultFsr.renderScale;
  return { ...defaultFsr, enabled: input.enabled, renderScale: Math.min(100, Math.max(50, scale)) };
}

/** gamescope options: output at the display's size, the game at the internal resolution, FSR upscaling, fullscreen. */
export function gamescopeFsrArgs(settings: FsrSettings, display: { width: number; height: number }): string[] {
  const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);
  const width = even(display.width), height = even(display.height);
  return ['-W', String(width), '-H', String(height), '-w', String(even(width * settings.renderScale / 100)), '-h', String(even(height * settings.renderScale / 100)),
    '-F', 'fsr', '--fsr-sharpness', String(settings.sharpness), '-f'];
}
