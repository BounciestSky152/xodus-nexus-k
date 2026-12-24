import { Languages, MonitorX, UserRound } from 'lucide-react';
import type { AppSnapshot } from '../shared/types';
import { signInLocales } from '../shared/sign-in-locale';
import { useConfirmation } from './Confirmation';

type Invoke = (name: string, fn: () => Promise<unknown>, success?: string) => unknown;

/** Backend 0.2.24 sign-in options: a separate Xbox player, the sign-in language, and removing this device. */
export function AccountOptions({ data, invoke }: { data: AppSnapshot; invoke: Invoke }) {
  const confirm = useConfirmation();
  const caps = data.backend.capabilities, auth = data.auth, busy = auth.running;
  const player = caps.playerAccount && auth.stored === true;
  if (!player && !caps.loginLocale && !caps.logoutDevice) return null;
  return <div className="account-options">
    {player ? <div className="account-option">
      <UserRound />
      <div><strong>Xbox player</strong><span>{auth.player
        ? `Playing as ${auth.gamertag ?? auth.player}. Games still come from ${auth.username}.`
        : 'Play as another Xbox profile. Games, Game Pass and the library still come from this account.'}</span></div>
      <button className="secondary" disabled={busy} onClick={() => invoke('login-player', () => window.launcher.login({ player: true }), 'Xbox player signed in.')}>{auth.player ? 'Change player' : 'Sign in a player'}</button>
      {auth.player ? <button className="secondary" disabled={busy} onClick={() => invoke('logout-player', () => window.launcher.logout({ player: true }), 'Playing as the Store account again.')}>Use Store account</button> : null}
    </div> : null}
    {caps.loginLocale ? <label className="account-option">
      <Languages />
      <div><strong>Sign-in language</strong><span>The language of Microsoft's sign-in pages.</span></div>
      <select aria-label="Sign-in language" value={data.settings.signInLocale ?? ''} disabled={busy} onChange={event => invoke('sign-in-locale', () => window.launcher.updateSettings({ signInLocale: event.target.value }), 'Sign-in language saved.')}>
        <option value="">Match system</option>
        {signInLocales.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label> : null}
    {caps.logoutDevice ? <div className="account-option">
      <MonitorX />
      <div><strong>Remove this device</strong><span>Sign out keeps this PC registered with Microsoft, so signing in again is quicker. Removing the device signs out every account and deletes that registration too.</span></div>
      <button className="secondary danger" disabled={busy} onClick={async () => {
        if (await confirm({ title: 'Remove this device?', message: "Every account is signed out and this PC's Microsoft registration is deleted. The next sign-in registers it again.", confirmLabel: 'Remove device' }))
          void invoke('logout-device', () => window.launcher.logout({ device: true }), 'Signed out and removed this device.');
      }}>Remove device</button>
    </div> : null}
  </div>;
}
