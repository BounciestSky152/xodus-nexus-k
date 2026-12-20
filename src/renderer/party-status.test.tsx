import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PartyStatus, partyShown } from './PartyStatus';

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
