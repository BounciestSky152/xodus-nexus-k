import { mkdtemp, readdir, readFile, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { clearInvites, deliverableInviteUri, postInvite, prepareInviteMailbox, windowsPath } from './game-invite-mailbox';

const uri = 'ms-xbl-multiplayer://inviteHandleAccept?handle=00000000-0000-0000-0000-000000000001&invitedXuid=1&senderXuid=2';

describe('game invite mailbox', () => {
  it('posts one complete invite, replacing a waiting one', async () => {
    const folder = path.join(await mkdtemp(path.join(os.tmpdir(), 'invites-')), 'game');
    await postInvite(folder, uri.replace('0001', '0002'));
    await postInvite(folder, uri);
    const names = await readdir(folder);
    expect(names).toHaveLength(1);
    expect(names[0]).toMatch(/\.uri$/);
    expect(await readFile(path.join(folder, names[0]), 'utf8')).toBe(uri);
  });
  it('rejects anything the runtime would not raise', async () => {
    expect(deliverableInviteUri(uri)).toBe(true);
    expect(deliverableInviteUri('https://example.com')).toBe(false);
    expect(deliverableInviteUri('ms-xbl-multiplayer://a b')).toBe(false);
    await expect(postInvite(os.tmpdir(), 'https://example.com')).rejects.toThrow();
  });
  it('drops stale invites at launch and keeps fresh ones', async () => {
    const folder = await mkdtemp(path.join(os.tmpdir(), 'invites-'));
    await writeFile(path.join(folder, 'old.uri'), uri);
    const old = new Date(Date.now() - 10 * 60_000);
    await utimes(path.join(folder, 'old.uri'), old, old);
    expect((await prepareInviteMailbox(folder)).waiting).toBe(false);
    await postInvite(folder, uri);
    const prepared = await prepareInviteMailbox(folder);
    expect(prepared).toEqual({ XODUS_NEXUS_INVITES: windowsPath(folder), waiting: true });
    expect(await clearInvites(folder)).toBe(1);
  });
});
