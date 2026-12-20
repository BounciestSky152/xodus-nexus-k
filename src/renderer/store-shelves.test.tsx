import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { CatalogProduct } from '../shared/types';
import { StoreGenreTiles, StoreHero, StoreRail } from './StoreShelves';
import { chartTakesGenre, isStoreGenre, storeChartLabel } from '../shared/store-collections';

const product = (index: number): CatalogProduct => ({ productId: `9GAME${index}`, title: `Game ${index}`, description: `About game ${index}`, categories: ['Shooter'], installability: 'supported', supportNote: '' });
const products = Array.from({ length: 14 }, (_, index) => product(index));

describe('Store shelves', () => {
  it('shows one page of a shelf with page buttons instead of a scrollbar', () => {
    const html = renderToStaticMarkup(<StoreRail title="Deals" products={products} card={entry => <i key={entry.productId}>{entry.title}</i>} onSeeAll={() => {}} />);
    expect(html.match(/<i>/g)).toHaveLength(6);
    expect(html).toContain('1 / 3');
    expect(html).toContain('aria-label="Next Deals"');
    expect(html).toContain('See all');
    expect(html).toContain('data-gamepad-grid');
  });

  it('shows placeholders while a shelf loads and the error when it fails', () => {
    expect(renderToStaticMarkup(<StoreRail title="Deals" products={[]} card={() => null} loading />)).toContain('store-card-skeleton');
    expect(renderToStaticMarkup(<StoreRail title="Deals" products={[]} card={() => null} error="Store down" />)).toContain('Store down');
  });

  it('features the first five trending games in the banner', () => {
    const html = renderToStaticMarkup(<StoreHero products={products} price={() => <b>Free</b>} open={() => {}} />);
    expect(html).toContain('Game 0');
    expect(html.match(/role="tab"/g)).toHaveLength(5);
    expect(html).toContain('View game');
  });

  it('offers every Store category as a tile', () => {
    const html = renderToStaticMarkup(<StoreGenreTiles open={() => {}} />);
    expect(html.match(/class="store-genre"/g)).toHaveLength(19);
    expect(html).toContain('MOBA');
    expect(html).toContain('Racing &amp; flying');
  });

  it('knows which charts take a category', () => {
    expect(chartTakesGenre('TopPaid')).toBe(true);
    expect(chartTakesGenre('MostPopular')).toBe(false);
    expect(isStoreGenre('Shooter')).toBe(true);
    expect(isStoreGenre('shooter')).toBe(false);
    expect(storeChartLabel('TopGrossing')).toBe('Best selling');
  });
});
