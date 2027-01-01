// Language of the text the server writes: error and validation messages, CSV reports,
// statement lines. Each request runs with its own language (see app.ts): the one the app
// asks for in the X-Locale header, else the signed-in user's saved choice, else the
// browser's Accept-Language, else English. Outside a request (scripts, tests) it's English.
// The Amharic dictionary must list every English key: the type checker enforces it.
import { AsyncLocalStorage } from 'node:async_hooks';
import { en } from './en.js';
import { am } from './am.js';
import { ETHIOPIAN_MONTHS, toEthiopian } from './calendar.js';

export const LOCALES = ['en', 'am'] as const;
export type Locale = (typeof LOCALES)[number];
export type MessageKey = keyof typeof en;

const dictionaries: Record<Locale, Record<MessageKey, string>> = { en, am };

export const isLocale = (value: unknown): value is Locale => value === 'en' || value === 'am';

interface LocaleContext {
  locale: Locale;
  /** Chosen by the request itself (X-Locale), so the account's saved language doesn't override it. */
  explicit: boolean;
}

const store = new AsyncLocalStorage<LocaleContext>();

/** The first supported language in an Accept-Language header ("am-ET,am;q=0.9,en" → am). */
function fromAcceptLanguage(header: string | undefined): Locale | null {
  for (const part of (header ?? '').split(',')) {
    const tag = part.split(';')[0].trim().toLowerCase().split('-')[0];
    if (isLocale(tag)) return tag;
  }
  return null;
}

/** Run `next` (the rest of the request) in the language its headers ask for. */
export function runWithRequestLocale(headers: Record<string, string | string[] | undefined>, next: () => void): void {
  const requested = headers['x-locale'];
  const explicit = isLocale(requested);
  const accept = headers['accept-language'];
  store.run({ locale: explicit ? requested : fromAcceptLanguage(typeof accept === 'string' ? accept : undefined) ?? 'en', explicit }, next);
}

/** Once the user is known: their saved language, unless the request chose one. */
export function adoptAccountLocale(locale: string): void {
  const context = store.getStore();
  if (context && !context.explicit && isLocale(locale)) context.locale = locale;
}

/** Run `fn` in a given language (tests, scripts). */
export const withLocale = <T>(locale: Locale, fn: () => T): T => store.run({ locale, explicit: true }, fn);

export const currentLocale = (): Locale => store.getStore()?.locale ?? 'en';

type Vars = Record<string, string | number>;

/** Text for `key` in the current request's language, with {placeholders} filled in. */
export function t(key: MessageKey, vars?: Vars): string {
  const text = dictionaries[currentLocale()][key] ?? en[key];
  return vars ? text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole)) : text;
}

export const isMessageKey = (text: string): text is MessageKey => Object.prototype.hasOwnProperty.call(en, text);

/** Translate text that may be a message key (validation schemas declare keys), else return it as is. */
export const tMaybe = (text: string): string => (isMessageKey(text) ? t(text) : text);

/** A status value ("In Production", "partially_received") as shown to people, else as is. */
export function statusLabel(status: string): string {
  const key = `status.${status.toLowerCase().replace(/\s+/g, '_')}`;
  return isMessageKey(key) ? t(key) : status;
}

/**
 * A Gregorian date (YYYY-MM-DD) in a message: as is in English, in the Ethiopian calendar in
 * Amharic ("ታኅሣሥ 23፣ 2019"), as the app shows dates. CSV files keep YYYY-MM-DD for spreadsheets.
 */
export function formatDate(isoDate: string): string {
  const e = currentLocale() === 'am' ? toEthiopian(isoDate) : null;
  return e ? `${ETHIOPIAN_MONTHS[e.month - 1]} ${e.day}፣ ${e.year}` : isoDate;
}

/** How long to wait, from milliseconds: "1 minute", "15 minutes", "30 seconds". */
export function waitTime(ms: number): string {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  if (seconds < 60) return t(seconds === 1 ? 'time.second' : 'time.seconds', { count: seconds });
  const minutes = Math.ceil(seconds / 60);
  return t(minutes === 1 ? 'time.minute' : 'time.minutes', { count: minutes });
}
