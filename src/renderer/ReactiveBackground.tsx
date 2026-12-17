import { useEffect, useRef } from 'react';
import type { BackgroundKind } from './theme';

/**
 * Reactive backgrounds: canvas scenes that follow the pointer and pulse on
 * clicks, keys, scrolling and controller focus moves. Each scene is an
 * original design in the spirit of an Xbox dashboard era (no logos or copied
 * artwork). They follow the accent color and light/dark theme; Dim and Panel
 * opacity apply on top through CSS. With Motion off (or reduced motion) they
 * draw still frames that only update on input.
 */
type Rgb = [number, number, number];
type Ripple = { x: number; y: number; age: number; strength: number };
export interface Frame {
  ctx: CanvasRenderingContext2D; w: number; h: number; size: number; scale: number;
  time: number; dt: number; px: number; py: number; energy: number; ripples: Ripple[];
  rgb: Rgb; light: boolean; animate: boolean; kicks: number;
}
type Scene = (frame: Frame) => void;

const FRAME_MS = 1000 / 30;

function accentRgb(): Rgb {
  const value = getComputedStyle(document.documentElement).getPropertyValue('--accent-rgb');
  const parts = value.split(',').map(part => Number(part.trim()));
  return parts.length === 3 && parts.every(Number.isFinite) ? parts as Rgb : [101, 169, 69];
}
const rgba = ([r, g, b]: Rgb, alpha: number, boost = 0) =>
  `rgba(${Math.min(255, Math.round(r + boost))}, ${Math.min(255, Math.round(g + boost))}, ${Math.min(255, Math.round(b + boost))}, ${Math.max(0, Math.min(1, alpha))})`;
function random(seed: number) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** Hue-shifted companion of the accent, for scenes that want a second light. */
function shifted([r, g, b]: Rgb): Rgb { return [b, r, g]; }
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
}
const rippleBoost = (frame: Frame, x: number, y: number) => frame.ripples.reduce((sum, ripple) => {
  const distance = Math.hypot(x - ripple.x * frame.w, (y - ripple.y * frame.h) / .7) / frame.size;
  return sum + Math.max(0, 1 - Math.abs(distance - ripple.age * 1.1) * 7) * (1 - ripple.age) * ripple.strength;
}, 0);

