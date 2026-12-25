import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { XboxFriend, XboxInvite, XboxPartyState, XboxVoiceState } from '../shared/types';
import { voiceBar, VoiceAvatar, AddFriendPicker, currentInvites, InvitePicker, inviteRows, KickPicker, PartyMenu, PartyPanel, photoBox, SoundboardPanel } from './OverlaySocial';

const friend = (xuid: string, gamertag: string, patch: Partial<XboxFriend> = {}) => ({ xuid, gamertag, online: false, favorite: false, inParty: false, presence: '', ...patch }) as XboxFriend;
const friends = [friend('11', 'Online Pal', { online: true }), friend('12', 'Offline Pal'), friend('13', 'Party Pal', { online: true, inParty: true })];
const voice: XboxVoiceState = { connected: true, muted: false, audioBlocked: false, mutedMembers: [] };
const invite: XboxInvite = { id: 'invite-1', kind: 'party', gamertag: 'Inviter', sender: '21', expiresAt: Date.now() + 60_000, sentAt: null, titleId: null, titleName: null };
const join = (party: XboxPartyState) => ({ party, invites: [] as XboxInvite[], asked: [], ask: () => {}, fail: () => {}, account: 'account' });
const panel = (party: XboxPartyState, invites: XboxInvite[] = []) =>
  renderToStaticMarkup(<PartyPanel party={party} voice={voice} invites={invites} friends={friends} join={{ ...join(party), invites }} />);
const inParty: XboxPartyState = { phase: 'connected', id: 'party-1', selfXuid: '1', members: [{ xuid: '1', role: 'owner' }] };

it('keeps the right side to a small soundboard button and a party options menu', () => {
  const html = panel(inParty);
  const end = html.split('social-party-buttons end compact')[1].split('</div>')[0];
  expect(html).toMatch(/class="social-party-controls".*Mute.*Leave.*class="social-party-buttons end compact"/);
  expect(end.match(/<button/g)).toHaveLength(2);
  expect(end).toContain('aria-label="Soundboard"');
  expect(end).toContain('aria-label="Party options"');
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

it('shows who can join to everyone, and kick and the visibility switch only to the party leader', () => {
  expect(panel({ ...inParty, joinability: 'followedByMembers' })).toContain('Friends can join');
  const menu = (leader: boolean, others = 1) => renderToStaticMarkup(<PartyMenu connected leader={leader} open others={others} busy={false} invite={() => {}} kick={() => {}} toggle={() => {}} />);
  expect(menu(true)).toMatch(/Invite people.*Kick someone.*aria-checked="true"[^>]*>.*Friends can join/);
  expect(menu(false)).toContain('Invite people');
  expect(menu(false)).not.toContain('Kick someone');
  expect(menu(false)).not.toContain('menuitemcheckbox');
  expect(menu(true, 0)).toMatch(/disabled=""[^>]*>.*Kick someone.*Nobody else is here yet/);
});

it('kicks only after a confirm step and lists only other members', () => {
  const html = renderToStaticMarkup(<KickPicker members={[{ xuid: '2', role: null }]} name={() => 'Pal'} avatar={() => undefined} back={() => {}} />);
  expect(html).toContain('Kick from party');
  expect(html).toMatch(/Pal.*Kick<\/button>/);
  expect(html).not.toContain('Confirm');
});

it('shows the built-in sounds in rows of three with an add button', () => {
  const html = renderToStaticMarkup(<SoundboardPanel ready back={() => {}} />);
  expect(html).toContain('Add sound');
  expect(html).toContain('Air horn');
  expect(html).toContain('class="soundboard-row"');
  expect(html).toMatch(/aria-label="Soundboard volume"[^>]*value="80"|value="80"[^>]*aria-label="Soundboard volume"/);
  expect(renderToStaticMarkup(<SoundboardPanel ready={false} back={() => {}} />)).toContain('unlocks once party audio connects');
});

it('sizes photos up front so loading them never moves the chat', () => {
  expect(photoBox({ width: 4000, height: 3000 })).toEqual({ width: 200, height: 150 });
  expect(photoBox({ width: 1000, height: 4000 })).toEqual({ width: 48, height: 150 });
  expect(photoBox({ width: 100, height: 80 })).toEqual({ width: 100, height: 80 });
  expect(photoBox({ width: null, height: null })).toEqual({ width: 200, height: 150 });
});

it('lists the party members above party invites', () => {
  const html = panel({ ...inParty, members: [{ xuid: '1', role: 'owner' }, { xuid: '13', role: null }] }, [invite]);
  expect(html.indexOf('In this party')).toBeGreaterThan(-1);
  expect(html.indexOf('In this party')).toBeLessThan(html.indexOf('Party invites'));
});

it('drops an invite from someone already in your party', () => {
  const fromMember = { ...invite, id: 'invite-2', sender: '13' };
  const party = { ...inParty, members: [{ xuid: '1', role: 'owner' }, { xuid: '13', role: null }] };
  expect(currentInvites([invite, fromMember], party)).toEqual([invite]);
  expect(currentInvites([invite, fromMember], { phase: 'idle', members: [] })).toEqual([invite, fromMember]);
});

it('offers a dismiss button next to every party invite', () => {
  const html = panel({ phase: 'idle', members: [] }, [invite]);
  expect(html).toMatch(/Party invites.*Join<\/button><button[^>]*aria-label="Dismiss Inviter&#x27;s invite"/);
});

it('hides expired invites', () => {
  const expired = { ...invite, id: 'invite-old', expiresAt: Date.now() - 1000 };
  expect(currentInvites([invite, expired], { phase: 'idle', members: [] })).toEqual([invite]);
  expect(currentInvites([invite], { phase: 'idle', members: [] }, invite.expiresAt + 1)).toEqual([]);
});

it('searches all of Xbox to add a friend', () => {
  const html = renderToStaticMarkup(<AddFriendPicker account="account" friends={friends} back={() => {}} />);
  expect(html).toContain('<strong>Add a friend</strong>');
  expect(html).toContain('placeholder="Search any gamertag"');
  expect(html).toContain('Type a gamertag');
});

it('draws a radial visualizer around a talking member, mirrored left and right, and nothing for a quiet one', () => {
  // Bar 0 is at the top (lowest band); bars 5 and 15 sit at the sides and share a band.
  expect(voiceBar(0, '900000000000')).toBe(1);
  expect(voiceBar(5, '000000900000')).toBe(1);
  expect(voiceBar(15, '000000900000')).toBe(1);
  expect(voiceBar(10, '000000000009')).toBe(1);
  const talking = renderToStaticMarkup(<VoiceAvatar name="Fox" level={3} bands="999999999999" size={26} />);
  expect(talking).toContain('voice-ring speaking');
  expect(talking.match(/<b /g)).toHaveLength(20);
  expect(talking).toContain('--v:1.00');
  const quiet = renderToStaticMarkup(<VoiceAvatar name="Owl" size={26} />);
  expect(quiet).not.toContain('speaking');
  expect(quiet).toContain('--v:0.18');
});
