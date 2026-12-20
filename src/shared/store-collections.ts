/** Microsoft Store game charts (computed list names) that return games, with Nexus K labels. */
export const storeCharts = [
  { id: 'TopTrending', label: 'Trending' },
  { id: 'Deal', label: 'Deals' },
  { id: 'TopFree', label: 'Top free' },
  { id: 'TopPaid', label: 'Top paid' },
  { id: 'TopGrossing', label: 'Best selling' },
  { id: 'NewAndRising', label: 'New releases' },
  // The Store returns nothing for this list once a category is added.
  { id: 'MostPopular', label: 'Most popular', noGenres: true },
] as const;
export type StoreChart = typeof storeCharts[number]['id'];

/** Store game categories, spelled as the Store's category filter expects them. */
export const storeGenres = [
  'Action & adventure', 'Shooter', 'Role playing', 'Racing & flying', 'Sports', 'Strategy', 'Simulation', 'Fighting',
  'Platformer', 'Puzzle & trivia', 'Family & kids', 'Card & board', 'Classics', 'Casino',
  'Multi-Player Online Battle Arena', 'Music', 'Educational', 'Word', 'Other',
] as const;
export type StoreGenre = typeof storeGenres[number];

export interface StoreCollectionRequest { chart: StoreChart; genre?: StoreGenre; page?: number }

export const storeChartLabel = (chart: StoreChart) => storeCharts.find(entry => entry.id === chart)?.label ?? 'Games';
export const isStoreChart = (value: unknown): value is StoreChart => storeCharts.some(entry => entry.id === value);
export const chartTakesGenre = (chart: StoreChart) => !storeCharts.some(entry => entry.id === chart && 'noGenres' in entry);
export const isStoreGenre = (value: unknown): value is StoreGenre => storeGenres.includes(value as StoreGenre);