/** Fusion: a glowing core inside looping energy tubes (original Xbox era). */
function fusion(): Scene {
  const sparks = Array.from({ length: 70 }, () => ({ angle: Math.random() * Math.PI * 2, radius: .1 + Math.random() * .5, speed: (Math.random() * .6 + .2) * (Math.random() < .5 ? -1 : 1), size: Math.random() * 1.6 + .6, life: Math.random() }));
  return f => {
    const { ctx, w, h, size, rgb, light, time, energy } = f;
    for (const spark of sparks) { spark.angle += spark.speed * f.dt * (.4 + energy); spark.life += f.dt * .35; if (spark.life > 1) { spark.life = 0; spark.radius = .1 + Math.random() * .5; } }
    const cx = w * (.5 + (f.px - .5) * .18), cy = h * (.5 + (f.py - .5) * .18);
    const base = ctx.createRadialGradient(cx, cy, 0, w / 2, h / 2, Math.hypot(w, h) * .6);
    if (light) { base.addColorStop(0, rgba(rgb, .28, 120)); base.addColorStop(.45, '#eef2ec'); base.addColorStop(1, '#dfe5dc'); }
    else { base.addColorStop(0, rgba(rgb, .22)); base.addColorStop(.35, '#061006'); base.addColorStop(1, '#010301'); }
    ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';
    ctx.lineWidth = Math.max(1, size * .002);
    for (let ring = 1; ring <= 5; ring++) {
      ctx.strokeStyle = rgba(rgb, (light ? .1 : .06) * (1 - ring / 7));
      ctx.beginPath(); ctx.ellipse(cx, cy + size * .05, size * .14 * ring, size * .045 * ring, 0, 0, Math.PI * 2); ctx.stroke();
    }
    for (let tube = 0; tube < 7; tube++) {
      const phase = tube * 2.39996 + time * (.12 + tube * .015), tilt = .35 + .25 * Math.sin(time * .2 + tube);
      const radius = size * (.2 + tube * .028) * (1 + energy * .12), lobes = 2 + (tube % 3);
      ctx.beginPath();
      for (let step = 0; step <= 160; step++) {
        const t = step / 160 * Math.PI * 2, wobble = 1 + .22 * Math.sin(lobes * t + phase) + .05 * Math.sin(9 * t - time * 1.6) * energy, angle = t + phase * .4;
        const x = cx + Math.cos(angle) * radius * wobble + (f.px - .5) * size * .08 * Math.sin(t);
        const y = cy + Math.sin(angle) * radius * wobble * tilt + (f.py - .5) * size * .08 * Math.cos(t);
        if (step === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      const alpha = (light ? .22 : .16) + energy * .12;
      ctx.lineWidth = size * (.016 - tube * .0012); ctx.strokeStyle = rgba(rgb, alpha * .35); ctx.stroke();
      ctx.lineWidth = Math.max(1, size * .0025); ctx.strokeStyle = rgba(rgb, alpha * 2.2, 90); ctx.stroke();
    }
    const pulse = 1 + .06 * Math.sin(time * 2.2) + energy * .25;
    const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * .16 * pulse);
    core.addColorStop(0, light ? rgba(rgb, .85, 150) : 'rgba(235, 255, 225, .95)'); core.addColorStop(.18, rgba(rgb, .85, 60)); core.addColorStop(.5, rgba(rgb, .3)); core.addColorStop(1, rgba(rgb, 0));
    ctx.fillStyle = core; ctx.beginPath(); ctx.arc(cx, cy, size * .16 * pulse, 0, Math.PI * 2); ctx.fill();
    for (const spark of sparks) {
      const r = spark.radius * size * (1 + energy * .15);
      ctx.fillStyle = rgba(rgb, (.4 + .6 * Math.abs(Math.sin(spark.life * Math.PI))) * (light ? .55 : .8), 110);
      ctx.beginPath(); ctx.arc(cx + Math.cos(spark.angle) * r, cy + Math.sin(spark.angle) * r * .55, spark.size * f.scale * 1.4, 0, Math.PI * 2); ctx.fill();
    }
    for (const ripple of f.ripples) {
      const r = ripple.age * size * .9;
      ctx.lineWidth = Math.max(1, size * .004 * (1 - ripple.age)); ctx.strokeStyle = rgba(rgb, (1 - ripple.age) * .5 * ripple.strength, 80);
      ctx.beginPath(); ctx.ellipse(ripple.x * w, ripple.y * h, r, r * .6, 0, 0, Math.PI * 2); ctx.stroke();
    }
  };
}

/** Metal: curved brushed-metal blades stacked from the right (Xbox 360 blades era). Clicks slide to the next blade. */
function metal(): Scene {
  const blades = 5;
  const brush = Array.from({ length: blades }, (_, i) => { const next = random(i + 7); return Array.from({ length: 70 }, () => [next(), next() * .5 + .2] as const); });
  let selected = 0, slide = 0, lastKicks = 0;
  return f => {
    const { ctx, w, h, size, rgb, light, time, energy } = f;
    if (f.kicks !== lastKicks) { selected = (selected + f.kicks - lastKicks) % blades; lastKicks = f.kicks; }
    slide += (selected - slide) * Math.min(1, f.dt * 6 || 1);
    const back = ctx.createLinearGradient(0, 0, w, h);
    back.addColorStop(0, light ? '#f4f6f8' : '#1a1d21'); back.addColorStop(.55, light ? '#d9dee3' : '#0b0d0f'); back.addColorStop(1, light ? '#c4cad1' : '#050607');
    ctx.fillStyle = back; ctx.fillRect(0, 0, w, h);
    const glow = ctx.createRadialGradient(w * .22, h * .45, 0, w * .22, h * .45, size * .7);
    glow.addColorStop(0, rgba(rgb, light ? .35 : .4)); glow.addColorStop(1, rgba(rgb, 0));
    ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < blades; i++) {
      const depth = i - slide, raised = Math.max(0, 1 - Math.abs(depth));
      const left = w * (.34 + i * .115) - raised * w * .05 + (f.px - .5) * w * .025 * (i + 1) + Math.sin(time * .5 + i) * w * .004;
      const top = h * (.06 + i * .025), bottom = h * (.94 - i * .025), bow = w * (.07 + i * .006);
      const shade = Math.max(0, 1 - i * .12) * (.85 + raised * .25);
      ctx.save();
      ctx.beginPath(); ctx.moveTo(left, top); ctx.quadraticCurveTo(left - bow, h / 2, left, bottom); ctx.lineTo(w + 4, bottom + h * .03); ctx.lineTo(w + 4, top - h * .03); ctx.closePath();
      ctx.shadowColor = 'rgba(0, 0, 0, .45)'; ctx.shadowBlur = size * .04; ctx.shadowOffsetX = -size * .01;
      const steel = ctx.createLinearGradient(left - bow, 0, w, 0);
      const tone = (value: number) => Math.round(value * shade);
      steel.addColorStop(0, `rgb(${tone(light ? 236 : 168)}, ${tone(light ? 239 : 174)}, ${tone(light ? 243 : 182)})`);
      steel.addColorStop(.35, `rgb(${tone(light ? 196 : 104)}, ${tone(light ? 201 : 110)}, ${tone(light ? 208 : 118)})`);
      steel.addColorStop(1, `rgb(${tone(light ? 150 : 54)}, ${tone(light ? 156 : 58)}, ${tone(light ? 164 : 64)})`);
      ctx.fillStyle = steel; ctx.fill();
      ctx.shadowColor = 'transparent'; ctx.clip();
      ctx.lineWidth = Math.max(1, f.scale);
      for (const [y, alpha] of brush[i]) { ctx.strokeStyle = `rgba(255, 255, 255, ${alpha * .09})`; ctx.beginPath(); ctx.moveTo(left - bow, y * h); ctx.lineTo(w, y * h + size * .004); ctx.stroke(); }
      const sweep = ((time * .12 + i * .17) % 1.6 - .3) * w;
      const band = ctx.createLinearGradient(sweep - size * .12, 0, sweep + size * .12, 0);
      band.addColorStop(0, 'rgba(255, 255, 255, 0)'); band.addColorStop(.5, `rgba(255, 255, 255, ${.1 + energy * .12 + raised * .08})`); band.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = band; ctx.fillRect(0, 0, w, h);
      ctx.restore();
      ctx.lineWidth = size * (.006 + raised * .004);
      ctx.strokeStyle = rgba(rgb, .55 + raised * .45 + energy * .2, raised * 40);
      ctx.shadowColor = rgba(rgb, .8); ctx.shadowBlur = size * (.015 + raised * .03);
      ctx.beginPath(); ctx.moveTo(left, top); ctx.quadraticCurveTo(left - bow, h / 2, left, bottom); ctx.stroke();
      ctx.shadowBlur = 0; ctx.shadowColor = 'transparent';
    }
  };
}

