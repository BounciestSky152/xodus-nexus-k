import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { defaultFsr } from '../shared/fsr';
import { FsrFields, GameLaunchToolFields } from './App';
import { defaultLaunchTools } from '../shared/launch-tools';

it('shows internal resolution and sharpness once FSR is on', () => {
  const off = renderToStaticMarkup(<GameLaunchToolFields value={defaultLaunchTools} change={() => {}} />);
  expect(off).toContain('FSR upscaling (any game)');
  expect(off).not.toContain('Internal resolution');
  const on = renderToStaticMarkup(<FsrFields value={{ ...defaultFsr, enabled: true, renderScale: 59 }} change={() => {}} />);
  for (const text of ['Internal resolution', '59% (Balanced)', 'Custom…', 'Sharpness', 'Sharp (default)', 'Kilohertz overlay stays at your display']) expect(on).toContain(text);
  expect(on).not.toContain('Custom resolution (%)');
  const custom = renderToStaticMarkup(<FsrFields value={{ ...defaultFsr, enabled: true, renderScale: 72 }} change={() => {}} />);
  expect(custom).toContain('Custom resolution (%)');
  expect(custom).toContain('value="72"');
});
