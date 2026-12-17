import type { Game } from '../shared/types.js';
import { LINUX_RUN_PATCH } from './backend.js';
import { supportedRunPatches } from './backend-package.js';

/** The prepared runner owns WINEPREFIX and runtime libraries, even without tools. */
export function preparedGameWine(runner: { command: string; launchCommand?: string } | undefined, fallback: string): string {
  return runner?.launchCommand ?? runner?.command ?? fallback;
}

/** One package launch policy. Runtime/backend, never title names, own compatibility. */
export function gameLaunchArguments(
  game: Pick<Game, 'path' | 'executable'>,
  wine: string,
  market: string,
  backendPatch: string | undefined,
): string[] {
  if (!backendPatch) {
    throw new Error('Play needs the Nexus backend. Install it in Settings → Xodus backend.');
  }
  if (backendPatch !== LINUX_RUN_PATCH && !supportedRunPatches.has(backendPatch)) {
    throw new Error(`This launcher can't Play with the installed backend (${backendPatch}). Open Settings → Xodus backend and choose Check for updates, then install the backend it offers.`);
  }
  if (!game.executable?.trim()) throw new Error('The package manifest has no launch executable.');
  const args = ['run', game.path, wine, '--exe', game.executable, '--materialize-chain'];
  if (market) args.push('--market', market);
  return args;
}