/** ERA: bright tiles floating over a reflective floor (later Xbox 360 era). */
function era(): Scene {
  const next = random(42);
  const tiles = Array.from({ length: 28 }, (_, i) => ({ column: Math.floor(i / 2), row: i % 2, wide: false, accent: i === 3 || i === 12 || i === 22, tint: next() * .15 }));
  let glow = -1;
  let lastKicks = 0;
  return f => {
    const { ctx, w, h, size, rgb, light, time, energy } = f;
    if (f.kicks !== lastKicks) { glow = Math.floor(next() * tiles.length); lastKicks = f.kicks; }
    const back = ctx.createLinearGradient(0, 0, 0, h);
    back.addColorStop(0, light ? '#ffffff' : '#3a3e44'); back.addColorStop(.62, light ? '#e8ebee' : '#23262a'); back.addColorStop(1, light ? '#cfd4d9' : '#151719');
    ctx.fillStyle = back; ctx.fillRect(0, 0, w, h);
    const halo = ctx.createRadialGradient(w * f.px, h * .35, 0, w * f.px, h * .35, size * .8);
    halo.addColorStop(0, rgba(rgb, light ? .18 : .22)); halo.addColorStop(1, rgba(rgb, 0));
    ctx.fillStyle = halo; ctx.fillRect(0, 0, w, h);
    const unit = size * .16, gap = unit * .09, floor = h * .72;
    const drift = ((time * unit * .12) % ((unit + gap) * tiles.length / 2)) + (f.px - .5) * unit * .8;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < tiles.length; i++) {
        const tile = tiles[i];
        const width = tile.wide ? unit * 2 + gap : unit;
        let x = w * .08 + tile.column * (unit + gap) - drift;
        const span = (tiles.length / 2) * (unit + gap);
        while (x < -width * 2) x += span;
        const lift = (i === glow ? .12 : 0) + Math.sin(time * .8 + i) * .02 + rippleBoost(f, x + width / 2, floor - unit) * .15;
        const y = floor - (tile.row + 1) * (unit + gap) - lift * unit - (f.py - .5) * unit * .2;
        const fill = tile.accent ? rgba(rgb, 1, 10 + lift * 80) : light ? `rgb(${248 - tile.tint * 60}, ${249 - tile.tint * 60}, ${250 - tile.tint * 50})` : `rgb(${92 + tile.tint * 80}, ${96 + tile.tint * 80}, ${102 + tile.tint * 80})`;
        if (pass === 0) {
          ctx.save(); ctx.translate(0, floor * 2); ctx.scale(1, -1);
          ctx.globalAlpha = .18; ctx.fillStyle = fill; roundRect(ctx, x, y, width, unit, unit * .04); ctx.fill();
          ctx.restore(); ctx.globalAlpha = 1;
        } else {
          ctx.shadowColor = 'rgba(0, 0, 0, .25)'; ctx.shadowBlur = unit * .25; ctx.shadowOffsetY = unit * .08;
          ctx.fillStyle = fill; roundRect(ctx, x, y, width, unit, unit * .04); ctx.fill();
          ctx.shadowColor = 'transparent';
          const shine = ctx.createLinearGradient(0, y, 0, y + unit);
          shine.addColorStop(0, `rgba(255, 255, 255, ${.35 + energy * .15})`); shine.addColorStop(.5, 'rgba(255, 255, 255, 0)');
          ctx.fillStyle = shine; roundRect(ctx, x, y, width, unit, unit * .04); ctx.fill();
        }
      }
      if (pass === 0) {
        const fade = ctx.createLinearGradient(0, floor, 0, h);
        fade.addColorStop(0, light ? 'rgba(232, 235, 238, .2)' : 'rgba(35, 38, 42, .2)'); fade.addColorStop(.6, light ? 'rgba(214, 219, 224, 1)' : 'rgba(21, 23, 25, 1)');
        ctx.fillStyle = fade; ctx.fillRect(0, floor, w, h - floor);
      }
    }
    ctx.strokeStyle = light ? 'rgba(255, 255, 255, .9)' : 'rgba(255, 255, 255, .12)'; ctx.lineWidth = Math.max(1, f.scale);
    ctx.beginPath(); ctx.moveTo(0, floor); ctx.lineTo(w, floor); ctx.stroke();
  };
}

