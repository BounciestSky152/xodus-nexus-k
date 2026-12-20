import { beforeEach, expect, it } from 'vitest';
import { deleteMessages, deletedMessages, messageTime } from './OverlaySocial';

const store = new Map<string, string>();
beforeEach(() => { store.clear(); (globalThis as { localStorage?: unknown }).localStorage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value) }; });

it('dates message timestamps by how long ago they were sent', () => {
  const now = new Date(2026, 11, 20, 18, 0);
  expect(messageTime(new Date(2026, 11, 20, 9, 5).toISOString(), now)).not.toMatch(/Yesterday|,/);
  expect(messageTime(new Date(2026, 11, 19, 9, 5).toISOString(), now)).toMatch(/^Yesterday /);
  expect(messageTime(new Date(2026, 11, 16, 9, 5).toISOString(), now)).toMatch(/^\w{3} /);
  expect(messageTime(new Date(2026, 10, 3, 9, 5).toISOString(), now)).toMatch(/Nov 3, /);
  expect(messageTime(new Date(2025, 10, 3, 9, 5).toISOString(), now)).toMatch(/2025/);
  expect(messageTime('nonsense', now)).toBe('');
});

it('remembers deleted messages per account', () => {
  deleteMessages('a', ['m1', 'm2']);
  expect([...deletedMessages('a')]).toEqual(['m1', 'm2']);
  expect(deletedMessages('b').size).toBe(0);
});
