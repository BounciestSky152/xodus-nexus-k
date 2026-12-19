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

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
/** Smooth 0..1 ramp from a to b (a may be greater than b for a falling ramp). */
const ramp = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = ([r, g, b]: Rgb, t: number, to = 255): Rgb => [r + (to - r) * t, g + (to - g) * t, b + (to - b) * t];
const scaled = ([r, g, b]: Rgb, k: number): Rgb => [r * k, g * k, b * k];

/** Soft haze: tileable value noise, tinted once per accent/theme and scrolled as an image. */
function hazeTexture(rgb: Rgb, light: boolean): HTMLCanvasElement {
  const W = 256, H = 128, canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const c = canvas.getContext('2d')!, image = c.createImageData(W, H), next = random(0x4a2e);
  const octaves = [[6, 3, .6], [12, 6, .28], [24, 12, .12]] as const;
  const lattices = octaves.map(([gx, gy]) => Array.from({ length: gx * gy }, next));
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const tint = light ? [255, 255, 255] : scaled(rgb, .32).map(v => v + 8);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = 0;
    octaves.forEach(([gx, gy, weight], o) => {
      const fx = x / W * gx, fy = y / H * gy, ix = Math.floor(fx), iy = Math.floor(fy), tx = smooth(fx - ix), ty = smooth(fy - iy);
      const at = (i: number, j: number) => lattices[o][(j % gy) * gx + (i % gx)];
      const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * tx, bottom = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * tx;
      v += (top + (bottom - top) * ty) * weight;
    });
    const i = (y * W + x) * 4;
    image.data[i] = tint[0]; image.data[i + 1] = tint[1]; image.data[i + 2] = tint[2];
    image.data[i + 3] = clamp01((v - .38) * 2.1) * 255;
  }
  c.putImageData(image, 0, 0);
  return canvas;
}

/**
 * Fusion (original Xbox era): a plasma core in a hazy chamber, fed by ribbed glass conduits that spiral
 * in from the dark over a honeycomb floor. Energy beads run down the conduits into the core. Moving the
 * pointer orbits the camera; clicks and keys send a surge down every conduit, flare the core, and light
 * the floor tiles under the click.
 */