/** Failure: a dark, flat wall of tiles that pulse and light up around the pointer (early Xbox One era). */
function failure(): Scene {
  const next = random(2013);
  const cells = Array.from({ length: 400 }, () => ({ phase: next() * Math.PI * 2, accent: next() < .12, shade: next() }));
  return f => {
    const { ctx, w, h, size, rgb, light, time, energy } = f;
    ctx.fillStyle = light ? '#e9ebee' : '#0d0f11'; ctx.fillRect(0, 0, w, h);
    const cell = size / 6.5, gap = Math.max(2, cell * .05), columns = Math.ceil(w / cell) + 2, rows = Math.ceil(h / cell) + 1;
    const scroll = (time * cell * .05) % cell;
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const index = (column + Math.floor(time * .05)) % 20 + row * 20;
        const tile = cells[index % cells.length];
        const x = column * cell - scroll - cell * .5, y = row * cell + (h - rows * cell) / 2;
        const cx = x + cell / 2, cy = y + cell / 2;
        const near = Math.max(0, 1 - Math.hypot(cx - f.px * w, cy - f.py * h) / (size * .35));
        const pulse = .5 + .5 * Math.sin(time * 1.1 + tile.phase);
        const lit = near * .55 + rippleBoost(f, cx, cy) * .7 + pulse * .12 + energy * .05;
        if (tile.accent) ctx.fillStyle = rgba(rgb, .35 + lit * .65, lit * 40);
        else if (light) { const v = 222 - tile.shade * 28 - lit * 30; ctx.fillStyle = `rgb(${v}, ${v + 1}, ${v + 3})`; }
        else { const v = 22 + tile.shade * 14 + lit * 40; ctx.fillStyle = `rgb(${v}, ${v + 2}, ${v + 4})`; }
        ctx.fillRect(x + gap / 2, y + gap / 2, cell - gap, cell - gap);
        if (lit > .2) { ctx.strokeStyle = rgba(rgb, (lit - .2) * .8); ctx.lineWidth = Math.max(1, f.scale * 1.5); ctx.strokeRect(x + gap / 2, y + gap / 2, cell - gap, cell - gap); }
      }
    }
    const shade = ctx.createLinearGradient(0, 0, w, 0);
    shade.addColorStop(0, light ? 'rgba(233, 235, 238, .75)' : 'rgba(13, 15, 17, .8)'); shade.addColorStop(.35, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = shade; ctx.fillRect(0, 0, w, h);
  };
}

