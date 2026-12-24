import type { BackendCapabilities } from '../shared/types.js';
import { signInLocale } from '../shared/sign-in-locale.js';

export type AuthOptions = { player?: boolean; device?: boolean };

/** Renderer input: only literal `true` counts, and a player sign-out never removes the device. */
export function authOptions(value: unknown): AuthOptions {
  const options = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return { player: options.player === true, device: options.device === true && options.player !== true };
}

/** Arguments after `login`: the separate player role, and the language of Microsoft's sign-in pages. */
export function loginArgs(capabilities: BackendCapabilities, player: boolean, chosenLocale: string | undefined, systemLocales: readonly string[]): string[] {
  const locale = capabilities.loginLocale ? signInLocale(chosenLocale, systemLocales) : undefined;
  return [...(player && capabilities.playerAccount ? ['--player'] : []), ...(locale ? ['--locale', locale] : [])];
}

export function logoutArgs(capabilities: BackendCapabilities, { player, device }: AuthOptions): string[] {
  if (player && capabilities.playerAccount) return ['logout', '--player'];
  if (device && capabilities.logoutDevice) return ['logout', '--device'];
  // Sign out means every saved Microsoft account, as before 0.2.24 (where plain `logout` keeps the player account).
  // It keeps this device registered, so the next sign-in is quicker.
  return capabilities.logoutAccounts ? ['logout', '--accounts'] : ['logout'];
}
