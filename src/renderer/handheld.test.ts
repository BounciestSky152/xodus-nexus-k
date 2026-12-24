import { describe, expect, it } from 'vitest';
import { layouts, readLayout, typeInto } from './handheld';

class FakeField {
  private current = ''; events: string[] = []; selectionStart: number | null = null; selectionEnd: number | null = null;
  get value() { return this.current; }
  set value(next: string) { this.current = next; }
  setSelectionRange(start: number, end: number) { this.selectionStart = start; this.selectionEnd = end; }
  dispatchEvent(event: Event) { this.events.push(event.type); return true; }
}
const field = (value: string, start = value.length, end = start) => { const f = new FakeField(); f.value = value; f.selectionStart = start; f.selectionEnd = end; return f; };
const storage = (value: string | null) => ({ getItem: () => value }) as unknown as Storage;

describe('handheld mode', () => {
  it('types at the caret and replaces a selection, sending an input event', () => {
    const f = field('hlo', 1); typeInto(f, 'e'); expect(f.value).toBe('helo'); expect(f.selectionStart).toBe(2); expect(f.events).toEqual(['input']);
    const g = field('hello', 1, 4); typeInto(g, 'a'); expect(g.value).toBe('hao');
  });
  it('erases the character before the caret, or the selection', () => {
    const f = field('hello', 5); typeInto(f, 'Backspace'); expect(f.value).toBe('hell'); expect(f.selectionStart).toBe(4);
    const g = field('hello', 1, 4); typeInto(g, 'Backspace'); expect(g.value).toBe('ho');
    const h = field('', 0); typeInto(h, 'Backspace'); expect(h.value).toBe('');
  });
  it('types at the end of fields without a caret, like number fields', () => {
    const f = field('12'); f.selectionStart = null; f.selectionEnd = null; typeInto(f, '3'); expect(f.value).toBe('123');
  });
  it('reads only a saved handheld choice as handheld', () => {
    expect(readLayout(storage('handheld'))).toBe('handheld');
    expect(readLayout(storage('weird'))).toBe('desktop'); expect(readLayout(storage(null))).toBe('desktop');
    expect(layouts.map(([value]) => value)).toEqual(['desktop', 'handheld']);
  });
});
