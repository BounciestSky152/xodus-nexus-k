import { useEffect, useState } from 'react';

/**
 * Handheld mode: bigger touch targets and an on-screen keyboard for text fields.
 * Mouse and keyboard keep working. Saved on this device, like Appearance.
 */
export type Layout = 'desktop' | 'handheld';
export const layouts: [Layout, string][] = [['desktop', 'Desktop'], ['handheld', 'Handheld']];
const layoutKey = 'xodus-nexus.layout';
const storageOf = (storage?: Storage) => storage ?? window.localStorage;

export function readLayout(storage?: Storage): Layout {
  try { return storageOf(storage).getItem(layoutKey) === 'handheld' ? 'handheld' : 'desktop'; } catch { return 'desktop'; }
}
export function applyLayout(layout: Layout, root: HTMLElement = document.documentElement): void {
  if (layout === 'handheld') root.dataset.layout = 'handheld'; else delete root.dataset.layout;
}
export function saveLayout(layout: Layout, storage?: Storage): void {
  applyLayout(layout);
  try { storageOf(storage).setItem(layoutKey, layout); } catch { /* Applies for this session only. */ }
  window.dispatchEvent(new Event('xodus-layout'));
}
/** The launcher window only; the overlay keeps its own compact layout. */
export function applySavedLayout(): void {
  applyLayout(readLayout());
  window.addEventListener('storage', event => { if (event.key === layoutKey) { applyLayout(readLayout()); window.dispatchEvent(new Event('xodus-layout')); } });
}
export function useLayout(): Layout {
  const [layout, setLayout] = useState(() => readLayout());
  useEffect(() => { const sync = () => setLayout(readLayout()); window.addEventListener('xodus-layout', sync); return () => window.removeEventListener('xodus-layout', sync); }, []);
  return layout;
}

type Field = HTMLInputElement | HTMLTextAreaElement;
const textTypes = new Set(['', 'text', 'search', 'email', 'url', 'password', 'tel', 'number']);
/** Text fields the on-screen keyboard can type into. */
export function typeableField(element: EventTarget | null): element is Field {
  if (typeof HTMLElement === 'undefined' || !(element instanceof HTMLElement)) return false;
  if (element instanceof HTMLTextAreaElement) return !element.readOnly && !element.disabled;
  return element instanceof HTMLInputElement && textTypes.has(element.type) && !element.readOnly && !element.disabled;
}

/** Types one key the way a real key press would, so React's controlled fields see the change. */
export function typeInto(field: Pick<Field, 'value' | 'dispatchEvent'> & Partial<Pick<Field, 'selectionStart' | 'selectionEnd' | 'setSelectionRange'>>, key: string): void {
  const value = field.value;
  let start = value.length, end = value.length;
  try { start = field.selectionStart ?? value.length; end = field.selectionEnd ?? start; } catch { /* Number fields have no caret: type at the end. */ }
  const erase = key === 'Backspace';
  const from = erase && start === end ? Math.max(0, start - 1) : start;
  const next = value.slice(0, from) + (erase ? '' : key) + value.slice(end);
  // The prototype's setter bypasses React's value tracker, so the input event counts as a change.
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set;
  if (setter) setter.call(field, next); else field.value = next;
  try { field.setSelectionRange?.(from + (erase ? 0 : key.length), from + (erase ? 0 : key.length)); } catch { /* No caret to move. */ }
  field.dispatchEvent(new Event('input', { bubbles: true }));
}
