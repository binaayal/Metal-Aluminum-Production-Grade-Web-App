import { describe, expect, it } from 'vitest';
import { formatQty, parseQty } from './purchasing';

describe('purchase order quantities', () => {
  it('parses up to 4 decimals and refuses anything else', () => {
    expect(parseQty('12.5')).toBe(12.5);
    expect(parseQty('1,250')).toBe(1250);
    expect(parseQty('0.3333')).toBe(0.3333);
    expect(parseQty('0.12345')).toBeNull();
    expect(parseQty('0')).toBeNull();
    expect(parseQty('-1')).toBeNull();
    expect(parseQty('abc')).toBeNull();
  });

  it('formats without trailing zeros', () => {
    expect(formatQty(12.5)).toBe('12.5');
    expect(formatQty(1250)).toBe('1,250');
    expect(formatQty(0.3333)).toBe('0.3333');
  });
});