function fusion(): Scene {
  type Pulse = { s: number; speed: number; strength: number };
  type Point = { x: number; y: number; z: number; k: number };
  const next = random(0x5eed);
  const D = 6.6, FLOOR = -1.75, CORE = .62, HEX = .46, SAMPLES = 72, CHUNK = 4;
  const tubes = Array.from({ length: 7 }, (_, i) => {
    const endY = (next() - .5) * .75;
    return {
      start: i / 7 * Math.PI * 2 + (next() - .5) * .6, reach: 4.4 + next() * 2.6, height: -1.2 + next() * 3, endY,
      endR: Math.sqrt(CORE * CORE - endY * endY) * .95, turns: (.3 + next() * .35) * (i % 2 ? -1 : 1),
      radius: .06 + next() * .03, phase: next() * 10, timer: next() * 2,
      pulses: [0, 1, 2].map(() => ({ s: next(), speed: .2, strength: .8 })) as Pulse[],
    };
  });
  const cells: { x: number; z: number; d: number; seed: number; corners: [number, number][] }[] = [];
  for (let q = -13; q <= 13; q++) for (let r = -13; r <= 13; r++) {
    const x = HEX * Math.sqrt(3) * (q + r / 2), z = HEX * 1.5 * r, d = Math.hypot(x, z);
    if (d < 8) cells.push({ x, z, d, seed: next() * 100, corners: Array.from({ length: 6 }, (_, k) => [x + Math.cos(Math.PI / 6 + k * Math.PI / 3) * HEX * .9, z + Math.sin(Math.PI / 6 + k * Math.PI / 3) * HEX * .9] as [number, number]) });
  }
  const motes = Array.from({ length: 80 }, () => ({ a: next() * Math.PI * 2, r: 1 + next() * 4.5, y: FLOOR + next() * 4.6, size: .6 + next() * 1.1, twinkle: next() * 6 }));
  const blobs = Array.from({ length: 3 }, (_, i) => ({ speed: .35 + i * .13, phase: i * 2.1, size: .42 + next() * .2 }));
  const arcs = Array.from({ length: 5 }, (_, i) => ({ angle: i / 5 * Math.PI * 2 + next() * 1.2, speed: (.25 + next() * .6) * (next() < .5 ? -1 : 1), bend: (.35 + next() * .8) * (next() < .5 ? -1 : 1), reach: .6 + next() * .35, phase: next() * 10, flicker: 4 + next() * 5 }));
  const floods = new WeakMap<Ripple, { x: number; z: number }>();
  let haze: HTMLCanvasElement | undefined, hazeKey = '', flare = 0;

  return f => {
    const { ctx, w, h, size, rgb, light, time, dt, energy } = f;
    const glow: GlobalCompositeOperation = light ? 'source-over' : 'lighter';
    const bright = mix(rgb, .6), vivid = rgb.map(v => Math.min(255, v * 1.18)) as Rgb, hot = mix(rgb, .78);
    const key = `${rgb.join()}|${light}`;
    if (key !== hazeKey) { haze = hazeTexture(rgb, light); hazeKey = key; }

    // Camera: a slow orbit, steered by the pointer.
    const yaw = time * .03 + (f.px - .5) * .6, pitch = .17 + (f.py - .5) * .16;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const F = size * 1.32, ox = w / 2, oy = h * .47;
    const project = (x: number, y: number, z: number): Point => {
      const x1 = x * cy + z * sy, z1 = -x * sy + z * cy, y2 = y * cp + z1 * sp, z2 = -y * sp + z1 * cp + D, k = F / Math.max(.3, z2);
      return { x: ox + x1 * k, y: oy - y2 * k, z: z2, k };
    };
    const floorAt = (sx: number, sy2: number) => {
      const dx = (sx - ox) / F, dy = -(sy2 - oy) / F, dirY = dy * cp - sp, dirZ = dy * sp + cp;
      if (dirY > -.01) return { x: 0, z: 0 };
      const t = (FLOOR - D * sp) / dirY, x1 = dx * t, z1 = -D * cp + dirZ * t;
      return t > 0 && t < 40 ? { x: x1 * cy - z1 * sy, z: x1 * sy + z1 * cy } : { x: 0, z: 0 };
    };

    // Energy: ambient beads, a surge down every conduit per click or key, and the core's flare.
    for (const ripple of f.ripples) if (!floods.has(ripple)) {
      floods.set(ripple, floorAt(ripple.x * w, ripple.y * h));
      for (const tube of tubes) tube.pulses.push({ s: next() * .06, speed: .5 + next() * .2, strength: .9 + ripple.strength * .8 });
      flare = Math.min(2, flare + ripple.strength * .25);
    }
    for (const tube of tubes) {
      tube.timer -= dt;
      if (dt && tube.timer <= 0) { tube.pulses.push({ s: 0, speed: .16 + next() * .08, strength: .6 + next() * .4 }); tube.timer = 1.8 + next() * 2.6; }
      for (const pulse of tube.pulses) pulse.s += pulse.speed * dt * (.55 + energy * .7);
      for (const done of tube.pulses.filter(pulse => pulse.s >= 1)) flare = Math.min(2, flare + done.strength * .1);
      tube.pulses = tube.pulses.filter(pulse => pulse.s < 1).slice(-10);
    }
    flare *= Math.exp(-dt * 1.7);
    const charge = .75 + energy * .35 + flare * .45;

    // Chamber: deep gradient, a glow around the core, and haze behind everything.
    const core = project(0, 0, 0), R = CORE * core.k * (1 + .025 * Math.sin(time * 2.1) + flare * .05);
    const horizon = clamp01((oy - sp / cp * F) / h);
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    if (light) { sky.addColorStop(0, '#f3f6f1'); sky.addColorStop(horizon, rgba(mix(rgb, .82), 1)); sky.addColorStop(1, '#d4ddd0'); }
    else { sky.addColorStop(0, rgba(scaled(rgb, .03), 1)); sky.addColorStop(horizon, rgba(scaled(rgb, .13), 1)); sky.addColorStop(1, rgba(scaled(rgb, .04), 1)); }
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
    const aura = ctx.createRadialGradient(core.x, core.y, 0, core.x, core.y, size * .95);
    aura.addColorStop(0, rgba(rgb, (light ? .22 : .2) * charge)); aura.addColorStop(1, rgba(rgb, 0));
    ctx.globalCompositeOperation = glow; ctx.fillStyle = aura; ctx.fillRect(0, 0, w, h);
    const drawHaze = (alpha: number, speed: number, stretch: number, y: number) => {
      if (!haze) return;
      const width = w * stretch, offset = (time * speed * w) % width;
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = alpha;
      ctx.drawImage(haze, -offset, y, width, h); ctx.drawImage(haze, width - offset, y, width, h);
      ctx.globalAlpha = 1;
    };
    drawHaze(light ? .55 : .7, .006, 1.6, -h * .08);

    // Honeycomb floor: tiles fade with distance, drift with glowing patches, pool light under the core
    // and flicker on where you click.
    const pool = project(0, FLOOR, 0);
    ctx.save(); ctx.translate(pool.x, pool.y); ctx.scale(1, .32);
    const poolLight = ctx.createRadialGradient(0, 0, 0, 0, 0, size * .55);
    poolLight.addColorStop(0, rgba(rgb, (light ? .3 : .32) * charge)); poolLight.addColorStop(1, rgba(rgb, 0));
    ctx.globalCompositeOperation = glow; ctx.fillStyle = poolLight; ctx.beginPath(); ctx.arc(0, 0, size * .55, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    const outlines: Path2D[] = Array.from({ length: 5 }, () => new Path2D());
    ctx.globalCompositeOperation = glow;
    for (const cell of cells) {
      const corners = cell.corners.map(([x, z]) => project(x, FLOOR, z));
      const near = Math.min(...corners.map(point => point.z));
      if (near < 1.3) continue;
      const fade = ramp(2, 4.4, near) * ramp(8, 4.5, cell.d) * ramp(15, 9, corners[0].z);
      if (fade < .02) continue;
      const tile = new Path2D();
      corners.forEach((point, i) => i ? tile.lineTo(point.x, point.y) : tile.moveTo(point.x, point.y));
      tile.closePath();
      outlines[Math.min(4, Math.floor(fade * 5))].addPath(tile);
      const drift = ramp(.7, 1, .5 + .5 * Math.sin(cell.x * .75 + time * .4) * Math.sin(cell.z * .6 - time * .28 + cell.seed * .04)) * .35;
      let lit = drift + Math.exp(-cell.d * cell.d / 3) * .45 * charge, flash = 0;
      for (const ripple of f.ripples) {
        const origin = floods.get(ripple);
        if (!origin) continue;
        const reach = .7 + ripple.age * 4.4, distance = Math.hypot(cell.x - origin.x, cell.z - origin.z);
        flash += ripple.strength * (1 - ripple.age) ** 1.2 * ramp(reach, reach * .4, distance) * (.6 + .4 * Math.sin(cell.seed + ripple.age * 24));
      }
      if (lit * fade > .02) { ctx.fillStyle = rgba(light ? scaled(rgb, .8) : rgb, Math.min(.6, lit * fade * (light ? .28 : .34))); ctx.fill(tile); }
      if (flash * fade > .02) { ctx.fillStyle = rgba(light ? scaled(rgb, .9) : vivid, Math.min(.8, flash * fade * (light ? .5 : .6))); ctx.fill(tile); }
    }
    ctx.lineWidth = Math.max(1, size * .0016);
    outlines.forEach((path, level) => { ctx.strokeStyle = rgba(light ? scaled(rgb, .55) : rgb, (level + 1) / 5 * (light ? .3 : .26)); ctx.stroke(path); });

    // Light shafts from the core.
    const shafts = ctx.createRadialGradient(core.x, core.y, R * .6, core.x, core.y, size * 1.2);
    shafts.addColorStop(0, rgba(light ? rgb : bright, (light ? .05 : .065) * charge)); shafts.addColorStop(1, rgba(rgb, 0));
    ctx.fillStyle = shafts; ctx.globalCompositeOperation = glow;
    for (let k = 0; k < 9; k++) {
      const angle = Math.PI * (1.12 + k / 8 * .76) + Math.sin(time * .07 + k * 1.7) * .06, spread = .022 + .018 * (1 + Math.sin(k * 2.3 + time * .35)), length = size * (1 + .3 * Math.sin(k * 3.1));
      ctx.beginPath(); ctx.moveTo(core.x, core.y);
      ctx.lineTo(core.x + Math.cos(angle - spread) * length, core.y + Math.sin(angle - spread) * length);
      ctx.lineTo(core.x + Math.cos(angle + spread) * length, core.y + Math.sin(angle + spread) * length);
      ctx.closePath(); ctx.fill();
    }

    // Conduits, cut into short pieces and depth-sorted so they pass behind and in front of the core.
    type Piece = { tube: typeof tubes[number]; points: Point[]; normals: [number, number][]; widths: number[]; lengths: number[]; from: number; to: number; z: number };
    const pieces: Piece[] = [];
    for (const tube of tubes) {
      const points = Array.from({ length: SAMPLES + 1 }, (_, i) => {
        const s = i / SAMPLES, e = 1 - (1 - s) ** 1.7, sway = Math.sin(time * .3 + tube.phase) * .07 * (1 - s);
        const angle = tube.start + tube.turns * Math.PI * 2 * e + sway, wave = .1 * Math.sin(s * 10 - time * 1.2 + tube.phase) * (1 - s) ** 2;
        const radius = tube.reach + (tube.endR - tube.reach) * e + wave;
        return project(Math.cos(angle) * radius, tube.height * (1 - s) ** 1.5 + tube.endY * s + wave, Math.sin(angle) * radius);
      });
      const normals = points.map((_, i) => {
        const a = points[Math.max(0, i - 1)], b = points[Math.min(SAMPLES, i + 1)], dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy) || 1;
        const nx = -dy / length, ny = dx / length;
        return (nx * -.45 + ny * -.9 >= 0 ? [nx, ny] : [-nx, -ny]) as [number, number];
      });
      // Half-width at every point (perspective and a taper toward the core), and screen distance along
      // the conduit, so the energy dashes run continuously across pieces.
      const widths = points.map((point, i) => tube.radius * point.k * (1 - .3 * i / SAMPLES));
      const lengths = points.map(() => 0);
      for (let i = 1; i <= SAMPLES; i++) lengths[i] = lengths[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
      for (let from = 0; from < SAMPLES; from += CHUNK) {
        const to = Math.min(SAMPLES, from + CHUNK), slice = points.slice(from, to + 1);
        if (slice.some(point => point.z < .9)) continue;
        pieces.push({ tube, points, normals, widths, lengths, from, to, z: slice.reduce((sum, point) => sum + point.z, 0) / slice.length });
      }
    }
    pieces.sort((a, b) => b.z - a.z);
    /** A line along the piece, `offset` half-widths to the lit side (0 is the centre line). */
    const trace = ({ points, normals, widths, from, to }: Piece, offset = 0) => {
      ctx.beginPath();
      for (let i = from; i <= to; i++) { const point = points[i], [nx, ny] = normals[i], d = widths[i] * offset; if (i === from) ctx.moveTo(point.x + nx * d, point.y + ny * d); else ctx.lineTo(point.x + nx * d, point.y + ny * d); }
    };
    /** The piece as a filled band `scale` half-widths wide, tapering smoothly from point to point. */
    const band = ({ points, normals, widths, from, to }: Piece, scale: number) => {
      ctx.beginPath();
      for (let i = from; i <= to; i++) { const point = points[i], [nx, ny] = normals[i], d = widths[i] * scale; if (i === from) ctx.moveTo(point.x + nx * d, point.y + ny * d); else ctx.lineTo(point.x + nx * d, point.y + ny * d); }
      for (let i = to; i >= from; i--) { const point = points[i], [nx, ny] = normals[i], d = widths[i] * scale; ctx.lineTo(point.x - nx * d, point.y - ny * d); }
      ctx.closePath();
    };
    /**
     * Draws a depth group in passes: every opaque body first, then glass walls, then the glowing fluid,
     * highlights and beads. Light never gets cut by a neighbouring piece's body, so the conduits read as
     * one smooth glass tube, and crossing conduits look like glass in front of glass.
     */
    const drawGroup = (group: Piece[]) => {
      const items = group.map(piece => ({ piece, width: piece.widths[(piece.from + piece.to) >> 1] }));
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = rgba(light ? mix(rgb, .72) : scaled(rgb, .17), 1);
      for (const { piece } of items) { band(piece, 1.02); ctx.fill(); }
      ctx.lineCap = 'butt'; ctx.strokeStyle = rgba(light ? scaled(rgb, .55) : mix(rgb, .2), light ? .75 : .6);
      for (const { piece, width } of items) { ctx.lineWidth = Math.max(.8, width * .14); trace(piece, .94); ctx.stroke(); trace(piece, -.94); ctx.stroke(); }
      ctx.globalCompositeOperation = glow;
      for (const { piece, width } of items) { trace(piece); ctx.lineWidth = width * 3.4; ctx.strokeStyle = rgba(rgb, (light ? .05 : .07) * charge); ctx.stroke(); }
      ctx.fillStyle = rgba(light ? scaled(rgb, .82) : vivid, light ? .62 : .5);
      for (const { piece } of items) { band(piece, .56); ctx.fill(); }
      ctx.strokeStyle = rgba(light ? mix(rgb, .25) : hot, light ? .45 : .5);
      for (const { piece, width } of items) { trace(piece); ctx.lineWidth = Math.max(.8, width * .26); ctx.stroke(); }
      // Energy flowing toward the core: soft pulses of light, phased by distance along the conduit.
      const speed = time * size * (.05 + energy * .06);
      ctx.lineCap = 'round'; ctx.strokeStyle = rgba(light ? rgb : hot, light ? .22 : .2);
      for (const { piece, width } of items) {
        const dash = Math.max(8, width * 7);
        ctx.setLineDash([dash, dash * 1.3]); ctx.lineDashOffset = speed - piece.lengths[piece.from];
        trace(piece); ctx.lineWidth = width * 1; ctx.stroke();
      }
      ctx.setLineDash([]); ctx.lineDashOffset = 0; ctx.lineCap = 'butt';
      ctx.globalCompositeOperation = 'source-over'; ctx.strokeStyle = `rgba(255, 255, 255, ${light ? .75 : .22})`;
      for (const { piece, width } of items) { trace(piece, .55); ctx.lineWidth = Math.max(.8, width * .18); ctx.stroke(); }
      // Faint glass rings along each conduit.
      ctx.strokeStyle = rgba(light ? scaled(rgb, .5) : mix(rgb, .35), light ? .45 : .4);
      for (const { piece, width } of items) for (let i = piece.from; i < piece.to; i++) if (i % 16 === 8) {
        const point = piece.points[i], [nx, ny] = piece.normals[i], reach = width * 1.08;
        ctx.lineWidth = Math.max(1, width * .26);
        ctx.beginPath(); ctx.moveTo(point.x - nx * reach, point.y - ny * reach); ctx.lineTo(point.x + nx * reach, point.y + ny * reach); ctx.stroke();
      }
      // Energy beads, and the sockets where conduits meet the core.
      ctx.globalCompositeOperation = glow;
      for (const { piece: { tube, points, from, to }, width } of items) {
        for (const pulse of tube.pulses) {
          const at = pulse.s * SAMPLES;
          if (at < from || at >= to) continue;
          const i = Math.floor(at), t = at - i, a = points[i], b = points[Math.min(SAMPLES, i + 1)];
          const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, radius = width * (1.4 + pulse.strength);
          const bead = ctx.createRadialGradient(x, y, 0, x, y, radius);
          bead.addColorStop(0, light ? 'rgba(255, 255, 255, .95)' : 'rgba(245, 255, 240, .95)'); bead.addColorStop(.35, rgba(light ? rgb : bright, .75)); bead.addColorStop(1, rgba(rgb, 0));
          ctx.fillStyle = bead; ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill();
        }
        if (to === SAMPLES) {
          const end = points[SAMPLES], radius = width * 4 * (1 + flare * .35);
          const socket = ctx.createRadialGradient(end.x, end.y, 0, end.x, end.y, radius);
          socket.addColorStop(0, rgba(bright, .7 * charge)); socket.addColorStop(1, rgba(rgb, 0));
          ctx.fillStyle = socket; ctx.beginPath(); ctx.arc(end.x, end.y, radius, 0, Math.PI * 2); ctx.fill();
        }
      }
    };
    const drawCore = () => {
      const halo = ctx.createRadialGradient(core.x, core.y, R * .4, core.x, core.y, R * 3.8);
      halo.addColorStop(0, rgba(bright, (light ? .38 : .5) * charge)); halo.addColorStop(.3, rgba(rgb, .18 * charge)); halo.addColorStop(1, rgba(rgb, 0));
      ctx.globalCompositeOperation = glow; ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(core.x, core.y, R * 3.8, 0, Math.PI * 2); ctx.fill();
      // Shell: opaque, so conduits behind the core stay hidden.
      const shell = ctx.createRadialGradient(core.x - R * .18, core.y - R * .22, R * .1, core.x, core.y, R);
      if (light) { shell.addColorStop(0, rgba(mix(rgb, .7), 1)); shell.addColorStop(.6, rgba(mix(rgb, .25), 1)); shell.addColorStop(1, rgba(scaled(rgb, .62), 1)); }
      else { shell.addColorStop(0, rgba(scaled(rgb, .7), 1)); shell.addColorStop(.6, rgba(scaled(rgb, .32), 1)); shell.addColorStop(1, rgba(scaled(rgb, .16), 1)); }
      ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = shell; ctx.beginPath(); ctx.arc(core.x, core.y, R, 0, Math.PI * 2); ctx.fill();
      ctx.save(); ctx.beginPath(); ctx.arc(core.x, core.y, R, 0, Math.PI * 2); ctx.clip();
      ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';
      for (const blob of blobs) {
        const x = core.x + Math.cos(time * blob.speed + blob.phase) * R * .38, y = core.y + Math.sin(time * blob.speed * 1.3 + blob.phase) * R * .34, radius = R * blob.size * (1 + flare * .2);
        const plasma = ctx.createRadialGradient(x, y, 0, x, y, radius);
        plasma.addColorStop(0, rgba(light ? rgb : vivid, (light ? .35 : .45) * charge)); plasma.addColorStop(1, rgba(rgb, 0));
        ctx.fillStyle = plasma; ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
      }
      // Plasma arcs: bent filaments from the heart of the core to its shell, crackling with the energy.
      ctx.lineCap = 'round';
      for (const arc of arcs) {
        const angle = arc.angle + time * arc.speed, jitter = Math.sin(time * 9 + arc.phase) * .14 * (energy + flare), reach = R * (arc.reach + .08 * Math.sin(time * 2.3 + arc.phase));
        const strength = charge * (.45 + .55 * Math.sin(time * arc.flicker + arc.phase) ** 2);
        const ex = core.x + Math.cos(angle) * reach, ey = core.y + Math.sin(angle) * reach * .9;
        const bend = angle + arc.bend + jitter, mx = core.x + Math.cos(bend) * R * .55, my = core.y + Math.sin(bend) * R * .5;
        ctx.beginPath(); ctx.moveTo(core.x, core.y); ctx.quadraticCurveTo(mx, my, ex, ey);
        ctx.lineWidth = Math.max(1, R * .09); ctx.strokeStyle = rgba(light ? scaled(rgb, .75) : vivid, .35 * strength); ctx.stroke();
        ctx.lineWidth = Math.max(.8, R * .028); ctx.strokeStyle = rgba(light ? scaled(rgb, .45) : hot, (light ? .8 : .85) * strength); ctx.stroke();
      }
      const heart = ctx.createRadialGradient(core.x, core.y, 0, core.x, core.y, R * .5 * (1 + flare * .3));
      heart.addColorStop(0, light ? rgba(mix(rgb, .55), .95) : 'rgba(250, 255, 245, 1)'); heart.addColorStop(.3, rgba(light ? rgb : hot, .8 * charge)); heart.addColorStop(1, rgba(rgb, 0));
      ctx.fillStyle = heart; ctx.fillRect(core.x - R, core.y - R, R * 2, R * 2);
      ctx.restore();
      const rim = ctx.createRadialGradient(core.x, core.y, R * .7, core.x, core.y, R * 1.04);
      rim.addColorStop(0, rgba(bright, 0)); rim.addColorStop(.75, rgba(bright, .12 * charge)); rim.addColorStop(.95, rgba(hot, .6 * charge)); rim.addColorStop(1, rgba(hot, 0));
      ctx.globalCompositeOperation = glow; ctx.fillStyle = rim; ctx.beginPath(); ctx.arc(core.x, core.y, R * 1.04, 0, Math.PI * 2); ctx.fill();
      if (light) {
        ctx.save(); ctx.translate(core.x - R * .34, core.y - R * .42); ctx.rotate(-.55); ctx.scale(1, .55);
        const shine = ctx.createRadialGradient(0, 0, 0, 0, 0, R * .3);
        shine.addColorStop(0, 'rgba(255, 255, 255, .55)'); shine.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = shine; ctx.beginPath(); ctx.arc(0, 0, R * .3, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    };
    drawGroup(pieces.filter(piece => piece.z > core.z));
    drawCore();
    drawGroup(pieces.filter(piece => piece.z <= core.z));

    // Drifting motes, then foreground haze and a vignette.
    ctx.globalCompositeOperation = glow;
    for (const mote of motes) {
      mote.a += dt * (.03 + energy * .12) / (mote.r * .4 + .5); mote.y += dt * .05;
      if (mote.y > 3) mote.y = FLOOR + .05;
      const point = project(Math.cos(mote.a) * mote.r, mote.y, Math.sin(mote.a) * mote.r);
      if (point.z < 1) continue;
      const alpha = (.3 + .3 * Math.sin(time * 1.3 + mote.twinkle)) * ramp(13, 8, point.z);
      ctx.fillStyle = rgba(light ? scaled(rgb, .7) : bright, alpha * (light ? .8 : 1));
      ctx.beginPath(); ctx.arc(point.x, point.y, Math.max(.7, .016 * mote.size * point.k), 0, Math.PI * 2); ctx.fill();
    }
    drawHaze(light ? .3 : .22, -.004, 2.3, h * .12);
    const vignette = ctx.createRadialGradient(w / 2, h / 2, size * .35, w / 2, h / 2, Math.hypot(w, h) * .62);
    vignette.addColorStop(0, 'rgba(0, 0, 0, 0)'); vignette.addColorStop(1, light ? 'rgba(40, 60, 40, .16)' : 'rgba(0, 0, 0, .6)');
    ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = vignette; ctx.fillRect(0, 0, w, h);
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