/** The End: translucent acrylic cards over soft moving light, with a reveal glow at the pointer (late Xbox One era). */
function theEnd(): Scene {
  const cards = [[.08, .16, .36, .34], [.48, .1, .42, .22], [.48, .36, .2, .3], [.7, .36, .2, .3], [.08, .54, .36, .3]] as const;
  return f => {
    const { ctx, w, h, size, rgb, light, time, energy } = f;
    ctx.fillStyle = light ? '#eef0f3' : '#0c0d10'; ctx.fillRect(0, 0, w, h);
    const lights: [number, number, Rgb, number][] = [
      [.25 + .12 * Math.sin(time * .17), .3 + .1 * Math.cos(time * .21), rgb, .55],
      [.75 + .1 * Math.cos(time * .13), .65 + .12 * Math.sin(time * .19), shifted(rgb), .4],
      [f.px, f.py, rgb, .18 + energy * .2],
    ];
    for (const [x, y, color, alpha] of lights) {
      const blob = ctx.createRadialGradient(x * w, y * h, 0, x * w, y * h, size * .75);
      blob.addColorStop(0, rgba(color, light ? alpha * .6 : alpha)); blob.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = blob; ctx.fillRect(0, 0, w, h);
    }
    const parallaxX = (f.px - .5) * size * .03, parallaxY = (f.py - .5) * size * .03;
    for (const [cx, cy, cw, ch] of cards) {
      const x = cx * w + parallaxX, y = cy * h + parallaxY, width = cw * w, height = ch * h, radius = size * .012;
      ctx.fillStyle = light ? 'rgba(255, 255, 255, .45)' : 'rgba(255, 255, 255, .06)';
      roundRect(ctx, x, y, width, height, radius); ctx.fill();
      ctx.save(); roundRect(ctx, x, y, width, height, radius); ctx.clip();
      const reveal = ctx.createRadialGradient(f.px * w, f.py * h, 0, f.px * w, f.py * h, size * .25);
      reveal.addColorStop(0, `rgba(255, 255, 255, ${light ? .35 : .12 + energy * .08})`); reveal.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = reveal; ctx.fillRect(x, y, width, height);
      ctx.restore();
      const edge = ctx.createRadialGradient(f.px * w, f.py * h, 0, f.px * w, f.py * h, size * .3);
      edge.addColorStop(0, light ? 'rgba(255, 255, 255, 1)' : `rgba(255, 255, 255, ${.55 + energy * .3})`); edge.addColorStop(1, light ? 'rgba(255, 255, 255, .5)' : 'rgba(255, 255, 255, .08)');
      ctx.strokeStyle = edge; ctx.lineWidth = Math.max(1, f.scale * 1.2);
      roundRect(ctx, x + .5, y + .5, width - 1, height - 1, radius); ctx.stroke();
      const wave = rippleBoost(f, x + width / 2, y + height / 2);
      if (wave > .02) { ctx.strokeStyle = rgba(rgb, wave); ctx.lineWidth = size * .004; roundRect(ctx, x, y, width, height, radius); ctx.stroke(); }
    }
  };
}

