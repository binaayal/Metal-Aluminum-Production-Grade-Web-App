// Order-to-cash arithmetic (Phase 2), shared by orders, quotes and customer balances so
// they can never disagree. All amounts are integer santim; products go through BigInt
// so quantity × price can't lose precision before the safe-range check.

import { MAX_SANTIM } from './money.js';

export const DEFAULT_VAT_RATE_BP = 1500; // 15% Ethiopian VAT, in basis points
export const DEFAULT_DEPOSIT_PERCENT = 50;
export const DEFAULT_QUOTE_VALID_DAYS = 14;

function safe(value: bigint, what: string): number {
  if (value > BigInt(MAX_SANTIM) || value < -BigInt(MAX_SANTIM)) throw new RangeError(`${what} is too large`);
  return Number(value);
}

/** quantity × unit price. */
export const lineTotal = (quantity: number, unitPrice: number): number => safe(BigInt(quantity) * BigInt(unitPrice), 'Line total');

/** VAT on a subtotal, rounded half up to the santim. */
export const vatOf = (subtotal: number, rateBp: number): number => safe((BigInt(subtotal) * BigInt(rateBp) + 5000n) / 10000n, 'VAT');

/** The deposit due before production, rounded half up to the santim. */
export const depositOf = (total: number, percent: number): number => safe((BigInt(total) * BigInt(percent) + 50n) / 100n, 'Deposit');

export interface Totals {
  /** lines: every line has a price; legacy: a Phase 1 single price; none: not priced yet */
  source: 'lines' | 'legacy' | 'none';
  subtotal: number | null; // excluding VAT
  vatRateBp: number;
  vat: number | null;
  total: number | null; // what the customer pays, including VAT
  depositPercent: number;
  depositRequired: number | null;
}

/**
 * Totals for a quote or order. Line prices win once every line has one; otherwise an
 * order's Phase 1 single price (VAT not broken out) is used; otherwise it isn't priced.
 */
export function documentTotals(params: {
  lines: Array<{ quantity: number; unitPrice: number | null }>;
  vatRateBp: number;
  depositPercent: number;
  legacyPrice?: number | null;
}): Totals {
  const { lines, vatRateBp, depositPercent } = params;
  if (lines.length > 0 && lines.every((l) => l.unitPrice !== null)) {
    const subtotal = safe(lines.reduce((sum, l) => sum + BigInt(l.quantity) * BigInt(l.unitPrice!), 0n), 'Subtotal');
    const vat = vatOf(subtotal, vatRateBp);
    const total = safe(BigInt(subtotal) + BigInt(vat), 'Total');
    return { source: 'lines', subtotal, vatRateBp, vat, total, depositPercent, depositRequired: depositOf(total, depositPercent) };
  }
  if (params.legacyPrice !== null && params.legacyPrice !== undefined) {
    const total = params.legacyPrice;
    return { source: 'legacy', subtotal: null, vatRateBp, vat: null, total, depositPercent, depositRequired: depositOf(total, depositPercent) };
  }
  return { source: 'none', subtotal: null, vatRateBp, vat: null, total: null, depositPercent, depositRequired: null };
}

/** A stock quantity (up to 4 decimals, as stored) scaled to an exact integer: 2.5 → 25000n. */
export function scaledQuantity(quantity: number | string): bigint {
  const [whole, frac = ''] = (typeof quantity === 'number' ? quantity.toFixed(4) : quantity).split('.');
  const negative = whole.startsWith('-');
  const digits = BigInt(`${whole.replace('-', '')}${frac.padEnd(4, '0').slice(0, 4)}`);
  return negative ? -digits : digits;
}

/** quantity (4 decimals) × unit price in santim, rounded half up to the santim. */
export const quantityTimesPrice = (quantity: number | string, unitPrice: number): number =>
  safe((scaledQuantity(quantity) * BigInt(unitPrice) + 5000n) / 10000n, 'Line total');
