import path from 'node:path';

/**
 * Where the backend keeps the Microsoft sign-in: the system keyring (the default)
 * or backend 0.2.24's portable profile, a private folder in ~/.local/state/xodus
 * whose decryption key sits next to the data, so it never asks a keyring to unlock.
 */
export type CredentialStore = 'keyring' | 'portable';
export const portableProfile = 'nexus-k';
let selected: CredentialStore = 'keyring';

export function selectCredentialStore(store: unknown): void { selected = store === 'portable' ? 'portable' : 'keyring'; }
export function credentialStore(): CredentialStore { return selected; }

/** xodus-cli takes the selection only as global flags; help and version probes stay plain. */
export function credentialArgs(command: string, args: readonly string[]): string[] {
  if (selected !== 'portable' || path.basename(command) !== 'xodus-cli' || args.includes('--help') || args.includes('--version')) return [...args];
  return ['--credential-store', 'portable', '--profile', portableProfile, ...args];
}

/** xodus-service takes no arguments and reads the selection from these variables; the CLI passes them to any service it starts. */
export function credentialEnvironment(command: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (!/^xodus-(?:cli|service)$/.test(path.basename(command))) return env;
  if (selected === 'keyring' && env.NEXUS_CREDENTIAL_STORE === undefined && env.NEXUS_CREDENTIAL_PROFILE === undefined) return env;
  const { NEXUS_CREDENTIAL_STORE: _store, NEXUS_CREDENTIAL_PROFILE: _profile, ...rest } = env;
  return selected === 'portable' ? { ...rest, NEXUS_CREDENTIAL_STORE: 'portable', NEXUS_CREDENTIAL_PROFILE: portableProfile } : rest;
}
