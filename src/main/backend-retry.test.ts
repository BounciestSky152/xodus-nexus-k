import { expect, it } from 'vitest';
import { fetchWithRetry } from './backend-releases.js';

const sequence = (items: Array<number | Error>) => {
  const calls: number[] = [];
  const fetcher = (async () => {
    const next = items[calls.length]; calls.push(calls.length);
    if (next instanceof Error) throw next;
    return new Response('x', { status: next });
  }) as unknown as typeof fetch;
  return { fetcher, calls };
};

it('retries temporary GitHub CDN failures, then returns the response', async () => {
  const { fetcher, calls } = sequence([504, new Error('reset'), 200]);
  expect((await fetchWithRetry('https://example.test', fetcher, 1000, [0, 0])).status).toBe(200);
  expect(calls).toHaveLength(3);
});

it('does not retry permanent errors and gives up after the last retry', async () => {
  const notFound = sequence([404, 200]);
  expect((await fetchWithRetry('https://example.test', notFound.fetcher, 1000, [0, 0])).status).toBe(404);
  expect(notFound.calls).toHaveLength(1);
  const busy = sequence([503, 503, 503, 200]);
  expect((await fetchWithRetry('https://example.test', busy.fetcher, 1000, [0, 0])).status).toBe(503);
  expect(busy.calls).toHaveLength(3);
});
