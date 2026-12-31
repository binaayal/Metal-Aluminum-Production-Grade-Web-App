import { describe, expect, it } from 'vitest';
import { depositOf, documentTotals, lineTotal, vatOf } from '../src/lib/pricing.js';

// Pure arithmetic: no database involved
describe('order-to-cash arithmetic', () => {
  it('computes VAT at 15%, rounding half up to the santim', () => {
    expect(vatOf(100_00, 1500)).toBe(15_00);
    expect(vatOf(3, 1500)).toBe(0); // 0.45 santim → 0
    expect(vatOf(4, 1500)).toBe(1); // 0.60 santim → 1
    expect(vatOf(10, 1500)).toBe(2); // 1.50 santim → 2 (half up)
    expect(vatOf(12_345_67, 0)).toBe(0);
  });

  it('computes deposits, rounding half up', () => {
    expect(depositOf(1_150_00, 50)).toBe(575_00);
    expect(depositOf(101, 50)).toBe(51); // 50.5 → 51
    expect(depositOf(1_000_00, 0)).toBe(0);
    expect(depositOf(1_000_00, 100)).toBe(1_000_00);
  });

  it('totals priced lines plus VAT, with the deposit on the VAT-inclusive total', () => {
    const t = documentTotals({ lines: [{ quantity: 3, unitPrice: 1_000_00 }, { quantity: 2, unitPrice: 250_50 }], vatRateBp: 1500, depositPercent: 50 });
    expect(t).toEqual({ source: 'lines', subtotal: 3_501_00, vatRateBp: 1500, vat: 525_15, total: 4_026_15, depositPercent: 50, depositRequired: 2_013_08 });
  });

  it('falls back to a Phase 1 single price, and reports unpriced documents as such', () => {
    expect(documentTotals({ lines: [{ quantity: 1, unitPrice: null }], vatRateBp: 0, depositPercent: 0, legacyPrice: 5_000_00 })).toMatchObject({ source: 'legacy', total: 5_000_00, vat: null });
    expect(documentTotals({ lines: [{ quantity: 1, unitPrice: 100 }, { quantity: 1, unitPrice: null }], vatRateBp: 1500, depositPercent: 50 })).toMatchObject({ source: 'none', total: null });
  });

  it('never loses precision on large amounts and refuses ones past the safe range', () => {
    expect(lineTotal(1_000, 899_999_999_999)).toBe(899_999_999_999_000);
    expect(() => lineTotal(10_000, 899_999_999_999)).toThrow(/too large/);
  });
});
