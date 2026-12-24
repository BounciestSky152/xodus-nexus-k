import { FolderLock, KeyRound, Languages, MonitorX, UserRound } from 'lucide-react';
import type { ReactNode } from 'react';
import type { AppSnapshot, Settings } from '../shared/types';
import { signInLocales } from '../shared/sign-in-locale';
import { useConfirmation } from './Confirmation';

type Invoke = (name: string, fn: () => Promise<unknown>, success?: string) => unknown;
type CredentialStore = NonNullable<Settings['credentialStore']>;

/** One option, drawn like the System keyring row above it. */
function OptionRow({ icon, title, detail, children }: { icon: ReactNode; title: string; detail: string; children: ReactNode }) {
  return <section className="keyring-setup keyring-compact account-option">
    <div className="keyring-compact-row"><div className="keyring-status">{icon}<div><strong>{title}</strong><small>{detail}</small></div></div><div className="button-row">{children}</div></div>
  </section>;
}

/** Backend 0.2.24 sign-in options: a separate Xbox player, the sign-in language, removing this device and where the sign-in is kept. */
export function AccountOptions({ data, invoke }: { data: AppSnapshot; invoke: Invoke }) {
  const confirm = useConfirmation();
  const caps = data.backend.capabilities, auth = data.auth, busy = auth.running;
  const player = caps.playerAccount && auth.stored === true;
  const store: CredentialStore = data.settings.credentialStore ?? 'keyring';
  const storage = caps.portableCredentials || store === 'portable';
  if (!player && !caps.loginLocale && !caps.logoutDevice && !storage) return null;
  const chooseStore = async (next: CredentialStore) => {
    if (next === store || !await confirm(next === 'portable'
      ? { title: 'Keep your sign-in in a folder?', message: "Nexus K stops using the keyring, so it won't ask to unlock anymore. The folder isn't locked: any program running as you, or anyone with a copy of it, could use your Microsoft sign-in. You'll sign in again afterwards. Your keyring sign-in stays where it is; sign out first to remove it.", confirmLabel: 'Use portable folder' }
      : { title: 'Use the system keyring again?', message: "Nexus K reads your sign-in from the keyring again; sign in if it has none. The folder sign-in stays on this PC; sign out first to remove it.", confirmLabel: 'Use system keyring' })) return;
    void invoke('credential-store', () => window.launcher.updateSettings({ credentialStore: next }), next === 'portable' ? 'Sign-in now uses the portable folder.' : 'Sign-in now uses the system keyring.');
  };
  return <div className="account-options">
    {player || caps.loginLocale || caps.logoutDevice ? <h3 className="settings-subheading">Sign-in options</h3> : null}
    {player ? <OptionRow icon={<UserRound />} title="Xbox player" detail={auth.player
      ? `Playing as ${auth.gamertag ?? auth.player}. Games still come from ${auth.username}.`
      : 'Play as another Xbox profile. Games, Game Pass and the library still come from this account.'}>
      <button className="secondary" disabled={busy} onClick={() => invoke('login-player', () => window.launcher.login({ player: true }), 'Xbox player signed in.')}>{auth.player ? 'Change player' : 'Sign in a player'}</button>
      {auth.player ? <button className="secondary" disabled={busy} onClick={() => invoke('logout-player', () => window.launcher.logout({ player: true }), 'Playing as the Store account again.')}>Use Store account</button> : null}
    </OptionRow> : null}
    {caps.loginLocale ? <OptionRow icon={<Languages />} title="Sign-in language" detail="The language of Microsoft's sign-in pages.">
      <select aria-label="Sign-in language" value={data.settings.signInLocale ?? ''} disabled={busy} onChange={event => invoke('sign-in-locale', () => window.launcher.updateSettings({ signInLocale: event.target.value }), 'Sign-in language saved.')}>
        <option value="">Match system</option>
        {signInLocales.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </OptionRow> : null}
    {caps.logoutDevice ? <OptionRow icon={<MonitorX />} title="Remove this device" detail="Sign out keeps this PC registered with Microsoft. Removing it signs out every account and deletes that registration too.">
      <button className="secondary danger" disabled={busy} onClick={async () => {
        if (await confirm({ title: 'Remove this device?', message: "Every account is signed out and this PC's Microsoft registration is deleted. The next sign-in registers it again.", confirmLabel: 'Remove device' }))
          void invoke('logout-device', () => window.launcher.logout({ device: true }), 'Signed out and removed this device.');
      }}>Remove device</button>
    </OptionRow> : null}
    {storage ? <>
      <h3 className="settings-subheading">Sign-in storage</h3>
      <div className="filter-pills" role="radiogroup" aria-label="Sign-in storage">{([['keyring', 'System keyring'], ['portable', 'Portable folder']] as const).map(([value, text]) =>
        <button key={value} type="button" role="radio" aria-checked={store === value} className={store === value ? 'active' : undefined} disabled={busy || (value === 'portable' && !caps.portableCredentials)} onClick={() => void chooseStore(value)}>{value === 'portable' ? <FolderLock /> : <KeyRound />}{text}</button>)}</div>
      <p className="fine-print">{store === 'portable'
        ? 'Kept in a private folder in ~/.local/state/xodus. Nothing asks to unlock it, but nothing locks it either.'
        : 'Kept in your system keyring, which locks it. The keyring may ask you to unlock or allow access.'}</p>
    </> : null}
  </div>;
}
