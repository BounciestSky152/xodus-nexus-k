import { mkdtemp, readFile, stat, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { DismissedInvites } from './dismissed-invites.js';

it('remembers dismissed invites across restarts until they expire, in a private file', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dismissed-'));
  const file = path.join(root, 'nexus', 'dismissed-invites.json');
  const first = new DismissedInvites(file);
  await first.add('party:a', Date.now() + 60_000);
  await first.add('party:old', Date.now() + 20);
  expect(first.has('party:a')).toBe(true);
  expect((await stat(file)).mode & 0o777).toBe(0o600);
  expect((await stat(path.dirname(file))).mode & 0o777).toBe(0o700);
  await new Promise(resolve => setTimeout(resolve, 30));
  const next = new DismissedInvites(file);
  await next.load();
  expect(next.has('party:a')).toBe(true);
  expect(next.has('party:old')).toBe(false);
  expect(Object.keys(JSON.parse(await readFile(file, 'utf8')))).toContain('party:a');
});

it('starts empty from a missing or broken file and works without one', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dismissed-'));
  await mkdir(path.join(root, 'nexus'), { mode: 0o700 });
  const file = path.join(root, 'nexus', 'dismissed-invites.json');
  await writeFile(file, '{not json');
  const broken = new DismissedInvites(file);
  await broken.load();
  expect(broken.has('party:a')).toBe(false);
  const memory = new DismissedInvites();
  await memory.add('party:a', Date.now() + 60_000);
  expect(memory.has('party:a')).toBe(true);
});
