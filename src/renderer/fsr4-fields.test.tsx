import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { defaultFsr4 } from '../shared/fsr4';
import { Fsr4Fields, GameLaunchToolFields } from './App';
import { defaultLaunchTools } from '../shared/launch-tools';

it('shows FSR 4 presets, internal resolution and model once FSR 4 is on', () => {
  const off = renderToStaticMarkup(<GameLaunchToolFields value={defaultLaunchTools} change={() => {}} />);
  expect(off).toContain('FSR 4 upscaling (OptiScaler)');
  expect(off).not.toContain('Internal resolution');
  const on = renderToStaticMarkup(<Fsr4Fields value={{ ...defaultFsr4, enabled: true, preset: 'balanced', renderScale: 59 }} change={() => {}} />);
  for (const text of ['Preset', 'Native AA', 'Ultra Performance', 'Internal resolution', '59% (Balanced)', 'Custom…', 'FSR 4 model', 'INT8 (RDNA 3 and older)', 'Kilohertz overlay stay at your display']) expect(on).toContain(text);
  expect(on).not.toContain('Custom resolution (%)');
  const custom = renderToStaticMarkup(<Fsr4Fields value={{ ...defaultFsr4, enabled: true, renderScale: 72 }} change={() => {}} />);
  expect(custom).toContain('Custom resolution (%)');
  expect(custom).toContain('value="72"');
});
