import { z } from 'zod';

/**
 * Money is integer santim (1 ETB = 100 santim), stored as BIGINT and sent over the
 * API as JSON integers. |amount| <= MAX_SANTIM keeps every sum within JavaScript's
 * safe integer range; the database enforces the same bound with CHECK constraints.
 */
export const MAX_SANTIM = 900_000_000_000_000;

/** A positive amount of santim, e.g. 12_345_00 for 12,345.00 ETB. */
export const santimAmount = z
  .number({ invalid_type_error: 'Amount must be a whole number of santim' })
  .int('Amount must be a whole number of santim')
  .positive('Amount must be greater than zero')
  .max(MAX_SANTIM, 'Amount is too large');

/** A santim amount that may be zero or negative (opening balances, budgets). */
export const santimSigned = z
  .number({ invalid_type_error: 'Amount must be a whole number of santim' })
  .int('Amount must be a whole number of santim')
  .min(-MAX_SANTIM, 'Amount is too large')
  .max(MAX_SANTIM, 'Amount is too large');

/** BIGINT from the database → JSON integer, refusing anything that would lose precision. */
export function fromDb(value: bigint | number | null | undefined): number {
  const n = typeof value === 'bigint' ? Number(value) : Number(value ?? 0);
  if (!Number.isSafeInteger(n)) {
    throw new Error(`Money value ${String(value)} is outside the safe integer range`);
  }
  return n;
}

/** A business date: calendar day, YYYY-MM-DD, no time or timezone. */
export const businessDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a YYYY-MM-DD date').refine(
  (d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d),
  'Not a real calendar date'
);

export const toDbDate = (d: string): Date => new Date(`${d}T00:00:00Z`);
export const fromDbDate = (d: Date): string => d.toISOString().slice(0, 10);

/** Client-generated key that makes a submission safe to retry (double click, dropped connection). */
export const idempotencyKey = z.string().min(8, 'Missing idempotency key').max(64);

/** 1234567 → "ETB 12,345.67", for messages written by the server. */
export const formatETB = (santim: number): string =>
  `ETB ${(santim / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