/** Seriesous: accent light flowing beneath a black, dotted surface (Xbox Series X|S era). */
function seriesous(): Scene {
  return f => {
    const { ctx, w, h, size, rgb, light, time, energy } = f;
    ctx.fillStyle = light ? '#e6e8e9' : '#030404'; ctx.fillRect(0, 0, w, h);
    const sources: [number, number, number, number][] = [
      [.5 + .3 * Math.sin(time * .23), .55 + .25 * Math.sin(time * .31 + 1), .42, .9],
      [.5 + .35 * Math.cos(time * .17 + 2), .4 + .3 * Math.cos(time * .27), .3, .7],
      [f.px, f.py, .22, .45 + energy * .4],
    ];
    const under = ctx.createRadialGradient(w / 2, h * .6, 0, w / 2, h * .6, size * .9);
    under.addColorStop(0, rgba(rgb, light ? .14 : .12)); under.addColorStop(1, rgba(rgb, 0));
    ctx.fillStyle = under; ctx.fillRect(0, 0, w, h);
    const step = Math.max(6, size / 34), radius = step * .26;
    for (let y = step / 2; y < h; y += step) {
      for (let x = (Math.round(y / step) % 2) * step / 2; x < w; x += step) {
        let lightLevel = 0;
        for (const [sx, sy, reach, strength] of sources) {
          const dx = (x - sx * w) / (size * reach), dy = (y - sy * h) / (size * reach);
          lightLevel += Math.exp(-(dx * dx + dy * dy) * 2) * strength;
        }
        lightLevel += rippleBoost(f, x, y) * .8;
        if (lightLevel < .03) { ctx.fillStyle = light ? 'rgba(0, 0, 0, .1)' : 'rgba(255, 255, 255, .035)'; }
        else ctx.fillStyle = rgba(rgb, Math.min(1, lightLevel) * (light ? .85 : 1), lightLevel * 60);
        ctx.beginPath(); ctx.arc(x, y, radius * (light ? 1 : .9 + Math.min(.4, lightLevel * .3)), 0, Math.PI * 2); ctx.fill();
      }
    }
    const vignette = ctx.createRadialGradient(w / 2, h / 2, size * .3, w / 2, h / 2, Math.hypot(w, h) * .6);
    vignette.addColorStop(0, 'rgba(0, 0, 0, 0)'); vignette.addColorStop(1, light ? 'rgba(230, 232, 233, .7)' : 'rgba(0, 0, 0, .75)');
    ctx.fillStyle = vignette; ctx.fillRect(0, 0, w, h);
  };
}

const scenes: Partial<Record<BackgroundKind, () => Scene>> = { fusion, metal, era, failure, 'the-end': theEnd, seriesous };

