import { Fragment, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/** Height of the page-button row, including the space above it (matches `.paged-pager`). */
const PAGER = 38;

/**
 * A list that shows as many rows as fit its space, with page buttons instead of a scrollbar.
 * The box takes its size from the layout, never from its rows, so the measurement can't feed back on
 * itself; it only keeps room for one row (plus the page buttons when there is more than one row).
 * Rows are expected to share one height.
 */
export function Paged<T>({ items, keyOf, render, label, as = 'div', className = '', listClassName = '', style }: {
  items: T[]; keyOf: (item: T) => string; render: (item: T) => ReactNode; label: string;
  as?: 'div' | 'ul'; className?: string; listClassName?: string; style?: CSSProperties;
}) {
  const box = useRef<HTMLDivElement>(null), list = useRef<HTMLElement | null>(null);
  const [fit, setFit] = useState(0), [least, setLeast] = useState<number>(), [page, setPage] = useState(0);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => {
      const row = list.current?.firstElementChild as HTMLElement | null;
      if (!row || !list.current) return;
      const gap = parseFloat(getComputedStyle(list.current).rowGap) || 0, height = row.offsetHeight + gap, room = element.clientHeight + gap;
      const all = Math.floor(room / height);
      const next = items.length <= all ? all : Math.max(1, Math.floor((room - PAGER) / height));
      const floor = row.offsetHeight + (items.length > 1 ? PAGER : 0);
      setFit(current => current === next ? current : next);
      setLeast(current => current === floor ? current : floor);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [items.length]);
  const size = fit || 1, pages = Math.max(1, Math.ceil(items.length / size)), current = Math.min(page, pages - 1);
  const Items = as;
  return <div className={`paged ${className}`} ref={box} style={{ minHeight: least, ...style }}>
    <Items className={`paged-items ${listClassName}`} ref={(node: HTMLElement | null) => { list.current = node; }}>
      {items.slice(current * size, current * size + size).map(item => <Fragment key={keyOf(item)}>{render(item)}</Fragment>)}
    </Items>
    {pages > 1 ? <div className="paged-pager">
      <button type="button" aria-label={`Previous ${label}`} disabled={current === 0} onClick={() => setPage(current - 1)}><ChevronLeft /></button>
      <span>{current + 1} / {pages}</span>
      <button type="button" aria-label={`Next ${label}`} disabled={current >= pages - 1} onClick={() => setPage(current + 1)}><ChevronRight /></button>
    </div> : null}
  </div>;
}
