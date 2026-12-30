import { describe, expect, it } from 'vitest';
import { endOfDay, localDate, startOfDay } from './dates';

describe('date filter helpers', () => {
  it('bounds a local calendar day inclusively', () => {
    const start = new Date(startOfDay('2026-12-30')!);
    const end = new Date(endOfDay('2026-12-30')!);
    expect([start.getFullYear(), start.getMonth(), start.getDate(), start.getHours()]).toEqual([2026, 11, 30, 0]);
    expect([end.getDate(), end.getHours(), end.getMinutes(), end.getMilliseconds()]).toEqual([30, 23, 59, 999]);
  });

  it('leaves an empty bound unset', () => {
    expect(startOfDay('')).toBeUndefined();
    expect(endOfDay(undefined)).toBeUndefined();
  });

  it('formats local dates relative to today', () => {
    expect(localDate(0)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(localDate(1) > localDate(0)).toBe(true);
  });
});
