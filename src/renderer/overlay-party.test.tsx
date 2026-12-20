import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { XboxFriend, XboxInvite, XboxPartyState, XboxVoiceState } from '../shared/types';
import { InvitePicker, inviteRows, PartyPanel } from './OverlaySocial';

const friend = (xuid: string, gamertag: string, patch: Partial<XboxFriend> = {}) => ({ xuid, gamertag, online: false, favorite: false, inParty: false, presence: '', ...patch }) as XboxFriend;
const friends = [friend('11', 'Online Pal', { online: true }), friend('12', 'Offline Pal'), friend('13', 'Party Pal', { online: true, inParty: true })];
const voice: XboxVoiceState = { connected: true, muted: false, audioBlocked: false, mutedMembers: [] };
const invite: XboxInvite = { id: 'invite-1', kind: 'party', gamertag: 'Inviter', sender: '21', expiresAt: Date.now() + 60_000, sentAt: null, titleId: null, titleName: null };
const join = (party: XboxPartyState) => ({ party, invites: [] as XboxInvite[], asked: [], ask: () => {}, fail: () => {}, account: 'account' });
const panel = (party: XboxPartyState, invites: XboxInvite[] = []) =>
  renderToStaticMarkup(<PartyPanel party={party} voice={voice} invites={invites} friends={friends} join={{ ...join(party), invites }} />);
const inParty: XboxPartyState = { phase: 'connected', id: 'party-1', selfXuid: '1', members: [{ xuid: '1', role: 'owner' }] };

it('puts Invite on the party controls row instead of an inline friends list', () => {
  const html = panel(inParty);
  expect(html).toMatch(/class="social-party-controls".*Mute.*Leave.*class="social-party-buttons end".*Invite</);
  expect(html).not.toContain('<h3>Invite friends');
  expect(html).not.toContain('Offline Pal');
});

it('offers every friend, offline ones too, with an invite-all button and gamertag search', () => {
  const members = new Set(['1', '13']);
  const html = renderToStaticMarkup(<InvitePicker friends={friends} members={members} ready back={() => {}} />);
  expect(inviteRows(friends, members, [], '').rows.map(row => row.person.gamertag)).toEqual(['Online Pal', 'Offline Pal']);
  expect(html).toContain('Invite all 2');
  expect(html).toContain('Search friends or any gamertag');
});

it('adds players found by gamertag search after matching friends, skipping friends and members', () => {
  const found = [friend('12', 'Offline Pal'), friend('31', 'Pal Stranger'), friend('1', 'Me')];
  const { rows } = inviteRows(friends, new Set(['1']), found, ' pal ');
  expect(rows.map(row => [row.person.gamertag, row.friend])).toEqual([['Online Pal', true], ['Party Pal', true], ['Offline Pal', true], ['Pal Stranger', false]]);
});

it('shows party invites with a clear Join, and Leave & join while already in a party', () => {
  const idle = panel({ phase: 'idle', members: [] }, [invite]);
  expect(idle).toContain('Party invites');
  expect(idle).toMatch(/Inviter.*Invited you.*>Join</);
  expect(panel(inParty, [invite])).toContain('Leave &amp; join');
});

it('lists friends who are in a party with a way to ask for an invite', () => {
  const html = panel({ phase: 'idle', members: [] });
  expect(html).toMatch(/Friends in a party.*Party Pal.*Ask to join/);
});

it('shows who can join to everyone but the visibility switch only to the party leader', () => {
  const html = panel({ ...inParty, joinability: 'followedByMembers' });
  expect(html).toContain('Friends can join');
  expect(html).toMatch(/aria-pressed="true"[^>]*>.*Friends can join<\/button>.*Invite</);
  const member = panel({ ...inParty, selfXuid: '2', members: [{ xuid: '1', role: 'owner' }, { xuid: '2', role: null }] });
  expect(member).toContain('Invite only');
  const end = (html: string) => html.split('social-party-buttons end')[1].split('</div>')[0];
  expect(end(html).match(/<button/g)).toHaveLength(2);
  expect(end(member).match(/<button/g)).toHaveLength(1);
});
