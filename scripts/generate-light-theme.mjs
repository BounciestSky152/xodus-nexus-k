#!/usr/bin/env node
// Generates src/renderer/light-theme.css from the dark stylesheets.
// Every literal color in a color property is mapped to a light-theme
// counterpart: dark surfaces become light ones, light text becomes dark,
// white overlays become black ones, and status colors are deepened so they
// stay readable on white. Rules that paint over game artwork keep their
// colors. Run after changing colors: node scripts/generate-light-theme.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'renderer');
const sources = ['styles.css', 'game-details.css', 'achievements.css'];
const prefix = ':root[data-theme="light"]';
const colorProperty = /^(color|background(-color|-image)?|border(-(top|right|bottom|left))?(-color)?|outline(-color)?|box-shadow|text-shadow|fill|stroke|caret-color|text-decoration-color|accent-color|scrollbar-color|--[\w-]+)$/;
// Rules drawn on top of cover art or video keep their dark styling.
const onArtwork = /featured-tile|spotlight|has-art|hero|cover|gallery|screenshot|catalog-pass-ribbon|store-cta|pass-tag|button\.primary|nav-item b|status-dot|progress-track i|wizard-overlay|nexus-overlay|app-background|lightbox|media-viewer/;
const colorToken = /#[0-9a-f]{3,8}\b|rgba?\([^()]*\)/gi;

function parse(token) {
  if (token.startsWith('#')) {
    let hex = token.slice(1);
    if (hex.length <= 4) hex = [...hex].map(c => c + c).join('');
    const n = parseInt(hex.slice(0, 6), 16);
    const a = hex.length === 8 ? parseInt(hex.slice(6), 16) / 255 : 1;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a];
  }
  const parts = token.slice(token.indexOf('(') + 1, -1).split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3 || parts.slice(0, 3).some(p => !/^[\d.]+$/.test(p))) return undefined; // e.g. rgba(var(--accent-rgb), .2)
  return [Number(parts[0]), Number(parts[1]), Number(parts[2]), parts[3] === undefined ? 1 : parseFloat(parts[3]) * (parts[3].endsWith('%') ? 0.01 : 1)];
}

function toHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function fromHsl([h, s, l]) {
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)].map(v => Math.round(v * 255));
}
const format = ([r, g, b], a) => a >= 1 ? `#${[r, g, b].map(v => v.toString(16).padStart(2, '0')).join('')}` : `rgba(${r}, ${g}, ${b}, ${+a.toFixed(3)})`;

// What a property paints decides how its color maps.
function role(property, selector) {
  if (/^--/.test(property)) return /muted|faint|text|ink/.test(property) ? 'text' : /line|border/.test(property) ? 'border' : /hover/.test(property) ? 'hover' : 'surface';
  if (property === 'color' || property === 'fill' || property === 'stroke' || property === 'caret-color') return 'text';
  if (/^(border|outline)/.test(property)) return 'border';
  if (/shadow/.test(property)) return 'shadow';
  return /:hover|:active|\.active|selected/.test(selector) ? 'hover' : 'surface';
}

