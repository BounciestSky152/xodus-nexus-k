import { describe, expect, it } from 'vitest';
import { searchShortcut } from './App';

const key = (value: string, mods: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey', boolean>> = {}) => ({ key: value, ctrlKey: false, metaKey: false, altKey: false, ...mods });

describe('search shortcut', () => {
  it('answers "/" outside text fields and Ctrl+F anywhere', () => {
    expect(searchShortcut(key('/'), { tagName: 'BODY' })).toBe(true);
    expect(searchShortcut(key('f', { ctrlKey: true }), { tagName: 'INPUT' })).toBe(true);
    expect(searchShortcut(key('F', { metaKey: true }), null)).toBe(true);
  });
  it('leaves typing and other shortcuts alone', () => {
    expect(searchShortcut(key('/'), { tagName: 'INPUT' })).toBe(false);
    expect(searchShortcut(key('/'), { tagName: 'TEXTAREA' })).toBe(false);
    expect(searchShortcut(key('/'), { tagName: 'DIV', isContentEditable: true })).toBe(false);
    expect(searchShortcut(key('f'), { tagName: 'BODY' })).toBe(false);
    expect(searchShortcut(key('f', { ctrlKey: true, altKey: true }), { tagName: 'BODY' })).toBe(false);
    expect(searchShortcut(key('/', { ctrlKey: true }), { tagName: 'BODY' })).toBe(false);
  });
});
