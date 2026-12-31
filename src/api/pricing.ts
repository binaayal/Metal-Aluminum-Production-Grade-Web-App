// Mirrors backend/src/lib/pricing.ts so forms preview exactly what the server stores.
// Integer santim throughout; BigInt for products so nothing rounds early.

export const DEFAULT_VAT_RATE_BP = 1500;
export const DEFAULT_DEPOSIT_PERCENT = 50;

export interface Totals {
  source: 'lines' | 'legacy' | 'none';
  subtotal: number | null;
  vatRateBp: number;
  vat: number | null;
  total: number | null;
  depositPercent: number;
  depositRequired: number | null;
}

export const vatOf = (subtotal: number, rateBp: number) => Number((BigInt(subtotal) * BigInt(rateBp) + 5000n) / 10000n);
export const depositOf = (total: number, percent: number) => Number((BigInt(total) * BigInt(percent) + 50n) / 100n);

export function documentTotals(lines: Array<{ quantity: number; unitPrice: number | null }>, vatRateBp: number, depositPercent: number): Totals {
  if (lines.length === 0 || lines.some((l) => l.unitPrice === null)) {
    return { source: 'none', subtotal: null, vatRateBp, vat: null, total: null, depositPercent, depositRequired: null };
  }
  const subtotal = Number(lines.reduce((s, l) => s + BigInt(l.quantity) * BigInt(l.unitPrice!), 0n));
  const vat = vatOf(subtotal, vatRateBp);
  const total = subtotal + vat;
  return { source: 'lines', subtotal, vatRateBp, vat, total, depositPercent, depositRequired: depositOf(total, depositPercent) };
}

/** 1500 basis points → "15"; "15" → 1500. Percentages with up to two decimals. */
export const bpToPercentText = (bp: number) => (bp % 100 === 0 ? String(bp / 100) : (bp / 100).toFixed(2));
export function percentTextToBp(text: string): number | null {
  const m = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!m) return null;
  const bp = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return bp <= 10000 ? bp : null;
}

/** quantity (up to 4 decimals) × unit price in santim, rounded half up: same as the server. */
export function quantityTimesPrice(quantity: number, unitPrice: number): number {
  const scaled = BigInt(quantity.toFixed(4).replace('.', ''));
  return Number((scaled * BigInt(unitPrice) + 5000n) / 10000n);
}
