import { describe, expect, it } from 'vitest';
import { currentPeriod } from './payroll';

describe('pay periods', () => {
  it('is the Sunday–Saturday week, or the calendar month', () => {
    expect(currentPeriod('2027-01-01', 'weekly')).toEqual({ start: '2026-12-27', end: '2027-01-02' }); // a Friday
    expect(currentPeriod('2026-12-27', 'weekly')).toEqual({ start: '2026-12-27', end: '2027-01-02' }); // the Sunday itself
    expect(currentPeriod('2027-01-02', 'weekly')).toEqual({ start: '2026-12-27', end: '2027-01-02' }); // the Saturday
    expect(currentPeriod('2028-02-10', 'monthly')).toEqual({ start: '2028-02-01', end: '2028-02-29' }); // leap year
  });
});
