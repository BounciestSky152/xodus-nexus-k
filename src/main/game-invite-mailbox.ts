import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

/**
 * Accepted Xbox game invites reach a game through a folder the Nexus runtime
 * watches (XODUS_NEXUS_INVITES): each `*.uri` file holds one
 * ms-xbl-multiplayer:// URI, which the runtime hands to the game's
 * XGameInviteRegisterForEvent callback and then deletes.
 */
export const inviteMailbox = (dataRoot: string, gameId: string) => path.join(dataRoot, 'invites', gameId);

/** Wine's view of a Linux folder, for the game's environment. */
export const windowsPath = (folder: string) => 'Z:' + folder.replaceAll('/', '\\');

const STALE_MS = 2 * 60_000;

/** Validates the URI the same way the runtime does before raising it. */
export function deliverableInviteUri(uri: string): boolean {
  return uri.length > 21 && uri.length <= 2048 && /^ms-xbl-multiplayer:\/\//i.test(uri) && /^[\x21-\x7e]+$/.test(uri);
}

/** Replaces any waiting invite with this one: written aside, then renamed into place. */
export async function postInvite(folder: string, uri: string): Promise<void> {
  if (!deliverableInviteUri(uri)) throw Error('This Xbox invitation can\'t be delivered to the game.');
  await fs.mkdir(folder, { recursive: true, mode: 0o700 });
  await clearInvites(folder);
  const name = randomUUID();
  const aside = path.join(folder, `${name}.tmp`);
  await fs.writeFile(aside, uri, { mode: 0o600, flag: 'wx' });
  await fs.rename(aside, path.join(folder, `${name}.uri`));
}

/**
 * Removes invites nobody took. With `olderThan`, keeps fresh ones: an invite
 * posted just before launching the game is what that launch is for.
 */
export async function clearInvites(folder: string, olderThan?: number): Promise<number> {
  const names = await fs.readdir(folder).catch(() => [] as string[]);
  let removed = 0;
  for (const name of names) {
    if (!/\.(uri|tmp)$/i.test(name)) continue;
    const file = path.join(folder, name);
    if (olderThan !== undefined) {
      const stat = await fs.lstat(file).catch(() => undefined);
      if (!stat || Date.now() - stat.mtimeMs < olderThan) continue;
    }
    if (await fs.rm(file, { force: true }).then(() => true, () => false)) removed++;
  }
  return removed;
}

/** Prepares the mailbox for a launch and returns the variable the runtime reads. */
export async function prepareInviteMailbox(folder: string): Promise<{ XODUS_NEXUS_INVITES: string; waiting: boolean }> {
  await fs.mkdir(folder, { recursive: true, mode: 0o700 });
  await clearInvites(folder, STALE_MS);
  const waiting = (await fs.readdir(folder).catch(() => [] as string[])).some(name => /\.uri$/i.test(name));
  return { XODUS_NEXUS_INVITES: windowsPath(folder), waiting };
}