export function ReactiveBackground({ kind, motion }: { kind: BackgroundKind; motion: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current, ctx = canvas?.getContext('2d'), make = scenes[kind];
    if (!canvas || !ctx || !make) return;
    const scene = make();
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const animate = motion && !reduced;
    const pointer = { x: .5, y: .5, tx: .5, ty: .5 };
    const frame: Frame = { ctx, w: 1, h: 1, size: 1, scale: 1, time: animate ? 0 : 8, dt: 0, px: .5, py: .5, energy: .35, ripples: [], rgb: accentRgb(), light: document.documentElement.dataset.theme === 'light', animate, kicks: 0 };
    let last = performance.now(), handle = 0, pending = false;
    function resize() {
      frame.scale = Math.min(window.devicePixelRatio || 1, 1.5) * .75;
      frame.w = canvas!.width = Math.max(1, Math.round(window.innerWidth * frame.scale));
      frame.h = canvas!.height = Math.max(1, Math.round(window.innerHeight * frame.scale));
      frame.size = Math.min(frame.w, frame.h);
      request();
    }
    function step(now: number) {
      handle = 0;
      if (animate && now - last < FRAME_MS) { handle = requestAnimationFrame(step); return; }
      const dt = Math.min(.1, (now - last) / 1000); last = now;
      if (animate) {
        frame.time += dt; frame.dt = dt;
        pointer.x += (pointer.tx - pointer.x) * .08; pointer.y += (pointer.ty - pointer.y) * .08;
        for (const ripple of frame.ripples) ripple.age += dt * .7;
        while (frame.ripples.length && frame.ripples[0].age >= 1) frame.ripples.shift();
        frame.energy += (.35 - frame.energy) * Math.min(1, dt * 1.5);
      } else { frame.dt = 0; frame.ripples.length = 0; pointer.x = pointer.tx; pointer.y = pointer.ty; }
      frame.px = pointer.x; frame.py = pointer.y;
      ctx!.save(); ctx!.globalCompositeOperation = 'source-over'; ctx!.globalAlpha = 1;
      scene(frame);
      ctx!.restore();
      pending = false;
      if (animate && !document.hidden) handle = requestAnimationFrame(step);
    }
    function request() { if (pending || handle) return; pending = true; handle = requestAnimationFrame(step); }
    function kick(strength: number, x = pointer.tx, y = pointer.ty, count = false) {
      frame.energy = Math.min(1.4, frame.energy + strength * .5);
      if (count) frame.kicks += 1;
      if (animate) { frame.ripples.push({ x, y, age: 0, strength }); if (frame.ripples.length > 8) frame.ripples.shift(); }
      request();
    }
    const onMove = (event: PointerEvent) => { pointer.tx = event.clientX / window.innerWidth; pointer.ty = event.clientY / window.innerHeight; frame.energy = Math.min(1.4, frame.energy + .01); request(); };
    const onDown = (event: PointerEvent) => kick(1, event.clientX / window.innerWidth, event.clientY / window.innerHeight, true);
    const onKey = (event: KeyboardEvent) => kick(.6, .5, .5, ['Enter', ' ', 'Tab', 'ArrowLeft', 'ArrowRight'].includes(event.key));
    const onWheel = () => kick(.25, .5, .5);
    const onFocus = (event: FocusEvent) => {
      const box = event.target instanceof Element ? event.target.getBoundingClientRect() : undefined;
      if (box?.width) kick(.45, (box.left + box.width / 2) / window.innerWidth, (box.top + box.height / 2) / window.innerHeight);
    };
    const onTheme = () => { frame.rgb = accentRgb(); frame.light = document.documentElement.dataset.theme === 'light'; request(); };
    const onVisible = () => { if (!document.hidden) { last = performance.now(); request(); } };
    const observer = new MutationObserver(onTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style'] });
    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('keydown', onKey);
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('focusin', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelAnimationFrame(handle); observer.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('focusin', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [kind, motion]);
  return <canvas ref={canvasRef} className="fusion-canvas" />;
}
