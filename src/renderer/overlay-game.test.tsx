import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { XboxFriend, XboxInvite } from '../shared/types';
import { GamePanel, gameSessionStatus } from './OverlaySocial';

const friend = (xuid: string, gamertag: string, online: boolean): XboxFriend => ({ xuid, gamertag, online, presence: online ? 'Online' : 'Offline', favorite: false, inParty: false } as XboxFriend);
const invite: XboxInvite = { id: 'game:1', kind: 'game', gamertag: 'NightOwl77', sender: '1001', expiresAt: Date.now() + 60_000, sentAt: null, titleId: '1234', titleName: 'Forza Horizon 6' };

describe('overlay Game tab', () => {
  it('explains what blocks invites, and when they can be sent', () => {
    expect(gameSessionStatus(undefined, 'Halo')).toEqual({ ready: false, text: 'Checking your Xbox session…' });
    expect(gameSessionStatus({ supported: false, game: { title: 'Halo', titleId: '1' } }, 'Halo').text).toContain('0.2.17');
    expect(gameSessionStatus({ supported: true, game: { title: 'Halo' } }, 'Halo')).toMatchObject({ ready: false, text: expect.stringContaining('no Xbox title ID') });
    expect(gameSessionStatus({ supported: true, game: { title: 'Halo', titleId: '1' }, activity: null }, 'Halo')).toMatchObject({ ready: true, text: expect.stringContaining('Host or join one') });
    expect(gameSessionStatus({ supported: true, game: { title: 'Halo', titleId: '1' }, activity: { titleId: '1', joinRestriction: 'Followed', currentPlayers: 2, maxPlayers: 4 } }, 'Halo').text)
      .toBe('In an online session · friends can join · 2/4 players');
    expect(gameSessionStatus({ supported: true, game: { title: 'Halo', titleId: '1' }, activityError: 'Xbox is busy' }, 'Halo')).toEqual({ ready: true, text: 'Xbox is busy' });
  });

  it('lists online friends to invite and the game invites you got', () => {
    vi.stubGlobal('window', { launcher: {} });
    const html = renderToStaticMarkup(<GamePanel game={{ id: 'g', title: 'Forza Horizon 6' }} invites={[invite]} fail={() => {}}
      friends={[friend('1', 'PixelRanger', true), friend('2', 'QuietStorm', false)]} />);
    vi.unstubAllGlobals();
    expect(html).toContain('Forza Horizon 6');
    expect(html).toContain('Checking your Xbox session');
    expect(html).toContain('Invite PixelRanger to Forza Horizon 6');
    expect(html).not.toContain('QuietStorm');
    expect(html).toContain('NightOwl77');
    expect(html).toContain('Dismiss NightOwl77');
    expect(html).toContain('Accept NightOwl77');
    expect(html).toContain('Accept hands the invite to the game');
  });
});
