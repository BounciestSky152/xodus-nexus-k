import { describe, expect, it } from 'vitest';
import { accentPalette, contrast, readBackground, themeAccents } from './theme';

const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const memory = (values: Record<string, string>) => ({ getItem: (key: string) => values[key] ?? null }) as Storage;

describe('accent palette', () => {
  it('keeps button text and accent text readable for every preset in both themes', () => {
    for (const [, , color] of [...themeAccents, ['custom', 'Custom', '#ffff00'] as const, ['custom', 'Custom', '#101010'] as const]) {
      for (const light of [false, true]) {
        const palette = accentPalette(color, light);
        expect(contrast(rgb(palette.onAccent), rgb(palette.strong))).toBeGreaterThanOrEqual(3);
        expect(contrast(rgb(palette.text), light ? [246, 247, 249] : [17, 19, 22])).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('uses dark text on bright accents', () => {
    expect(accentPalette('#f2c230', false).onAccent).toBe('#111417');
    expect(accentPalette('#3f8fe0', false).onAccent).toBe('#ffffff');
  });
});

describe('background preference', () => {
  it('falls back safely from bad saved values', () => {
    expect(readBackground(memory({ 'xodus-nexus.background': '{"kind":"video"}' })).kind).toBe('none');
    expect(readBackground(memory({ 'xodus-nexus.background': '{"kind":"video","video":"file:///etc/passwd"}' })).kind).toBe('none');
    expect(readBackground(memory({ 'xodus-nexus.background': '{"kind":"image"}' })).kind).toBe('none');
    expect(readBackground(memory({ 'xodus-nexus.background': '{"kind":"image","image":"nexus-media://background/image-a.png"}' })).image).toBe('nexus-media://background/image-a.png');
    expect(readBackground(memory({ 'xodus-nexus.background': '{"kind":"seriesous"}' })).kind).toBe('seriesous');
    expect(readBackground(memory({ 'xodus-nexus.background': '{"kind":"aurora","dim":400}' }))).toEqual({ kind: 'aurora', dim: 90, motion: true, panels: 80, audio: false, volume: 60 });
    expect(readBackground(memory({ 'xodus-nexus.background': '{"kind":"waves","panels":5}' })).panels).toBe(20);
    expect(readBackground(memory({ 'xodus-nexus.background': 'nope' })).kind).toBe('none');
  });

  it('keeps the video sound setting and clamps its volume', () => {
    const video = (extra: string) => readBackground(memory({ 'xodus-nexus.background': `{"kind":"video","video":"nexus-media://background/video-a.mp4"${extra}}` }));
    expect(video('')).toMatchObject({ audio: false, volume: 60 });
    expect(video(',"audio":true,"volume":250')).toMatchObject({ audio: true, volume: 100 });
    expect(video(',"audio":"yes","volume":-5')).toMatchObject({ audio: false, volume: 0 });
  });
});
