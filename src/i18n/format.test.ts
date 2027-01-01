import { afterEach, describe, expect, it } from 'vitest';
import { setLocale } from '.';
import { formatDate, formatDateBoth, formatDateTime, formatMonth, formatPeriod } from './format';

afterEach(async () => {
  await setLocale('en');
});

describe('dates on screen (L.3)', () => {
  it('keeps Gregorian YYYY-MM-DD in English', () => {
    expect(formatDate('2027-01-01')).toBe('2027-01-01');
    expect(formatDateBoth('2027-01-01')).toBe('2027-01-01');
    expect(formatMonth('2027-01')).toBe('2027-01');
    expect(formatPeriod('2027-W05')).toBe('2027-W05');
  });

  it('shows the Ethiopian calendar in Amharic', async () => {
    await setLocale('am');
    expect(formatDate('2027-01-01')).toBe('ታኅሣሥ 23፣ 2019');
    expect(formatDate('2023-09-11')).toBe('ጳጉሜ 6፣ 2015');
    expect(formatDateBoth('2027-01-01')).toBe('ታኅሣሥ 23፣ 2019 ዓ.ም (2027-01-01)');
    expect(formatMonth('2027-01')).toBe('ጃንዩዌሪ 2027 እ.ኤ.አ');
    expect(formatPeriod('2027-01-01')).toBe('ታኅሣሥ 23፣ 2019');
    expect(formatPeriod('2027-01')).toBe('ጃንዩዌሪ 2027 እ.ኤ.አ');
    expect(formatPeriod('2027-W05')).toBe('2027 እ.ኤ.አ ሳምንት 5');
  });

  it('uses the local calendar day and time of an instant', async () => {
    const instant = new Date(2027, 0, 1, 9, 5).toISOString(); // 09:05 on 1 January, this machine's time
    expect(formatDate(instant)).toBe('2027-01-01');
    expect(formatDateTime(instant)).toBe('2027-01-01 09:05');
    await setLocale('am');
    expect(formatDateTime(instant)).toBe('ታኅሣሥ 23፣ 2019 09:05');
  });

  it('passes empty and unreadable values through', async () => {
    await setLocale('am');
    expect(formatDate(null)).toBe('');
    expect(formatDate(undefined)).toBe('');
    expect(formatDateTime('')).toBe('');
    expect(formatDate('soon')).toBe('soon');
    expect(formatMonth('2027')).toBe('2027');
  });
});
