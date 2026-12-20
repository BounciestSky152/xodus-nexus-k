import { describe, expect, it } from 'vitest';
import { defaultFsr4, fsr4Environment, normalizeFsr4, optiScalerValues, patchIni } from './fsr4.js';

describe('FSR 4 settings', () => {
  it('accepts presets, internal resolutions and models, and rejects anything else', () => {
    expect(normalizeFsr4(undefined)).toEqual(defaultFsr4);
    expect(normalizeFsr4({ enabled: true, preset: 'balanced', renderScale: 67, model: 'int8', watermark: true })).toEqual({ enabled: true, preset: 'balanced', renderScale: 67, model: 'int8', watermark: true });
    expect(normalizeFsr4({ enabled: true, preset: 'quality' })).toEqual({ enabled: true, preset: 'quality', renderScale: 0, model: 'auto', watermark: false });
    for (const bad of [null, [], { enabled: 'yes', preset: 'quality' }, { enabled: true, preset: 'ultra' }, { enabled: true, preset: 'game', renderScale: 24 },
      { enabled: true, preset: 'game', renderScale: 101 }, { enabled: true, preset: 'game', renderScale: 66.5 }, { enabled: true, preset: 'game', model: 'fp16' }])
      expect(() => normalizeFsr4(bad)).toThrow('Invalid FSR 4 settings.');
  });

  it('maps presets and internal resolution to OptiScaler settings', () => {
    const values = optiScalerValues({ enabled: true, preset: 'ultra-performance', renderScale: 67, model: 'fp8-rdna3', watermark: false });
    expect(values.Upscalers.Dx12Upscaler).toBe('ffx');
    expect(values.FSR).toMatchObject({ Fsr4Preset: '5', Fsr4Model: '0', Fsr4GpuSupport: '1', Fsr4EnableWatermark: 'false' });
    expect(values.UpscaleRatio).toEqual({ UpscaleRatioOverrideEnabled: 'true', UpscaleRatioOverrideValue: '1.493' });
    const game = optiScalerValues({ ...defaultFsr4, enabled: true });
    expect(game.FSR).toMatchObject({ Fsr4Preset: 'auto', Fsr4Model: 'auto', Fsr4GpuSupport: 'auto' });
    expect(game.UpscaleRatio).toEqual({ UpscaleRatioOverrideEnabled: 'false', UpscaleRatioOverrideValue: 'auto' });
    expect(optiScalerValues({ ...defaultFsr4, enabled: true, preset: 'native', renderScale: 100, model: 'int8' })).toMatchObject({ FSR: { Fsr4Preset: '0', Fsr4Model: '1', Fsr4GpuSupport: '2' }, UpscaleRatio: { UpscaleRatioOverrideValue: '1.000' } });
  });

  it('sets values inside their own INI sections and keeps the comments', () => {
    const ini = '[Upscalers]\n; choose\nDx12Upscaler=auto\n\n[FSR]\nFsr4Preset=auto\n[Other]\nFsr4Preset=keep\n';
    expect(patchIni(ini, { Upscalers: { Dx12Upscaler: 'ffx' }, FSR: { Fsr4Preset: '2', Fsr4Model: '1' }, UpscaleRatio: { UpscaleRatioOverrideEnabled: 'true' } }))
      .toBe('[Upscalers]\n; choose\nDx12Upscaler=ffx\n\n[FSR]\nFsr4Preset=2\nFsr4Model=1\n[Other]\nFsr4Preset=keep\n\n\n[UpscaleRatio]\nUpscaleRatioOverrideEnabled=true');
  });

  it('turns on Wine’s FSR 4 upgrade, plus the RDNA 3 FP8 workaround when chosen', () => {
    expect(fsr4Environment(defaultFsr4)).toEqual({});
    expect(fsr4Environment({ ...defaultFsr4, enabled: true })).toEqual({ FSR4_UPGRADE: '1' });
    expect(fsr4Environment({ ...defaultFsr4, enabled: true, model: 'fp8-rdna3' })).toEqual({ FSR4_UPGRADE: '1', DXIL_SPIRV_CONFIG: 'wmma_rdna3_workaround' });
  });
});
