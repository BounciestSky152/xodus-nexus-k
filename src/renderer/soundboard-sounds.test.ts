import { expect, it } from 'vitest';
import { BUILTIN_SOUNDS, renderSound } from './soundboard-sounds';

it('renders every built-in sound as short, audible, unclipped audio', () => {
  for (const { id } of BUILTIN_SOUNDS) {
    const samples = renderSound(id, 48000);
    const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
    expect(samples.length / 48000).toBeLessThanOrEqual(3);
    expect(samples.every(Number.isFinite)).toBe(true);
    expect(peak).toBeGreaterThan(0.05); expect(peak).toBeLessThanOrEqual(0.951);
  }
});
