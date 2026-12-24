import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { demoSnapshot } from '../shared/demo-data';
import { AccountOptions } from './AccountOptions';

const render = (edit: (data: ReturnType<typeof demoSnapshot>) => void) => {
  const data = demoSnapshot(); edit(data);
  return renderToStaticMarkup(<AccountOptions data={data} invoke={() => undefined} />);
};

describe('account sign-in options', () => {
  it('shows nothing for a backend without the new sign-in options', () => {
    expect(render(data => { Object.assign(data.backend.capabilities, { playerAccount: false, loginLocale: false, logoutDevice: false }); })).toBe('');
  });
  it('offers a separate player, the sign-in language and removing the device', () => {
    const html = render(data => { data.auth.stored = true; data.auth.username = 'store@example.com'; Object.assign(data.backend.capabilities, { playerAccount: true, loginLocale: true, logoutDevice: true }); data.settings.signInLocale = 'de-DE'; });
    expect(html).toContain('Sign in a player'); expect(html).not.toContain('Use Store account');
    expect(html).toContain('Match system'); expect(html).toMatch(/<option value="de-DE" selected="">Deutsch<\/option>/);
    expect(html).toContain('Remove device');
  });
  it('names the player and keeps the Store account as the owner of the games', () => {
    const html = render(data => { data.auth.stored = true; data.auth.username = 'store@example.com'; data.auth.player = 'player@example.com'; data.auth.gamertag = 'Player Tag'; data.backend.capabilities.playerAccount = true; });
    expect(html).toContain('Playing as Player Tag. Games still come from store@example.com.');
    expect(html).toContain('Change player'); expect(html).toContain('Use Store account');
  });
  it('hides the player option while signed out', () => {
    expect(render(data => { data.auth.stored = false; data.backend.capabilities.playerAccount = true; })).toBe('');
  });
});
