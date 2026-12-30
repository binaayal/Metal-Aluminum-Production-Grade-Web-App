import { describe, expect, it } from 'vitest';
import { formatETB, formatSantim, parseETB } from './money';

describe('money formatting', () => {
  it('formats santim as ETB with grouping and two decimals', () => {
    expect(formatSantim(1234567)).toBe('12,345.67');
    expect(formatSantim(5)).toBe('0.05');
    expect(formatSantim(-100)).toBe('-1.00');
    expect(formatETB(0)).toBe('ETB 0.00');
    expect(formatSantim(899_999_999_999_999)).toBe('8,999,999,999,999.99');
  });
});

describe('money parsing', () => {
  it('parses typed amounts to exact santim without floating point', () => {
    expect(parseETB('12,345.67')).toBe(1234567);
    expect(parseETB('0.1')).toBe(10);
    expect(parseETB('0.29')).toBe(29); // 0.29 * 100 = 28.999999999999996 in floating point
    expect(parseETB('1.005')).toBeNull(); // no third decimal
    expect(parseETB('ETB 50')).toBe(5000);
    expect(parseETB(' 7 ')).toBe(700);
  });

  it('rejects junk, negatives (unless allowed), and amounts past the safe range', () => {
    for (const bad of ['', 'abc', '1.2.3', '1e5', '-5', '12,34x', '9000000000000000']) {
      expect(parseETB(bad), bad).toBeNull();
    }
    expect(parseETB('-5', { allowNegative: true })).toBe(-500);
  });
});
