import { apiGet, apiPatch, apiPost, pageParams } from './client';
import type { Totals } from './pricing';
import type { Order } from '../types/domain';

export type QuoteStatus = 'draft' | 'sent' | 'accepted' | 'rejected';

export interface QuoteLine {
  id: string;
  finishedGoodId: string;
  finishedGoodName: string;
  quantity: number;
  unitPrice: number; // santim, excluding VAT
  lineTotal: number;
  specNotes: string | null;
}

export interface Quote {
  id: string;
  number: number;
  ref: string; // Q-0001
  customerId: string;
  customerName: string;
  status: QuoteStatus;
  effectiveStatus: QuoteStatus | 'expired'; // open quotes past their date show as expired
  validUntil: string;
  vatRateBp: number;
  depositPercent: number;
  notes: string | null;
  version: number;
  lines: QuoteLine[];
  totals: Totals;
  createdByName: string;
  createdAt: string;
  sentAt: string | null;
  decidedAt: string | null;
  decidedByName: string | null;
  orderId: string | null;
}

export interface QuoteInput {
  customerId: string;
  validUntil?: string;
  vatRateBp?: number;
  depositPercent?: number;
  notes?: string | null;
  lines: Array<{ finishedGoodId: string; quantity: number; unitPrice: number; specNotes?: string }>;
}

export const getQuotes = (params: { status?: string; customerId?: string; page?: number } = {}) =>
  apiGet<{ items: Quote[]; total: number }>('/api/orders/quotes', { status: params.status || undefined, customerId: params.customerId, ...pageParams(params.page) });
export const getQuote = (id: string) => apiGet<Quote>(`/api/orders/quotes/${id}`);
export const createQuote = (input: QuoteInput) => apiPost<Quote>('/api/orders/quotes', input);
export const updateQuote = (id: string, input: Partial<QuoteInput> & { version: number }) => apiPatch<Quote>(`/api/orders/quotes/${id}`, input);
export const sendQuote = (id: string) => apiPost<Quote>(`/api/orders/quotes/${id}/send`);
export const rejectQuote = (id: string) => apiPost<Quote>(`/api/orders/quotes/${id}/reject`);
export const acceptQuote = (id: string, requestedDeliveryDate: string) =>
  apiPost<{ quote: Quote; order: Order }>(`/api/orders/quotes/${id}/accept`, { requestedDeliveryDate });

export const QUOTE_BADGE: Record<Quote['effectiveStatus'], string> = {
  draft: 'badge-on_hold',
  sent: 'badge-pending',
  accepted: 'badge-completed',
  rejected: 'badge-cancelled',
  expired: 'badge-cancelled'
};
