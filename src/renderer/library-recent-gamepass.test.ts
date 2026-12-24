import { expect, it } from 'vitest';
import type { AccountLibraryPage, Game } from '../shared/types';
import { libraryRows } from './App';
import { defaultLibraryFilters } from './library-preferences';

const game = (id: string, title: string, storeId: string) => ({ id, title, storeId, installState: 'ready' }) as Game;
type PageProduct = AccountLibraryPage['products'][number];
const product = (productId: string, title: string, access: PageProduct['access']) => ({ productId, title, access }) as unknown as PageProduct;

it('orders Game Pass games by the official recently added list and leaves out owned games', () => {
  const games = [game('a', 'Alpha', '9AAAAAAAAAAA'), game('o', 'Owned', '9OOOOOOOOOOO')];
  const page = { products: [product('9BBBBBBBBBBB', 'Bravo', 'gamepass'), product('9CCCCCCCCCCC', 'Charlie', 'gamepass'), product('9DDDDDDDDDDD', 'Delta', 'owned')],
    accessByProductId: { '9AAAAAAAAAAA': 'gamepass', '9OOOOOOOOOOO': 'owned' } as AccountLibraryPage['accessByProductId'] };
  const filters = { ...defaultLibraryFilters, sort: 'recent-gamepass' as const };
  expect(libraryRows(games, page, filters, undefined, ['9CCCCCCCCCCC', '9AAAAAAAAAAA']).map(row => row.title)).toEqual(['Charlie', 'Alpha', 'Bravo']);
  // Before the list loads, the Game Pass games are still shown, by title.
  expect(libraryRows(games, page, filters).map(row => row.title)).toEqual(['Alpha', 'Bravo', 'Charlie']);
});
