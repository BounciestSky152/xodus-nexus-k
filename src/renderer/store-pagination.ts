import type { CatalogProduct, CatalogSearchResult } from '../shared/types';

/**
 * Store paging, from upstream Nexus Launcher: a list only grows by a page token it hasn't used yet, and
 * a card shows up once. A token the Store already gave (A, then B, then A again) would reload a page
 * forever, so it ends the list instead and keeps the cards already loaded.
 */
export type StoreListPage = { products: CatalogProduct[]; cursor?: string; hasMore: boolean; stalled: boolean; requested: readonly string[] };

/** Cards are unique by product ID; the same game can come back on a later page. */
export function appendStoreProducts(current: CatalogProduct[], next: CatalogProduct[]): CatalogProduct[] {
  const seen = new Set(current.map(product => product.productId));
  const appended = next.filter(product => { if (seen.has(product.productId)) return false; seen.add(product.productId); return true; });
  return appended.length ? [...current, ...appended] : current;
}

/** The page tokens this list has used, including the one about to be requested. */
export function storeRequested(page: Pick<StoreListPage, 'requested'>, cursor?: string): readonly string[] {
  return cursor ? [...page.requested, cursor] : page.requested;
}

/** Adds a loaded page; a token that repeats an earlier one, or none at all, ends the list. */
export function storePageState(current: CatalogProduct[], next: CatalogSearchResult, requested: readonly string[]): StoreListPage {
  const products = appendStoreProducts(current, next.products);
  const cursor = next.cursor;
  const repeated = Boolean(cursor) && requested.includes(cursor as string);
  const advanced = Boolean(cursor) && !repeated;
  return { products, cursor: advanced ? cursor : undefined, hasMore: next.hasMore && advanced, stalled: next.hasMore && !advanced, requested };
}
