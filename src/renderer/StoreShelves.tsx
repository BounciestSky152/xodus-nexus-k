import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  Baby, CarFront, Castle, ChevronLeft, ChevronRight, Crosshair, Dices, Footprints, Gamepad2, GraduationCap, HandFist,
  Joystick, Music, Plane, Puzzle, Shapes, Spade, Sparkles, Swords, Trophy, Users, WandSparkles, WholeWord,
} from 'lucide-react';
import type { CatalogProduct } from '../shared/types';
import { storeGenres, type StoreGenre } from '../shared/store-collections';

const genreIcons: Record<StoreGenre, typeof Swords> = {
  'Action & adventure': Swords, Shooter: Crosshair, 'Role playing': WandSparkles, 'Racing & flying': CarFront, Sports: Trophy,
  Strategy: Castle, Simulation: Plane, Fighting: HandFist, Platformer: Footprints, 'Puzzle & trivia': Puzzle, 'Family & kids': Baby,
  'Card & board': Spade, Classics: Joystick, Casino: Dices, 'Multi-Player Online Battle Arena': Users, Music, Educational: GraduationCap,
  Word: WholeWord, Other: Shapes,
};

/** Shorter names for tiles and menus; requests keep the Store's own spelling. */
export const genreLabel = (genre: StoreGenre) => genre === 'Multi-Player Online Battle Arena' ? 'MOBA' : genre;

/** How many cards of at least `min` pixels fit across the element, so rows page instead of scrolling. */
export function useColumns(min = 176, gap = 13) {
  const ref = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(6);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const measure = () => { if (element.clientWidth > 0) setColumns(Math.max(2, Math.floor((element.clientWidth + gap) / (min + gap)))); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [min, gap]);
  return [ref, columns] as const;
}

/** One Store shelf: a single row of cards with page buttons instead of a scrollbar. */
export function StoreRail({ title, products, card, onSeeAll, loading, error }: {
  title: string; products: CatalogProduct[]; card: (product: CatalogProduct) => ReactNode;
  onSeeAll?: () => void; loading?: boolean; error?: string;
}) {
  const [ref, columns] = useColumns();
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(products.length / columns));
  const current = Math.min(page, pages - 1);
  return <section className="store-rail" aria-label={title}>
    <header className="store-rail-head">
      <h2>{title}</h2>
      {pages > 1 ? <span className="store-rail-pages">{current + 1} / {pages}</span> : null}
      <div className="store-rail-nav">
        {pages > 1 ? <>
          <button type="button" aria-label={`Previous ${title}`} disabled={current === 0} onClick={() => setPage(current - 1)}><ChevronLeft /></button>
          <button type="button" aria-label={`Next ${title}`} disabled={current >= pages - 1} onClick={() => setPage(current + 1)}><ChevronRight /></button>
        </> : null}
        {onSeeAll ? <button type="button" className="store-see-all" onClick={onSeeAll}>See all</button> : null}
      </div>
    </header>
    <div ref={ref} className="catalog-grid store-rail-row" data-gamepad-grid style={{ '--rail-columns': columns } as CSSProperties}>
      {loading ? Array.from({ length: columns }, (_, index) => <div key={index} className="store-card-skeleton" aria-hidden="true" />)
        : error ? <p className="store-rail-error">{error}</p>
          : products.slice(current * columns, current * columns + columns).map(card)}
    </div>
  </section>;
}

/** The big rotating banner of the top trending games. */
export function StoreHero({ products, price, open }: { products: CatalogProduct[]; price: (product: CatalogProduct) => ReactNode; open: (product: CatalogProduct) => void }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = Math.min(products.length, 5);
  useEffect(() => {
    if (paused || count < 2 || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => setIndex(value => (value + 1) % count), 8000);
    return () => window.clearInterval(timer);
  }, [paused, count]);
  if (!count) return null;
  const shown = index % count, product = products[shown];
  const art = product.heroUrl ?? product.posterUrl;
  return <section className="store-hero-carousel" aria-roledescription="carousel" aria-label="Trending now"
    onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
    <div className="store-hero-art">{art ? <img key={art} src={art} alt="" /> : <Gamepad2 />}</div>
    <div className="store-hero-copy">
      <span className="overline"><Sparkles />Trending now</span>
      <h2>{product.title}</h2>
      <small>{[product.publisher ?? 'Microsoft Store', product.categories[0]].filter(Boolean).join(' · ')}</small>
      {product.description ? <p>{product.description}</p> : null}
      <div className="store-hero-actions">{price(product)}<button type="button" className="primary" onClick={() => open(product)}>View game</button></div>
    </div>
    <div className="store-hero-picks" role="tablist" aria-label="Trending games">
      {products.slice(0, count).map((entry, position) => <button key={entry.productId} type="button" role="tab" aria-selected={position === shown} aria-label={entry.title}
        className={position === shown ? 'active' : undefined} onClick={() => setIndex(position)}>
        {entry.posterUrl ? <img src={entry.posterUrl} alt="" /> : <Gamepad2 />}
      </button>)}
    </div>
  </section>;
}

export function StoreGenreTiles({ open }: { open: (genre: StoreGenre) => void }) {
  return <div className="store-genres" data-gamepad-grid>
    {storeGenres.map((genre, index) => {
      const Icon = genreIcons[genre];
      return <button key={genre} type="button" className="store-genre" title={genre} style={{ '--genre-hue': Math.round(index * 360 / storeGenres.length) } as CSSProperties} onClick={() => open(genre)}>
        <Icon /><span>{genreLabel(genre)}</span>
      </button>;
    })}
  </div>;
}