function lightColor(token, property, selector = '') {
  const rgba = parse(token);
  if (!rgba) return token;
  const [r, g, b, a] = rgba;
  const kind = role(property, selector);
  if (kind === 'shadow') return format([15, 23, 42], Math.min(a, 1) * 0.35);
  const [h, s, l] = toHsl([r, g, b]);
  if (a < 1 && kind === 'border' && l < 0.2) return format([15, 23, 42], Math.min(1, a * 0.45));
  if (a < 1) {
    // Translucent white washes become dark washes and vice versa.
    if (l > 0.7 && s < 0.25) return format([20, 24, 31], Math.min(1, a * 0.9));
    if (l < 0.2 && s < 0.4) return format([255, 255, 255], Math.min(1, a * 0.9 + 0.05));
    if (s >= 0.25) return format(fromHsl([h, s, Math.min(l, 0.45)]), Math.min(1, a * 1.1));
    return token;
  }
  if (s < 0.22) {
    // Neutral greys: dark surfaces map to light surfaces, light text to dark text.
    let mapped;
    if (kind === 'text') mapped = l >= 0.5 ? (1 - l) * 0.9 : 0.45 + (0.5 - l) * 0.5;
    else if (kind === 'surface' && l < 0.35) mapped = Math.min(0.995, 0.885 + (l - 0.08) * 0.6); // raised panels get whiter
    else mapped = l < 0.5 ? 1 - l * 0.75 : (1 - l) * 0.9;
    return format(fromHsl([h, Math.min(s, 0.12), mapped]), 1);
  }
  // Chromatic colors: keep hue, deepen bright tints so they read on white,
  // and turn very dark tinted panels into pale tinted ones.
  if (l < 0.22) return format(fromHsl([h, Math.min(s, 0.5), 0.94]), 1);
  if (kind === 'text') return format(fromHsl([h, Math.min(1, s * 1.05), Math.min(l, 0.38)]), 1);
  if (/^border/.test(property)) return format(fromHsl([h, s, Math.min(l, 0.5)]), 1);
  return format(fromHsl([h, s, Math.min(l, 0.46)]), 1);
}

function strip(css) { return css.replace(/\/\*[\s\S]*?\*\//g, ''); }

// Splits a block of CSS into [selector or at-rule, body] pairs, one level deep.
function blocks(css) {
  const out = []; let depth = 0, start = 0, head = '';
  for (let i = 0; i < css.length; i++) {
    if (css[i] === '{') { if (depth === 0) { head = css.slice(start, i).trim(); start = i + 1; } depth++; }
    else if (css[i] === '}') { depth--; if (depth === 0) { out.push([head, css.slice(start, i)]); start = i + 1; } }
  }
  return out;
}

function splitSelectors(selector) {
  const parts = []; let depth = 0, current = '';
  for (const char of selector) {
    if (char === '(') depth++; if (char === ')') depth--;
    if (char === ',' && depth === 0) { parts.push(current.trim()); current = ''; } else current += char;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function convertRule(selector, body) {
  if (/data-theme|data-accent|data-background/.test(selector)) return '';
  const selectors = splitSelectors(selector).filter(s => !onArtwork.test(s));
  if (!selectors.length) return '';
  const declarations = [];
  for (const declaration of body.split(';')) {
    const colon = declaration.indexOf(':');
    if (colon < 0) continue;
    const property = declaration.slice(0, colon).trim();
    const value = declaration.slice(colon + 1).trim();
    if (!colorProperty.test(property) || !colorToken.test(value)) continue;
    colorToken.lastIndex = 0;
    if (/url\(/.test(value) || /^--(green|accent|on-accent)/.test(property)) continue;
    const mapped = value.replace(colorToken, token => lightColor(token, property, selector));
    if (mapped !== value) declarations.push(`${property}: ${mapped}`);
  }
  if (!declarations.length) return '';
  const scoped = selectors.map(s => /^(:root|html)\b/.test(s) ? s.replace(/^(:root|html)/, prefix) : `${prefix} ${s}`);
  return `${scoped.join(', ')} { ${declarations.join('; ')}; }`;
}

const lines = [
  '/* Generated by scripts/generate-light-theme.mjs from the dark stylesheets. Do not edit by hand. */',
  `${prefix} { color-scheme: light; }`,
];
for (const source of sources) {
  lines.push(`/* ${source} */`);
  for (const [head, body] of blocks(strip(readFileSync(path.join(root, source), 'utf8')))) {
    if (head.startsWith('@keyframes') || head.startsWith('@font-face')) continue;
    if (head.startsWith('@media') || head.startsWith('@supports')) {
      const inner = blocks(body).map(([selector, rule]) => convertRule(selector, rule)).filter(Boolean);
      if (inner.length) lines.push(`${head} {`, ...inner.map(rule => `  ${rule}`), '}');
      continue;
    }
    const rule = convertRule(head, body);
    if (rule) lines.push(rule);
  }
}
writeFileSync(path.join(root, 'light-theme.css'), `${lines.join('\n')}\n`);
console.log(`Wrote light-theme.css (${lines.length} lines)`);
