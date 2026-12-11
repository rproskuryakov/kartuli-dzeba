/**
 * Interface translations (English, Georgian, Russian). English is what the server renders and the
 * fallback for anything missing; the browser swaps text for the visitor's language (see
 * `src/scripts/i18n.ts`). Only the interface is translated: event titles, venues and descriptions
 * stay as the sources wrote them. Erasable TypeScript only, because the tests run it under Node.
 */
import { DICT } from './i18n-dict.ts';

export const LANGS = ['en', 'ka', 'ru'] as const;
export type Lang = (typeof LANGS)[number];

/** Names in their own language, for the menu. */
export const LANG_NAMES: Record<Lang, { short: string; name: string }> = {
  en: { short: 'EN', name: 'English' },
  ka: { short: 'KA', name: 'ქართული' },
  ru: { short: 'RU', name: 'Русский' },
};

const LOCALES: Record<Lang, string> = { en: 'en-GB', ka: 'ka-GE', ru: 'ru-RU' };

export const LANG_STORAGE_KEY = 'kartuli-dzeba:lang';

let current: Lang = 'en';

export function isLang(value: unknown): value is Lang {
  return typeof value === 'string' && (LANGS as readonly string[]).includes(value);
}

export function getLang(): Lang {
  return current;
}

export function setLang(lang: Lang): void {
  current = lang;
}

export function locale(): string {
  return LOCALES[current];
}

type Params = Record<string, string | number>;

function fill(text: string, params?: Params): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in params ? String(params[name]) : whole));
}

/** The text for `key` in the current language, else English, else the key itself. */
export function t(key: string, params?: Params): string {
  return fill(DICT[current][key] ?? DICT.en[key] ?? key, params);
}

/** A counted phrase: picks `key.one`, `key.few`, `key.many` or `key.other` by the language's plural rules. `{n}` is filled in. */
export function tn(key: string, n: number, params?: Params): string {
  const form = new Intl.PluralRules(locale()).select(n);
  const dict = DICT[current];
  const text = dict[`${key}.${form}`] ?? dict[`${key}.other`] ?? DICT.en[`${key}.${form}`] ?? DICT.en[`${key}.other`] ?? key;
  return fill(text, { n, ...params });
}

const formats = new Map<string, Intl.DateTimeFormat>();

/** A Tbilisi-time formatter in the current language; formatters are kept per language and options. */
export function dtf(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${current}|${JSON.stringify(options)}`;
  let f = formats.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale(), { timeZone: 'Asia/Tbilisi', ...options });
    formats.set(key, f);
  }
  return f;
}

export function categoryLabel(category: string): string {
  return t(`cat.${category}`);
}

/** The English name, whatever the interface language: search indexes this so results do not change with it. */
export function englishCategoryLabel(category: string): string {
  return DICT.en[`cat.${category}`] ?? category;
}

export function districtLabel(district: string): string {
  return t(`district.${district}`);
}

/** The language to start in: the one the visitor chose before, else English. */
export function savedLang(storage: Pick<Storage, 'getItem'> | undefined): Lang {
  try {
    const value = storage?.getItem(LANG_STORAGE_KEY);
    return isLang(value) ? value : 'en';
  } catch {
    // Storage can be blocked (private mode).
    return 'en';
  }
}
