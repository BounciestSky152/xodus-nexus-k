import { expect, it } from 'vitest';
import { defaultFsr, fsrFromFsr4, gamescopeFsrArgs, normalizeFsr } from './fsr';

it('validates FSR settings', () => {
  expect(normalizeFsr(undefined)).toEqual(defaultFsr);
  expect(normalizeFsr({ enabled: true, renderScale: 59, sharpness: 5 })).toEqual({ enabled: true, renderScale: 59, sharpness: 5 });
  for (const bad of [null, [], { enabled: 'yes', renderScale: 77, sharpness: 2 }, { enabled: true, renderScale: 40, sharpness: 2 }, { enabled: true, renderScale: 77, sharpness: 21 }, { enabled: true, renderScale: 77.5, sharpness: 2 }])
    expect(() => normalizeFsr(bad)).toThrow('Invalid FSR settings.');
});

it('keeps on/off and the internal resolution from old FSR 4 settings', () => {
  expect(fsrFromFsr4({ enabled: true, preset: 'quality', renderScale: 67, model: 'auto', watermark: false })).toEqual({ enabled: true, renderScale: 67, sharpness: 2 });
  expect(fsrFromFsr4({ enabled: true, renderScale: 0 })).toEqual({ ...defaultFsr, enabled: true });
  expect(fsrFromFsr4({ enabled: false, renderScale: 33 })).toEqual({ enabled: false, renderScale: 50, sharpness: 2 });
  expect(fsrFromFsr4('x')).toBeUndefined();
});

it('renders the game below the display size and upscales it to the display with FSR', () => {
  expect(gamescopeFsrArgs({ enabled: true, renderScale: 67, sharpness: 2 }, { width: 2560, height: 1440 }))
    .toEqual(['-W', '2560', '-H', '1440', '-w', '1716', '-h', '964', '-F', 'fsr', '--fsr-sharpness', '2', '-f']);
});
