import { afterEach, describe, expect, it } from 'vitest';
import { en } from './en';
import { am } from './am';
import { getLocale, labelMap, setLocale, t, tc, tMaybe, type MessageKey } from '.';
import { reservationReason, statusLabel } from './labels';
import { formatETB, parseETB } from '../api/money';

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const keys = Object.keys(en) as MessageKey[];

afterEach(async () => {
  await setLocale('en');
});

describe('the Amharic dictionary (L.1)', () => {
  it('has every English key, and nothing else', () => {
    expect(Object.keys(am).sort()).toEqual([...keys].sort());
  });

  it('has a real translation for every key', () => {
    const empty = keys.filter((k) => !am[k].trim());
    expect(empty).toEqual([]);
    // Same as English is allowed only for symbols, codes and examples that are not words
    const sameAsEnglish = keys.filter((k) => am[k] === en[k] && /[A-Za-z]{3,}/.test(en[k]));
    expect(sameAsEnglish).toEqual(['auth.emailPlaceholder']);
  });

  it('keeps the same {placeholders} as English, so no value goes missing', () => {
    const mismatched = keys.filter((k) => placeholders(am[k]).join() !== placeholders(en[k]).join());
    expect(mismatched).toEqual([]);
  });

  it('has both forms of every count-dependent text', () => {
    const missingPlural = keys.filter((k) => k.endsWith('.one') && !(`${k.slice(0, -4)}.other` in en));
    expect(missingPlural).toEqual([]);
  });
});

describe('t() and friends', () => {
  it('answers in the current language and fills placeholders', async () => {
    expect(t('common.save')).toBe('Save');
    expect(t('common.pagination.page', { page: 2, count: 5 })).toBe('Page 2 of 5');
    await setLocale('am');
    expect(getLocale()).toBe('am');
    expect(t('common.save')).toBe('አስቀምጥ');
    expect(t('common.pagination.page', { page: 2, count: 5 })).toBe('ገጽ 2 ከ5');
  });

  it('picks the singular or plural form', () => {
    expect(tc('orders.lines', 1)).toBe('1 line item');
    expect(tc('orders.lines', 3)).toBe('3 line items');
    expect(tc('orders.lines', 0)).toBe('0 line items');
  });

  it('labels server values in the current language, and passes unknown ones through', async () => {
    expect(statusLabel('In Progress')).toBe('In Progress');
    expect(statusLabel('partially_received')).toBe('Partly received');
    expect(statusLabel('something_new')).toBe('something_new');
    await setLocale('am');
    expect(statusLabel('In Progress')).toBe('በሂደት ላይ');
    const labels = labelMap({ draft: 'status.draft' });
    expect(labels.draft).toBe('ረቂቅ');
    await setLocale('en');
    expect(labels.draft).toBe('Draft'); // the same map follows the language
  });

  it('translates reasons the server gives for closing a reservation, not ones people typed', async () => {
    expect(reservationReason('Delivered')).toBe('Delivered');
    await setLocale('am');
    expect(reservationReason('Delivered')).toBe('ተረክቧል');
    expect(reservationReason('Job completed')).toBe('ሥራው ተጠናቋል');
    expect(reservationReason('Customer changed the order')).toBe('Customer changed the order');
    expect(reservationReason('constructor')).toBe('constructor');
  });

  it('translates validation keys and leaves other messages alone', () => {
    expect(tMaybe('validation.nameRequired')).toBe('Name is required');
    expect(tMaybe('Customer not found.')).toBe('Customer not found.');
    expect(tMaybe(undefined)).toBe('');
  });

  it('shows the currency in the current language and reads both back', async () => {
    expect(formatETB(123456)).toBe('ETB 1,234.56');
    await setLocale('am');
    expect(formatETB(123456)).toBe('ብር 1,234.56');
    expect(parseETB('ብር 1,234.56')).toBe(123456);
    expect(parseETB('ETB 1,234.56')).toBe(123456);
  });

  it('loads Amharic only when it is picked', async () => {
    expect(t('common.save')).toBe('Save');
    await setLocale('am'); // downloads ./am the first time
    expect(t('common.save')).toBe('አስቀምጥ');
  });

  it('ignores unsupported languages', async () => {
    await setLocale('fr' as never);
    expect(getLocale()).toBe('en');
  });
});
