/**
 * FSR 4 through OptiScaler: which FSR 4 preset to use and how many pixels the game renders before
 * upscaling. The game's window and output resolution never change, so nothing else on screen
 * (the Kilohertz overlay included) changes size.
 */
export type Fsr4Preset = 'game' | 'native' | 'quality' | 'balanced' | 'performance' | 'ultra-performance';
/** FP8 needs RDNA 4 (or RDNA 3 through emulation); INT8 runs on RDNA 3 and needs FSR 4.1.1 or newer. */
export type Fsr4Model = 'auto' | 'fp8' | 'fp8-rdna3' | 'int8';
export interface Fsr4Settings {
  enabled: boolean;
  preset: Fsr4Preset;
  /** Internal resolution in percent of the output (25–100), or 0 to keep the game's own setting. */
  renderScale: number;
  model: Fsr4Model;
  watermark: boolean;
}

export const defaultFsr4: Fsr4Settings = { enabled: false, preset: 'game', renderScale: 0, model: 'auto', watermark: false };
export const fsr4Presets: [Fsr4Preset, string][] = [
  ['game', 'Game’s choice'], ['native', 'Native AA'], ['quality', 'Quality'], ['balanced', 'Balanced'], ['performance', 'Performance'], ['ultra-performance', 'Ultra Performance'],
];
export const fsr4Models: [Fsr4Model, string][] = [
  ['auto', 'Auto (best for this GPU)'], ['fp8', 'FP8 (RDNA 4)'], ['fp8-rdna3', 'FP8 emulated (RDNA 3)'], ['int8', 'INT8 (RDNA 3 and older)'],
];
/** Common internal resolutions: native, then the usual FSR quality-mode ratios. */
export const fsr4Scales: [number, string][] = [
  [0, 'Game’s setting'], [100, '100% (native)'], [77, '77% (Ultra Quality)'], [67, '67% (Quality)'], [59, '59% (Balanced)'], [50, '50% (Performance)'], [33, '33% (Ultra Performance)'],
];

export function normalizeFsr4(value: unknown): Fsr4Settings {
  if (value === undefined) return { ...defaultFsr4 };
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid FSR 4 settings.');
  const input = value as Record<string, unknown>;
  const scale = input.renderScale ?? 0;
  if (typeof input.enabled !== 'boolean' || !fsr4Presets.some(([id]) => id === input.preset) || !fsr4Models.some(([id]) => id === (input.model ?? 'auto'))
    || typeof scale !== 'number' || !Number.isInteger(scale) || (scale !== 0 && (scale < 25 || scale > 100))
    || (input.watermark !== undefined && typeof input.watermark !== 'boolean')) throw Error('Invalid FSR 4 settings.');
  return { enabled: input.enabled, preset: input.preset as Fsr4Preset, renderScale: scale, model: (input.model ?? 'auto') as Fsr4Model, watermark: input.watermark === true };
}

const presetValues: Record<Fsr4Preset, string> = { game: 'auto', native: '0', quality: '1', balanced: '2', performance: '3', 'ultra-performance': '5' };

/** OptiScaler.ini values, by section, for these settings. Everything else keeps OptiScaler's default. */
export function optiScalerValues(settings: Fsr4Settings): Record<string, Record<string, string>> {
  return {
    // The FidelityFX path is FSR 3.1 or FSR 4; FSR 4 is used when the AMD FSR 4 DLL loads.
    Upscalers: { Dx12Upscaler: 'ffx' },
    FSR: {
      Fsr4Preset: presetValues[settings.preset],
      Fsr4Model: settings.model === 'int8' ? '1' : settings.model === 'auto' ? 'auto' : '0',
      Fsr4GpuSupport: settings.model === 'int8' ? '2' : settings.model === 'fp8' || settings.model === 'fp8-rdna3' ? '1' : 'auto',
      Fsr4EnableWatermark: String(settings.watermark),
    },
    UpscaleRatio: {
      UpscaleRatioOverrideEnabled: String(settings.renderScale > 0),
      UpscaleRatioOverrideValue: settings.renderScale > 0 ? (100 / settings.renderScale).toFixed(3) : 'auto',
    },
  };
}

/** Sets values in an INI file's existing sections, keeping its comments; missing keys are added to their section. */
export function patchIni(text: string, values: Record<string, Record<string, string>>): string {
  const lines = text.split(/\r?\n/), pending = new Map(Object.entries(values).map(([section, keys]) => [section, new Map(Object.entries(keys))]));
  let section = '';
  const out: string[] = [];
  const flush = () => { const keys = pending.get(section); if (keys) { for (const [key, value] of keys) out.push(`${key}=${value}`); keys.clear(); } };
  for (const line of lines) {
    const header = /^\s*\[([^\]]+)\]\s*$/.exec(line);
    if (header) { flush(); section = header[1]; out.push(line); continue; }
    const pair = /^(\s*)([A-Za-z0-9_]+)\s*=/.exec(line), keys = pending.get(section);
    if (pair && keys?.has(pair[2])) { out.push(`${pair[1]}${pair[2]}=${keys.get(pair[2])}`); keys.delete(pair[2]); continue; }
    out.push(line);
  }
  flush();
  for (const [name, keys] of pending) if (keys.size) { out.push('', `[${name}]`); for (const [key, value] of keys) out.push(`${key}=${value}`); }
  return out.join('\n');
}

/** Environment for the game: lets Wine's AMD driver extension load FSR 4, and the RDNA 3 FP8 workaround. */
export function fsr4Environment(settings: Fsr4Settings): Record<string, string> {
  if (!settings.enabled) return {};
  return { FSR4_UPGRADE: '1', ...(settings.model === 'fp8-rdna3' ? { DXIL_SPIRV_CONFIG: 'wmma_rdna3_workaround' } : {}) };
}
