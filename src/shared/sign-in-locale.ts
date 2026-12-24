/**
 * Mirrors the backend's `login --locale` check: language-REGION,
 * language-Script-REGION or a numeric UN M.49 region such as es-419.
 */
export function validSignInLocale(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 35 && /^[A-Za-z]{2,3}(?:-[A-Za-z]{4})?-(?:[A-Za-z]{2}|[0-9]{3})$/.test(value);
}

/** The chosen language, else the first system language the backend accepts; undefined keeps the backend default (en-US). */
export function signInLocale(chosen: string | undefined, system: readonly string[]): string | undefined {
  return validSignInLocale(chosen) ? chosen : system.find(validSignInLocale);
}

export const signInLocales: ReadonlyArray<readonly [string, string]> = [
  ['en-US', 'English (United States)'], ['en-GB', 'English (United Kingdom)'], ['cs-CZ', 'Čeština'], ['da-DK', 'Dansk'],
  ['de-DE', 'Deutsch'], ['es-ES', 'Español (España)'], ['es-MX', 'Español (México)'], ['fr-FR', 'Français (France)'],
  ['fr-CA', 'Français (Canada)'], ['it-IT', 'Italiano'], ['nl-NL', 'Nederlands'], ['nb-NO', 'Norsk'], ['pl-PL', 'Polski'],
  ['pt-BR', 'Português (Brasil)'], ['pt-PT', 'Português (Portugal)'], ['ru-RU', 'Русский'], ['fi-FI', 'Suomi'],
  ['sv-SE', 'Svenska'], ['tr-TR', 'Türkçe'], ['ja-JP', '日本語'], ['ko-KR', '한국어'], ['zh-CN', '中文（简体）'], ['zh-TW', '中文（繁體）'],
];
