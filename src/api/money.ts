import { t } from '../i18n';
// Money in the UI. Amounts travel as integer santim (1 ETB = 100 santim); this module
// is the only place that converts, and it never uses floating-point arithmetic.

const groups = new Intl.NumberFormat('en-US');

/** 1234567 santim → "12,345.67". */
export function formatSantim(santim: number): string {
  const negative = santim < 0;
  const abs = Math.abs(santim);
  const birr = Math.floor(abs / 100);
  const cents = String(abs % 100).padStart(2, '0');
  return `${negative ? '-' : ''}${groups.format(birr)}.${cents}`;
}

/** 1234567 santim → "ETB 12,345.67" ("ብር 12,345.67" in Amharic). */
export const formatETB = (santim: number): string => `${t('common.currency')} ${formatSantim(santim)}`;

export const MAX_SANTIM = 900_000_000_000_000;

/**
 * "12,345.67" → 1234567 santim, by text, so 0.1 + 0.2 problems can't happen.
 * Accepts thousands separators and up to two decimals; returns null for anything else.
 */
export function parseETB(input: string, { allowNegative = false } = {}): number | null {
  const text = input.trim().replace(/,/g, '').replace(/^(ETB|ብር)\s*/i, '');
  const match = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const [, sign, birr, cents = ''] = match;
  if (sign && !allowNegative) return null;
  const value = Number(birr) * 100 + Number(cents.padEnd(2, '0'));
  if (!Number.isSafeInteger(value) || value > MAX_SANTIM) return null;
  return sign ? -value : value;
}

/** A fresh key per form submission, so retries and double clicks can't duplicate it. */
export const newIdempotencyKey = (): string => crypto.randomUUID();
