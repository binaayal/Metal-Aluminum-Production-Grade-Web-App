import { describe, expect, it } from 'vitest';
import { monthRange, yearToDate } from './periods';

describe('quick ranges in the calendar people use (L.3)', () => {
  it('uses Gregorian months and years in English', () => {
    expect(monthRange('2027-01-01', 0, 'gregorian')).toEqual(['2027-01-01', '2027-01-01']);
    expect(monthRange('2027-01-01', 1, 'gregorian')).toEqual(['2026-12-01', '2026-12-31']);
    expect(monthRange('2027-03-15', 1, 'gregorian')).toEqual(['2027-02-01', '2027-02-28']);
    expect(yearToDate('2027-01-01', 'gregorian')).toEqual(['2027-01-01', '2027-01-01']);
  });

  it('uses Ethiopian months and years in Amharic', () => {
    // 2027-01-01 is Tahsas 23, 2019
    expect(monthRange('2027-01-01', 0, 'ethiopian')).toEqual(['2026-12-10', '2027-01-01']); // Tahsas 1 → today
    expect(monthRange('2027-01-01', 1, 'ethiopian')).toEqual(['2026-11-10', '2026-12-09']); // Hidar, 30 days
    expect(yearToDate('2027-01-01', 'ethiopian')).toEqual(['2026-09-11', '2027-01-01']); // Meskerem 1, 2019
    // Meskerem: last month is Pagume of the year before (5 days in 2018)
    expect(monthRange('2026-09-20', 1, 'ethiopian')).toEqual(['2026-09-06', '2026-09-10']);
    // Pagume 6 of a leap year; last month is Nehase
    expect(monthRange('2023-09-11', 0, 'ethiopian')).toEqual(['2023-09-06', '2023-09-11']);
    expect(monthRange('2023-09-11', 1, 'ethiopian')).toEqual(['2023-08-07', '2023-09-05']);
  });
});
