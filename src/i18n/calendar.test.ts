import { describe, expect, it } from 'vitest';
import { daysInEthiopianMonth, fromEthiopian, isEthiopianLeapYear, toEthiopian } from './calendar';

describe('Ethiopian calendar (L.3)', () => {
  it('converts known dates', () => {
    expect(toEthiopian('2027-01-01')).toEqual({ year: 2019, month: 4, day: 23 }); // Tahsas 23
    expect(toEthiopian('2027-01-07')).toEqual({ year: 2019, month: 4, day: 29 }); // Genna
    expect(toEthiopian('2026-09-11')).toEqual({ year: 2019, month: 1, day: 1 }); // Enkutatash
    expect(toEthiopian('2023-09-11')).toEqual({ year: 2015, month: 13, day: 6 }); // Pagume 6 of a leap year
    expect(toEthiopian('2023-09-12')).toEqual({ year: 2016, month: 1, day: 1 }); // new year a day later
    expect(toEthiopian('1896-03-01')).toEqual({ year: 1888, month: 6, day: 23 }); // Adwa, Yekatit 23
    expect(toEthiopian('2000-02-29')).toEqual({ year: 1992, month: 6, day: 21 });
  });

  it('converts back, and every day from 1900 to 2100 round-trips in order', () => {
    expect(fromEthiopian({ year: 2019, month: 4, day: 23 })).toBe('2027-01-01');
    let previous = toEthiopian('1899-12-31')!;
    for (let ms = Date.UTC(1900, 0, 1); ms <= Date.UTC(2100, 11, 31); ms += 86_400_000) {
      const iso = new Date(ms).toISOString().slice(0, 10);
      const e = toEthiopian(iso)!;
      expect(fromEthiopian(e)).toBe(iso);
      const lastOfMonth = previous.day === daysInEthiopianMonth(previous.year, previous.month);
      const next = !lastOfMonth
        ? { ...previous, day: previous.day + 1 }
        : previous.month === 13
          ? { year: previous.year + 1, month: 1, day: 1 }
          : { ...previous, month: previous.month + 1, day: 1 };
      if (e.year !== next.year || e.month !== next.month || e.day !== next.day) throw new Error(`${iso}: ${JSON.stringify(e)} after ${JSON.stringify(previous)}`);
      previous = e;
    }
  });

  it('knows leap years and month lengths', () => {
    expect([2011, 2015, 2019].map(isEthiopianLeapYear)).toEqual([true, true, true]);
    expect([2016, 2017, 2018].map(isEthiopianLeapYear)).toEqual([false, false, false]);
    expect(daysInEthiopianMonth(2019, 1)).toBe(30);
    expect(daysInEthiopianMonth(2019, 13)).toBe(6);
    expect(daysInEthiopianMonth(2018, 13)).toBe(5);
  });

  it('refuses dates that do not exist', () => {
    expect(toEthiopian('2027-02-30')).toBeNull();
    expect(toEthiopian('27-01-01')).toBeNull();
    expect(toEthiopian('')).toBeNull();
    expect(fromEthiopian({ year: 2018, month: 13, day: 6 })).toBeNull(); // not a leap year
    expect(fromEthiopian({ year: 2019, month: 14, day: 1 })).toBeNull();
    expect(fromEthiopian({ year: 2019, month: 1, day: 31 })).toBeNull();
    expect(fromEthiopian({ year: 2019, month: 1, day: 0 })).toBeNull();
  });
});
