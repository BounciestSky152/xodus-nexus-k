import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PartyStatus, partyShown, socialReadiness } from './PartyStatus';
import { demoSnapshot } from '../shared/demo-data';

const voice = { connected: true, muted: true, audioBlocked: false, mutedMembers: [] };
const members = [{ xuid: '1', role: 'owner' }, { xuid: '2', role: null }];

it('shows nothing in the launcher when you are not in a party', () => {
  expect(renderToStaticMarkup(<PartyStatus />)).toBe('');
  expect(partyShown({ phase: 'idle', members: [] })).toBe(false);
  expect(partyShown({ phase: 'error', members: [] })).toBe(false);
});

it('shows the party, its size and your muted mic in the launcher top bar', () => {
  const html = renderToStaticMarkup(<PartyStatus initial={{ party: { phase: 'connected', id: 'p', selfXuid: '1', members }, voice }} />);
  expect(html).toContain('Party · 2');
  expect(html).toContain('In an Xbox party with 2 people, your mic is muted');
  expect(html).toContain('party-mic off');
});

it('shows joining, leaving and a held party that failed', () => {
  expect(renderToStaticMarkup(<PartyStatus initial={{ party: { phase: 'connecting', members: [] } }} />)).toContain('Joining party…');
  expect(renderToStaticMarkup(<PartyStatus initial={{ party: { phase: 'leaving', id: 'p', members } }} />)).toContain('Leaving party…');
  expect(renderToStaticMarkup(<PartyStatus initial={{ party: { phase: 'error', id: 'p', members: [], error: 'x' } }} />)).toContain('Party problem');
});

it('shows a Party button with Start a party when Xbox social is available but you are not in a party', () => {
  const html = renderToStaticMarkup(<PartyStatus initial={{ party: { phase: 'idle', members: [] }, available: true }} />);
  expect(html).toContain('party-pill idle');
  expect(html).toContain('<strong>Party</strong>');
  expect(html).not.toContain('party-badge');
});

it('counts pending party invites on the idle Party button, ignoring expired ones', () => {
  const invite = (id: string, expiresAt: number) => ({ id, kind: 'party' as const, gamertag: 'Pal', sender: '2', expiresAt, sentAt: null, titleId: null, titleName: null });
  const html = renderToStaticMarkup(<PartyStatus initial={{ party: { phase: 'idle', members: [] }, available: true, invites: [invite('a', Date.now() + 60_000), invite('b', Date.now() - 1)] }} />);
  expect(html).toContain('<span class="party-badge">1</span>');
  expect(html).toContain('Xbox party · 1 invite');
});

it('checks for Xbox social again once sign-in or the backend changes, as after an update', () => {
  const data = demoSnapshot();
  const starting = { auth: { ...data.auth, stored: null, running: false }, backend: { ...data.backend, available: false } };
  const ready = { auth: { ...data.auth, stored: true, running: false }, backend: { ...data.backend, available: true } };
  expect(socialReadiness(starting)).not.toBe(socialReadiness(ready));
  expect(socialReadiness({ ...ready, auth: { ...ready.auth, running: true } })).not.toBe(socialReadiness(ready));
  expect(socialReadiness({ ...ready, backend: { ...ready.backend, version: '9.9.9' } })).not.toBe(socialReadiness(ready));
  // Unrelated changes, like download progress, don't cause a check.
  expect(socialReadiness({ auth: ready.auth, backend: { ...ready.backend, phase: 'Downloading…' } })).toBe(socialReadiness(ready));
});

it('runs every hook before its first early return, so starting a party cannot tear down the window', () => {
  // React aborts the whole window ("Rendered more hooks than during the previous render") when a render
  // runs a hook the previous one skipped, as going from no party to a party used to.
  const source = readFileSync('src/renderer/PartyStatus.tsx', 'utf8');
  const start = source.indexOf('export function PartyStatus(');
  const end = source.indexOf('\n}\n', start);
  const body = source.slice(start, end);
  const firstReturn = body.search(/\n {2}if \([^\n]*\) return\b/);
  expect(firstReturn).toBeGreaterThan(0);
  expect([...body.slice(firstReturn).matchAll(/\buse[A-Z]\w*\(/g)].map(match => match[0])).toEqual([]);
});
