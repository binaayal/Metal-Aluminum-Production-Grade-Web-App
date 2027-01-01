import { apiGet, apiPatch, apiPost } from './client';

// Payroll and advances (S.3)

export type PayPeriod = 'weekly' | 'monthly';

export interface Worker {
  id: string;
  name: string;
  phone: string | null;
  payPeriod: PayPeriod;
  rate: number; // santim per pay period
  active: boolean;
  outstandingAdvances: number;
  lastPay: { periodStart: string; periodEnd: string; paidOn: string } | null;
}

export interface PayrollRecord {
  id: string;
  kind: 'advance' | 'pay' | 'void';
  amount: number;
  deducted: number;
  net: number;
  periodStart: string | null;
  periodEnd: string | null;
  paidOn: string;
  note: string | null;
  entryId: string | null;
  entryStatus: 'pending' | 'approved' | 'posted' | 'rejected' | null;
  accountName: string | null;
  voidsId: string | null;
  voided: boolean;
  voidReason: 'voided' | 'reversed' | 'rejected' | null;
  createdByName: string;
  createdAt: string;
}

export const getWorkers = () => apiGet<Worker[]>('/api/finance/workers');
export const createWorker = (input: { name: string; phone?: string | null; payPeriod: PayPeriod; rate: number }) => apiPost<Worker>('/api/finance/workers', input);
export const updateWorker = (id: string, input: Partial<{ name: string; phone: string | null; payPeriod: PayPeriod; rate: number; active: boolean }>) =>
  apiPatch<Worker>(`/api/finance/workers/${id}`, input);
export const getRecords = (workerId: string) => apiGet<PayrollRecord[]>(`/api/finance/workers/${workerId}/records`);
export const giveAdvance = (workerId: string, input: { amount: number; givenOn: string; accountId: string; note?: string; overBudgetReason?: string; idempotencyKey: string }) =>
  apiPost<{ recordId: string }>(`/api/finance/workers/${workerId}/advances`, input);
export const payWorker = (
  workerId: string,
  input: { gross: number; deduct: number; periodStart: string; periodEnd: string; paidOn: string; accountId?: string; note?: string; overBudgetReason?: string; idempotencyKey: string }
) => apiPost<{ recordId: string }>(`/api/finance/workers/${workerId}/payments`, input);
export const voidPay = (recordId: string, reason: string) => apiPost<{ workerId: string }>(`/api/finance/payroll/${recordId}/void`, { reason });

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The pay period holding `day` (YYYY-MM-DD): its Sunday–Saturday week, or its calendar month. */
export function currentPeriod(day: string, period: PayPeriod): { start: string; end: string } {
  const [y, m, d] = day.split('-').map(Number);
  if (period === 'monthly') return { start: iso(new Date(y, m - 1, 1)), end: iso(new Date(y, m, 0)) };
  const date = new Date(y, m - 1, d);
  const sunday = new Date(y, m - 1, d - date.getDay());
  return { start: iso(sunday), end: iso(new Date(sunday.getFullYear(), sunday.getMonth(), sunday.getDate() + 6)) };
}
