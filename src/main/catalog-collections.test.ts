import { describe, expect, it } from 'vitest';
import { CatalogService } from './catalog.js';

function service(list: Record<string, unknown>) {
  const urls: URL[] = [];
  const fetcher = (async (input: URL | RequestInfo) => {
    const url = new URL(String(input)); urls.push(url);
    const body = url.hostname === 'displaycatalog.mp.microsoft.com' ? { Products: (url.searchParams.get('bigIds') ?? '').split(',').map(ProductId => ({ ProductId, ProductType: 'Game' })) } : list;
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  return { catalog: new CatalogService(fetcher), urls };
}
const page = (count: number, extra: Record<string, unknown> = {}) => ({
  title: 'Top paid games', hasMorePages: true, nextPageNumber: 2, ...extra,
  productsList: Array.from({ length: count }, (_, index) => ({ productId: `9game${index}`, title: `Game ${index}`, categories: ['Shooter'] })),
});

describe('Store charts and categories', () => {
  it('asks for one chart page, narrowed to a Store category', async () => {
    const { catalog, urls } = service(page(3));
    const result = await catalog.collection({ chart: 'TopPaid', genre: 'Racing & flying', page: 2 }, 'GB');
    const list = urls[0];
    expect(list.pathname).toBe('/api/Reco/GetComputedProductsList');
    expect(list.searchParams.get('listName')).toBe('TopPaid');
    expect(list.searchParams.get('filteredCategories')).toBe('Racing & flying');
    expect(list.searchParams.get('pgNo')).toBe('2');
    expect(list.searchParams.get('mediaType')).toBe('Games');
    expect(list.searchParams.get('gl')).toBe('GB');
    expect(result.query).toBe('Top paid · Racing & flying');
    expect(result.products.map(product => product.productId)).toEqual(['9GAME0', '9GAME1', '9GAME2']);
  });

  it('pages with the list’s own next page number and stops when the list does', async () => {
    expect(await service(page(2)).catalog.collection({ chart: 'Deal' }, 'US')).toMatchObject({ hasMore: true, cursor: '2' });
    expect(await service(page(2, { hasMorePages: false })).catalog.collection({ chart: 'Deal' }, 'US')).toMatchObject({ hasMore: false, cursor: undefined });
    expect(await service(page(0)).catalog.collection({ chart: 'Deal' }, 'US')).toMatchObject({ hasMore: false });
    expect(await service(page(2, { nextPageNumber: 1 })).catalog.collection({ chart: 'Deal', page: 1 }, 'US')).toMatchObject({ hasMore: false });
  });

  it('defaults to all categories and reuses a fresh answer', async () => {
    const { catalog, urls } = service(page(1));
    await catalog.collection({ chart: 'TopFree' }, 'US');
    await catalog.collection({ chart: 'TopFree' }, 'US');
    const lists = urls.filter(url => url.hostname === 'apps.microsoft.com');
    expect(lists).toHaveLength(1);
    expect(lists[0].searchParams.get('filteredCategories')).toBe('AllProducts');
    expect(lists[0].searchParams.get('pgNo')).toBe('1');
  });

  it('refuses charts, categories and pages the Store does not offer', async () => {
    const { catalog, urls } = service(page(1));
    await expect(catalog.collection({ chart: 'Bogus' } as never, 'US')).rejects.toThrow('Unknown Store chart.');
    await expect(catalog.collection({ chart: 'TopPaid', genre: 'Cooking' } as never, 'US')).rejects.toThrow('Unknown Store category.');
    await expect(catalog.collection({ chart: 'MostPopular', genre: 'Shooter' }, 'US')).rejects.toThrow('Unknown Store category.');
    for (const bad of [0, 21, 1.5]) await expect(catalog.collection({ chart: 'TopPaid', page: bad }, 'US')).rejects.toThrow('page number');
    expect(urls).toHaveLength(0);
  });
});
