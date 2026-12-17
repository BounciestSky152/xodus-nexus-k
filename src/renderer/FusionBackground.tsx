import { useEffect, useRef } from 'react';

/**
 * "Fusion": a reactive background in the spirit of early-2000s console
 * dashboards. A glowing core sits inside looping energy tubes; it leans toward
 * the pointer, and clicks, keys, wheel and focus changes send pulses through it.
 * Colors follow the accent and theme; Motion off draws still frames that only
 * update on input.
 */
type Spark = { angle: number; radius: number; speed: number; size: number; life: number };
type Ripple = { x: number; y: number; age: number; strength: number };

const TUBES = 7;
const SPARKS = 70;
const FRAME_MS = 1000 / 30;

function accentRgb(): [number, number, number] {
  const value = getComputedStyle(document.documentElement).getPropertyValue('--accent-rgb');
  const parts = value.split(',').map(part => Number(part.trim()));
  return parts.length === 3 && parts.every(Number.isFinite) ? parts as [number, number, number] : [101, 169, 69];
}

export function FusionBackground({ motion }: { motion: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const animate = motion && !reduced;
    let width = 0, height = 0, scale = 1;
    let color = accentRgb();
    let light = document.documentElement.dataset.theme === 'light';
    const pointer = { x: .5, y: .5, tx: .5, ty: .5 };
    let energy = .35;
    const ripples: Ripple[] = [];
    const sparks: Spark[] = Array.from({ length: SPARKS }, () => ({
      angle: Math.random() * Math.PI * 2, radius: .1 + Math.random() * .5,
      speed: (Math.random() * .6 + .2) * (Math.random() < .5 ? -1 : 1), size: Math.random() * 1.6 + .6, life: Math.random(),
    }));
    let time = animate ? 0 : 8;
    let last = performance.now();
    let frame = 0;
    let pending = false;

    function resize() {
      scale = Math.min(window.devicePixelRatio || 1, 1.5) * .75;
      width = Math.max(1, Math.round(window.innerWidth * scale));
      height = Math.max(1, Math.round(window.innerHeight * scale));
      canvas!.width = width; canvas!.height = height;
      request();
    }
    const rgba = (alpha: number, boost = 0) =>
      `rgba(${Math.min(255, color[0] + boost)}, ${Math.min(255, color[1] + boost)}, ${Math.min(255, color[2] + boost)}, ${alpha})`;

    function draw() {
      const ctx = context!;
      const size = Math.min(width, height);
      pointer.x += (pointer.tx - pointer.x) * .06;
      pointer.y += (pointer.ty - pointer.y) * .06;
      const cx = width * (.5 + (pointer.x - .5) * .18);
      const cy = height * (.5 + (pointer.y - .5) * .18);

      ctx.globalCompositeOperation = 'source-over';
      const base = ctx.createRadialGradient(cx, cy, 0, width / 2, height / 2, Math.hypot(width, height) * .6);
      if (light) { base.addColorStop(0, rgba(.28, 120)); base.addColorStop(.45, '#eef2ec'); base.addColorStop(1, '#dfe5dc'); }
      else { base.addColorStop(0, rgba(.22)); base.addColorStop(.35, '#061006'); base.addColorStop(1, '#010301'); }
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, width, height);

      ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';
      // Faint orbit rings, like a dashboard's floor of light.
      ctx.lineWidth = Math.max(1, size * .002);
      for (let ring = 1; ring <= 5; ring++) {
        ctx.strokeStyle = rgba((light ? .1 : .06) * (1 - ring / 7));
        ctx.beginPath();
        ctx.ellipse(cx, cy + size * .05, size * .14 * ring, size * .045 * ring, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Looping energy tubes around the core.
      for (let tube = 0; tube < TUBES; tube++) {
        const phase = tube * 2.39996 + time * (.12 + tube * .015);
        const tilt = .35 + .25 * Math.sin(time * .2 + tube);
        const radius = size * (.2 + tube * .028) * (1 + energy * .12);
        const lobes = 2 + (tube % 3);
        ctx.beginPath();
        for (let step = 0; step <= 160; step++) {
          const t = step / 160 * Math.PI * 2;
          const wobble = 1 + .22 * Math.sin(lobes * t + phase) + .05 * Math.sin(9 * t - time * 1.6) * energy;
          const angle = t + phase * .4;
          const x = cx + Math.cos(angle) * radius * wobble + (pointer.x - .5) * size * .08 * Math.sin(t);
          const y = cy + Math.sin(angle) * radius * wobble * tilt + (pointer.y - .5) * size * .08 * Math.cos(t);
          if (step === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        const alpha = (light ? .22 : .16) + energy * .12;
        ctx.lineWidth = size * (.016 - tube * .0012);
        ctx.strokeStyle = rgba(alpha * .35);
        ctx.stroke();
        ctx.lineWidth = Math.max(1, size * .0025);
        ctx.strokeStyle = rgba(Math.min(1, alpha * 2.2), 90);
        ctx.stroke();
      }

      // The core.
      const pulse = 1 + .06 * Math.sin(time * 2.2) + energy * .25;
      const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * .16 * pulse);
      core.addColorStop(0, light ? rgba(.85, 150) : 'rgba(235, 255, 225, .95)');
      core.addColorStop(.18, rgba(.85, 60));
      core.addColorStop(.5, rgba(.3));
      core.addColorStop(1, rgba(0));
      ctx.fillStyle = core;
      ctx.beginPath(); ctx.arc(cx, cy, size * .16 * pulse, 0, Math.PI * 2); ctx.fill();

      // Sparks orbiting the core.
      for (const spark of sparks) {
        const r = spark.radius * size * (1 + energy * .15);
        const x = cx + Math.cos(spark.angle) * r;
        const y = cy + Math.sin(spark.angle) * r * .55;
        const flicker = .4 + .6 * Math.abs(Math.sin(spark.life * Math.PI));
        ctx.fillStyle = rgba(flicker * (light ? .55 : .8), 110);
        ctx.beginPath(); ctx.arc(x, y, spark.size * scale * 1.4, 0, Math.PI * 2); ctx.fill();
      }

      // Input ripples.
      for (const ripple of ripples) {
        const r = ripple.age * size * .9;
        ctx.lineWidth = Math.max(1, size * .004 * (1 - ripple.age));
        ctx.strokeStyle = rgba(Math.max(0, (1 - ripple.age) * .5 * ripple.strength), 80);
        ctx.beginPath(); ctx.ellipse(ripple.x * width, ripple.y * height, r, r * .6, 0, 0, Math.PI * 2); ctx.stroke();
      }
    }

    function step(now: number) {
      frame = 0;
      const delta = Math.min(.1, (now - last) / 1000);
      if (animate && now - last < FRAME_MS) { frame = requestAnimationFrame(step); return; }
      last = now;
      if (animate) {
        time += delta;
        for (const spark of sparks) {
          spark.angle += spark.speed * delta * (.4 + energy);
          spark.life += delta * .35;
          if (spark.life > 1) { spark.life = 0; spark.radius = .1 + Math.random() * .5; }
        }
        for (const ripple of ripples) ripple.age += delta * .7;
        while (ripples.length && ripples[0].age >= 1) ripples.shift();
        energy += (.35 - energy) * Math.min(1, delta * 1.5);
      } else {
        ripples.length = 0;
        pointer.x = pointer.tx; pointer.y = pointer.ty;
      }
      draw();
      pending = false;
      if (animate && !document.hidden) frame = requestAnimationFrame(step);
    }
    function request() {
      if (pending || frame) return;
      pending = true;
      frame = requestAnimationFrame(step);
    }
    function kick(strength: number, x = pointer.tx, y = pointer.ty) {
      energy = Math.min(1.4, energy + strength * .5);
      if (animate) { ripples.push({ x, y, age: 0, strength }); if (ripples.length > 8) ripples.shift(); }
      request();
    }
    const onMove = (event: PointerEvent) => { pointer.tx = event.clientX / window.innerWidth; pointer.ty = event.clientY / window.innerHeight; energy = Math.min(1.4, energy + .01); request(); };
    const onDown = (event: PointerEvent) => kick(1, event.clientX / window.innerWidth, event.clientY / window.innerHeight);
    const onKey = () => kick(.6, .5, .5);
    const onWheel = () => kick(.25, .5, .5);
    const onFocus = (event: FocusEvent) => {
      const target = event.target instanceof Element ? event.target.getBoundingClientRect() : undefined;
      if (target && target.width) kick(.45, (target.left + target.width / 2) / window.innerWidth, (target.top + target.height / 2) / window.innerHeight);
    };
    const onTheme = () => { color = accentRgb(); light = document.documentElement.dataset.theme === 'light'; request(); };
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
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('focusin', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [motion]);
  return <canvas ref={canvasRef} className="fusion-canvas" />;
}
