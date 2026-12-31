import { describe, expect, it } from 'vitest';
import { bpToPercentText, documentTotals, percentTextToBp, quantityTimesPrice, vatOf } from './pricing';

describe('frontend pricing mirrors the server', () => {
  it('computes the same totals as backend/src/lib/pricing.ts', () => {
    // Same case as backend tests/pricing.test.ts
    expect(documentTotals([{ quantity: 3, unitPrice: 1_000_00 }, { quantity: 2, unitPrice: 250_50 }], 1500, 50)).toEqual({
      source: 'lines', subtotal: 3_501_00, vatRateBp: 1500, vat: 525_15, total: 4_026_15, depositPercent: 50, depositRequired: 2_013_08
    });
    expect(vatOf(10, 1500)).toBe(2);
    expect(documentTotals([{ quantity: 1, unitPrice: null }], 1500, 50).source).toBe('none');
  });

  it('converts VAT percentages to basis points and back', () => {
    expect(percentTextToBp('15')).toBe(1500);
    expect(percentTextToBp('7.5')).toBe(750);
    expect(percentTextToBp('0')).toBe(0);
    expect(percentTextToBp('101')).toBeNull();
    expect(percentTextToBp('abc')).toBeNull();
    expect(bpToPercentText(1500)).toBe('15');
    expect(bpToPercentText(750)).toBe('7.50');
  });

  it('prices decimal quantities like the server', () => {
    // Same cases as backend tests/purchase-orders.test.ts
    expect(quantityTimesPrice(12.5, 1_234_00)).toBe(15_425_00);
    expect(quantityTimesPrice(0.3333, 99_99)).toBe(33_33);
  });
});
