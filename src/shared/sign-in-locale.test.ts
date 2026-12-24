import { describe, expect, it } from 'vitest';
import { signInLocale, signInLocales, validSignInLocale } from './sign-in-locale';

describe('sign-in language', () => {
  it('accepts the same shapes as the backend and rejects the rest', () => {
    for (const value of ['pl-PL', 'en-US', 'de-DE', 'zh-Hans-CN', 'es-419']) expect(validSignInLocale(value)).toBe(true);
    for (const value of ['', 'en', 'pl_PL', 'pl-PL&hosted=0', 'en-US-x', 'e-US', 'en-Latn', 'x'.repeat(36), 7, undefined]) expect(validSignInLocale(value)).toBe(false);
  });
  it('prefers the chosen language, then the first usable system language, else the backend default', () => {
    expect(signInLocale('de-DE', ['fr-FR'])).toBe('de-DE');
    expect(signInLocale(undefined, ['en', 'fr-FR', 'de-DE'])).toBe('fr-FR');
    expect(signInLocale('bad', ['en'])).toBeUndefined();
  });
  it('offers only languages the backend accepts', () => {
    expect(signInLocales.every(([value]) => validSignInLocale(value))).toBe(true);
  });
});
