import { mkdtemp, writeFile, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { audioFile, Soundboard, SOUND_COUNT } from './soundboard.js';

it('adds, reads and removes the user’s own sounds', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'soundboard-'));
  const source = path.join(root, 'big_horn.mp3');
  await writeFile(source, Buffer.concat([Buffer.from('ID3'), Buffer.alloc(100)]));
  const board = new Soundboard(path.join(root, 'sounds'));
  const added = await board.add(source);
  expect(added.name).toBe('big horn');
  expect(await board.list()).toEqual([added]);
  expect(Buffer.from(await board.read(added.id), 'base64').subarray(0, 3).toString()).toBe('ID3');
  await board.remove(added.id);
  expect(await board.list()).toEqual([]);
  expect(await readdir(path.join(root, 'sounds'))).toEqual(['sounds.json']);
  await expect(board.read(added.id)).rejects.toThrow('removed');
});

it('refuses files that are not sounds and keeps to the sound limit', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'soundboard-'));
  const fake = path.join(root, 'fake.mp3'), text = path.join(root, 'notes.txt'), ok = path.join(root, 'ok.wav');
  await writeFile(fake, 'hello'); await writeFile(text, 'hello');
  await writeFile(ok, Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), Buffer.alloc(20)]));
  const board = new Soundboard(path.join(root, 'sounds'));
  await expect(board.add(fake)).rejects.toThrow('does not look like a sound');
  await expect(board.add(text)).rejects.toThrow('Choose an MP3');
  for (let i = 0; i < SOUND_COUNT; i++) await board.add(ok);
  await expect(board.add(ok)).rejects.toThrow(`up to ${SOUND_COUNT}`);
  expect(audioFile(Buffer.from('OggS....'))).toBe(true);
});
