import type { AccountLibraryPage, GamePassTier } from '../shared/types';

export interface LibraryFilters {
  kind: AccountLibraryPage['kind'];
  playState: 'all' | 'installed' | 'installable';
  /** `tier-*` shows only Game Pass games playable with that plan; `tier-mine` uses the account's own plan. */
  sort: 'installed-first' | 'pass-tier' | 'recent-gamepass' | `tier-${GamePassTier}` | 'tier-mine';
  query: string;
}
export const librarySorts: LibraryFilters['sort'][] = ['installed-first', 'pass-tier', 'recent-gamepass', 'tier-essential', 'tier-premium', 'tier-pc', 'tier-ultimate', 'tier-mine'];
export const defaultLibraryFilters: LibraryFilters = { kind: 'all', playState: 'all', sort: 'installed-first', query: '' };
const key = 'xodus-nexus.library-filters.v1';
type Preferences = Pick<Storage, 'getItem' | 'setItem'>;

function normalize(value: unknown): LibraryFilters {
  const record = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  return {
    kind: record.kind === 'owned' || record.kind === 'gamepass' ? record.kind : 'all',
    playState: record.playState === 'installed' || record.playState === 'installable' ? record.playState : 'all',
    sort: librarySorts.includes(record.sort as LibraryFilters['sort']) ? record.sort as LibraryFilters['sort'] : 'installed-first',
    // Search is session-only, including when loading older saved preferences.
    query: '',
  };
}

/** Electron's local storage is scoped to the launcher profile, not an account. */
export function loadLibraryFilters(storage?: Preferences): LibraryFilters {
  try { return normalize(JSON.parse((storage ?? window.localStorage).getItem(key) ?? 'null')); }
  catch { return { ...defaultLibraryFilters }; }
}

export function saveLibraryFilters(filters: LibraryFilters, storage?: Preferences): boolean {
  try {
    const { kind, playState, sort } = normalize(filters);
    (storage ?? window.localStorage).setItem(key, JSON.stringify({ kind, playState, sort }));
    return true;
  }
  catch { return false; }
}
