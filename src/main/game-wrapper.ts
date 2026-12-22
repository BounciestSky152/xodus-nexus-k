import { constants, promises as fs } from 'node:fs';
import path from 'node:path';
import { commandWords, normalizeLaunchTools, parseLaunchOptions } from '../shared/launch-tools.js';
import { gamescopeFsrArgs } from '../shared/fsr.js';
import type { GameLaunchTools } from '../shared/types.js';

const quote = (value: string) => `'${value.replaceAll("'", `'"'"'`)}'`;

async function executable(command: string, env: NodeJS.ProcessEnv, cwd: string): Promise<string> {
  const candidates = command.includes('/') ? [path.resolve(cwd, command)] :
    (env.PATH ?? '').split(path.delimiter).filter(Boolean).map(dir => path.resolve(cwd, dir, command));
  for (const file of candidates) {
    try { if ((await fs.stat(file)).isFile()) { await fs.access(file, constants.X_OK); return file; } }
    catch { /* Try the next PATH entry. */ }
  }
  throw Error(`Launch tool "${command}" was not found or is not executable. Install it or disable it in this game's settings.`);
}

export interface GameWrapper { command: string; cleanup(): Promise<void> }

/** Only wraps the game's Wine entry point. Auth, service, prefix setup and Stop stay outside. */
export async function prepareGameWrapper(wine: string, value: GameLaunchTools | undefined,
  root: string, env: NodeJS.ProcessEnv = process.env, cwd = process.cwd(),
  options: { display?: { width: number; height: number }; log?: (line: string) => void } = {}): Promise<GameWrapper> {
  const tools = normalizeLaunchTools(value);
  // FSR 1 runs the game inside gamescope, which upscales it; without gamescope the game starts without FSR.
  let fsrArgs: string[] = [];
  if (tools.fsr?.enabled) {
    if (!options.display) options.log?.('FSR: the display size is unknown; starting the game without FSR.');
    else {
      try {
        await executable('gamescope', env, cwd);
        fsrArgs = gamescopeFsrArgs(tools.fsr, options.display);
        options.log?.(`FSR 1 is on: the game renders at ${fsrArgs[5]}x${fsrArgs[7]} and gamescope upscales it to ${fsrArgs[1]}x${fsrArgs[3]}.`);
      } catch { options.log?.('FSR needs gamescope, which is not installed; starting the game without FSR. Install gamescope from your distribution to use it.'); }
    }
  }
  const gamescope = tools.gamescope || fsrArgs.length > 0;
  const { prefix: custom, environment, gameArgs } = parseLaunchOptions(tools.launchOptions);
  if (tools.dualSenseCompatibility) {
    const disabled = environment.PROTON_DISABLE_HIDRAW ?? env.PROTON_DISABLE_HIDRAW ?? '';
    // Keep other device overrides and a deliberate all-device opt-out intact.
    environment.PROTON_DISABLE_HIDRAW = disabled === '1' || /0x054c\/0x0ce6/i.test(disabled)
      ? disabled : [disabled === '0' ? '' : disabled, '0x054c/0x0ce6'].filter(Boolean).join(',');
  }
  if (!tools.mangoHud && !gamescope && custom.length === 0 && !Object.keys(environment).length && !gameArgs.length) return { command: wine, cleanup: async () => {} };
  const words: string[] = [];
  if (Object.keys(environment).length) words.push(await executable('env', env, cwd), ...Object.entries(environment).map(([key, value]) => `${key}=${value}`));
  if (custom.length) {
    words.push(await executable(custom[0], env, cwd), ...custom.slice(1));
  }
  if (gamescope) {
    // The game's own gamescope options come last, so they can override FSR's.
    words.push(await executable('gamescope', env, cwd), ...fsrArgs, ...(tools.gamescope ? commandWords(tools.gamescopeArgs) : []));
    if (tools.mangoHud) {
      await executable('mangoapp', env, cwd);
      words.push('--mangoapp');
    }
    words.push('--');
  } else if (tools.mangoHud) words.push(await executable('mangohud', env, cwd));
  words.push(wine);
  await fs.mkdir(root, { recursive: true, mode: 0o700 });
  const directory = await fs.mkdtemp(path.join(root, 'game-tools-'));
  const command = path.join(directory, 'wine-wrapper');
  const cleanup = () => fs.rm(directory, { recursive: true, force: true });
  try {
    await fs.writeFile(command, `#!/bin/sh\nexec ${words.map(quote).join(' ')} "$@" ${gameArgs.map(quote).join(' ')}\n`, { mode: 0o700, flag: 'wx' });
    return { command, cleanup };
  } catch (error) { await cleanup(); throw error; }
}
