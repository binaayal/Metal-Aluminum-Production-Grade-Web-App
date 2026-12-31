// Display language (English / Amharic). `t('key')` reads the current language; changing
// it remounts the screens (main.tsx), so text computed outside components updates too.
// The Amharic dictionary must list every English key: the type checker enforces it.
// English ships with the app; Amharic is downloaded the first time someone picks it.
import { useSyncExternalStore } from 'react';
import { en } from './en';

export type Locale = 'en' | 'am';
export const LOCALES: Locale[] = ['en', 'am'];
export type MessageKey = keyof typeof en;
export type Messages = Record<MessageKey, string>;

const dictionaries: Partial<Record<Locale, Messages>> = { en };

/** Download a language's texts if not here yet. */
async function load(locale: Locale): Promise<void> {
  if (!dictionaries[locale] && locale === 'am') dictionaries.am = (await import('./am')).am;
}
const STORAGE_KEY = 'locale';

const isLocale = (value: unknown): value is Locale => value === 'en' || value === 'am';

function initialLocale(): Locale {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (isLocale(stored)) return stored;
  } catch {
    // storage unavailable
  }
  return typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('am') ? 'am' : 'en';
}

const preferred: Locale = initialLocale();
let current: Locale = 'en'; // until the preferred language's texts are here (see ready())
const listeners = new Set<() => void>();
if (typeof document !== 'undefined') document.documentElement.lang = current;

/** Resolves once this browser's preferred language is loaded; main.tsx renders after it. */
export const ready = (): Promise<void> => setLocale(preferred).catch(() => undefined);

export const getLocale = (): Locale => current;

/** Switch language for this browser (the account's choice is saved separately). */
export async function setLocale(locale: Locale): Promise<void> {
  if (!isLocale(locale) || locale === current) return;
  await load(locale);
  current = locale;
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // storage unavailable: the choice lasts for this page only
  }
  if (typeof document !== 'undefined') document.documentElement.lang = locale;
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The current language; re-renders the component when it changes. */
export const useLocale = (): Locale => useSyncExternalStore(subscribe, getLocale, getLocale);

type Vars = Record<string, string | number>;

function fill(text: string, vars?: Vars): string {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}

/** Text for `key` in the current language, with {placeholders} filled in. */
export function t(key: MessageKey, vars?: Vars): string {
  return fill(dictionaries[current]?.[key] ?? en[key] ?? key, vars);
}

/** Keys that come as a `.one` / `.other` pair, named without the suffix. */
export type PluralKey = { [K in MessageKey]: K extends `${infer Base}.one` ? (`${Base}.other` extends MessageKey ? Base : never) : never }[MessageKey];

/** Text that depends on a count: `tc('orders.count', 3)` → "3 orders"; {count} is filled in. */
export function tc(key: PluralKey, count: number, vars?: Vars): string {
  return t(`${key}.${count === 1 ? 'one' : 'other'}` as MessageKey, { count, ...vars });
}

/** A label lookup that always answers in the current language: `labels[value]`. */
export function labelMap<T extends string>(keys: Record<T, MessageKey>): Record<T, string> {
  const map = {} as Record<T, string>;
  for (const value of Object.keys(keys) as T[]) {
    Object.defineProperty(map, value, { enumerable: true, get: () => t(keys[value]) });
  }
  return map;
}

/** Translate text that may be a message key (e.g. a form validation message), else show it as is. */
export function tMaybe(text: string | undefined): string {
  if (!text) return '';
  return text in en ? t(text as MessageKey) : text;
}

export const LANGUAGE_NAMES: Record<Locale, string> = { en: 'English', am: 'አማርኛ' };
