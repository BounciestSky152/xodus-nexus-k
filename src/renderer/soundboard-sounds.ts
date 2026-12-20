/** Built-in soundboard sounds, synthesized so Nexus ships no audio files. */
export const BUILTIN_SOUNDS = [
  { id: 'airhorn', name: 'Air horn' },
  { id: 'rimshot', name: 'Rimshot' },
  { id: 'ding', name: 'Ding' },
  { id: 'sad-trombone', name: 'Sad trombone' },
  { id: 'applause', name: 'Applause' },
  { id: 'boing', name: 'Boing' },
] as const;
export type BuiltinSound = typeof BUILTIN_SOUNDS[number]['id'];

type Wave = (phase: number) => number;
const sine: Wave = p => Math.sin(2 * Math.PI * p);
const saw: Wave = p => 2 * (p - Math.floor(p + 0.5));
/** Deterministic noise, so tests and every play sound the same. */
function noise(seed = 1) { let x = seed; return () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x / 0x3fffffff - 1; }; }

class Track {
  readonly data: Float32Array;
  constructor(readonly rate: number, seconds: number) { this.data = new Float32Array(Math.ceil(rate * seconds)); }
  /** Adds a tone whose frequency and level are functions of time since its start. */
  tone(start: number, length: number, frequency: (t: number) => number, level: (t: number) => number, wave: Wave = sine) {
    let phase = 0; const from = Math.floor(start * this.rate), count = Math.floor(length * this.rate);
    for (let i = 0; i < count && from + i < this.data.length; i++) {
      const t = i / this.rate; phase += frequency(t) / this.rate; this.data[from + i] += wave(phase % 1) * level(t);
    }
  }
  noise(start: number, length: number, level: (t: number) => number, seed = 1) {
    const next = noise(seed), from = Math.floor(start * this.rate), count = Math.floor(length * this.rate);
    for (let i = 0; i < count && from + i < this.data.length; i++) this.data[from + i] += next() * level(i / this.rate);
  }
}
const envelope = (length: number, attack = 0.01, release = 0.04) => (t: number) => Math.min(1, t / attack, Math.max(0, (length - t) / release));
const decay = (rate: number) => (t: number) => Math.exp(-t * rate);

/** Mono samples in -1..1 at the given sample rate. */
export function renderSound(id: BuiltinSound, rate: number): Float32Array {
  let track: Track;
  switch (id) {
    case 'airhorn': {
      track = new Track(rate, 1.75);
      for (const [start, length] of [[0, 0.22], [0.3, 0.22], [0.6, 1.1]]) for (const f of [349, 440, 523])
        track.tone(start, length, t => f * (1 + 0.004 * Math.sin(2 * Math.PI * 30 * t)), t => 0.12 * envelope(length, 0.015, 0.06)(t), saw);
      break;
    }
    case 'rimshot': {
      track = new Track(rate, 1.3);
      for (const start of [0, 0.16]) track.tone(start, 0.25, t => 180 * Math.exp(-t * 12) + 70, t => 0.7 * decay(18)(t));
      track.noise(0.42, 0.85, t => 0.35 * decay(5)(t) * Math.min(1, t / 0.005), 7);
      track.tone(0.42, 0.85, () => 5200, t => 0.06 * decay(6)(t), saw);
      break;
    }
    case 'ding': {
      track = new Track(rate, 1.4);
      track.tone(0, 1.4, () => 1318, t => 0.45 * decay(3.2)(t) * Math.min(1, t / 0.003));
      track.tone(0, 1.4, () => 2636, t => 0.15 * decay(5)(t) * Math.min(1, t / 0.003));
      track.tone(0, 1.4, () => 3954, t => 0.05 * decay(8)(t) * Math.min(1, t / 0.003));
      break;
    }
    case 'sad-trombone': {
      track = new Track(rate, 2.6);
      const notes: [number, number, number][] = [[0, 0.42, 293.7], [0.45, 0.42, 277.2], [0.9, 0.42, 261.6], [1.35, 1.2, 246.9]];
      for (const [start, length, f] of notes) {
        const last = length > 1;
        track.tone(start, length, t => f * (last ? 1 + 0.03 * Math.sin(2 * Math.PI * 5.5 * t) * Math.min(1, t * 2) : 1), t => 0.28 * envelope(length, 0.03, last ? 0.35 : 0.06)(t), saw);
      }
      break;
    }
    case 'applause': {
      track = new Track(rate, 2.8);
      const next = noise(3);
      for (let clap = 0; clap < 90; clap++) {
        const start = ((next() + 1) / 2) * 2.4, level = 0.1 + 0.1 * ((next() + 1) / 2);
        track.noise(start, 0.06, t => level * decay(70)(t) * Math.min(1, (2.8 - start) / 0.4), clap + 11);
      }
      break;
    }
    case 'boing': {
      track = new Track(rate, 1.1);
      track.tone(0, 1.1, t => 220 + 160 * Math.exp(-t * 3) * Math.sin(2 * Math.PI * 9 * t), t => 0.5 * decay(3)(t) * Math.min(1, t / 0.01));
      break;
    }
  }
  const peak = track.data.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
  if (peak > 0.95) for (let i = 0; i < track.data.length; i++) track.data[i] *= 0.95 / peak;
  return track.data;
}
