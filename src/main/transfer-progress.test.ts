import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { contentLength, downloadProgress, progressReporter, saveDownload } from './transfer-progress';

describe('transfer progress', () => {
  it('shows whole percents when the size is known, and megabytes when it is not', () => {
    expect(downloadProgress(0, 200)).toBe('0%');
    expect(downloadProgress(199, 200)).toBe('99%');
    expect(downloadProgress(250, 200)).toBe('100%');
    expect(downloadProgress(1.5 * 1024 ** 2)).toBe('1.5 MB');
    expect(downloadProgress(42.7 * 1024 ** 2, 0)).toBe('42 MB');
  });
  it('reads only a usable content length', () => {
    const sized = (value: string | null) => ({ headers: new Headers(value === null ? {} : { 'content-length': value }) });
    expect(contentLength(sized('1024'))).toBe(1024);
    expect(contentLength(sized(null))).toBeUndefined();
    expect(contentLength(sized('0'))).toBeUndefined();
    expect(contentLength(sized('nope'))).toBeUndefined();
  });
  it('reports only when the shown text changes', () => {
    const seen: string[] = [];
    const progress = progressReporter('Downloading…', 1000, text => seen.push(text));
    for (const received of [0, 1, 5, 10, 11, 500, 999, 1000]) progress(received);
    expect(seen).toEqual(['Downloading… 0%', 'Downloading… 1%', 'Downloading… 50%', 'Downloading… 99%', 'Downloading… 100%']);
  });
  it('saves the body and reports up to 100%', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'download-progress-'));
    try {
      const body = new Uint8Array(300_000).fill(7);
      const seen: string[] = [];
      await saveDownload(new Response(body, { headers: { 'content-length': String(body.length) } }), path.join(directory, 'file'), 'Downloading…', text => seen.push(text));
      expect((await readFile(path.join(directory, 'file'))).length).toBe(body.length);
      expect(seen[0]).toBe('Downloading… 0%');
      expect(seen.at(-1)).toBe('Downloading… 100%');
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
});
