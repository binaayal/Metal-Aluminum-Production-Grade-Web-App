import { apiGet, apiPatch, apiPost, pageParams } from './client';
import { labelMap } from '../i18n';

export type PurchaseOrderStatus = 'draft' | 'sent' | 'partially_received' | 'received' | 'closed' | 'cancelled';

export interface Amounts {
  subtotal: number;
  vat: number;
  total: number;
}

export interface PurchaseOrderLine {
  id: string;
  itemId: string;
  itemName: string;
  unitOfMeasure: string;
  quantity: number;
  unitPrice: number; // santim, excluding VAT
  lineTotal: number;
  notes: string | null;
  received: number;
  outstanding: number;
}

export interface GoodsReceipt {
  id: string;
  number: number;
  ref: string;
  receivedOn: string;
  deliveredBy: string | null;
  deliveryNote: string | null;
  notes: string | null;
  receivedByName: string;
  createdAt: string;
  lines: Array<{ purchaseOrderLineId: string; itemName: string; unitOfMeasure: string; quantity: number; unitPrice: number; value: number }>;
}

export interface PurchaseOrder {
  id: string;
  number: number;
  ref: string;
  supplierId: string;
  supplierName: string;
  categoryId: string;
  categoryName: string;
  subcategoryId: string;
  subcategoryName: string;
  status: PurchaseOrderStatus;
  orderDate: string;
  expectedDate: string | null;
  vatRateBp: number;
  notes: string | null;
  version: number;
  lines: PurchaseOrderLine[];
  ordered: Amounts;
  receivedValue: Amounts;
  billed: number;
  paid: number;
  createdByName: string;
  createdAt: string;
  sentAt: string | null;
  sentByName: string | null;
  closedAt: string | null;
  closedByName: string | null;
  closeReason: string | null;
  receipts: GoodsReceipt[];
}

export interface PurchaseOrderInput {
  supplierId: string;
  categoryId: string;
  subcategoryId: string;
  orderDate?: string;
  expectedDate?: string | null;
  vatRateBp?: number;
  notes?: string | null;
  lines: Array<{ itemId: string; quantity: number; unitPrice: number; notes?: string }>;
}

export const getPurchaseOrders = (params: { status?: string; supplierId?: string; page?: number } = {}) =>
  apiGet<{ items: PurchaseOrder[]; total: number }>('/api/purchasing/orders', { status: params.status || undefined, supplierId: params.supplierId, ...pageParams(params.page) });
export const getPurchaseOrder = (id: string) => apiGet<PurchaseOrder>(`/api/purchasing/orders/${id}`);
export const createPurchaseOrder = (input: PurchaseOrderInput) => apiPost<PurchaseOrder>('/api/purchasing/orders', input);
export const updatePurchaseOrder = (id: string, input: Partial<PurchaseOrderInput> & { version: number }) => apiPatch<PurchaseOrder>(`/api/purchasing/orders/${id}`, input);
export const sendPurchaseOrder = (id: string) => apiPost<PurchaseOrder>(`/api/purchasing/orders/${id}/send`);
export const cancelPurchaseOrder = (id: string, reason: string) => apiPost<PurchaseOrder>(`/api/purchasing/orders/${id}/cancel`, { reason });
export const closePurchaseOrder = (id: string, reason: string) => apiPost<PurchaseOrder>(`/api/purchasing/orders/${id}/close`, { reason });

// In the current language (status.* keys)
export const PO_STATUS_LABEL: Record<PurchaseOrderStatus, string> = labelMap<PurchaseOrderStatus>({
  draft: 'status.draft',
  sent: 'status.sent',
  partially_received: 'status.partially_received',
  received: 'status.received',
  closed: 'status.closed',
  cancelled: 'status.cancelled'
});

export const PO_STATUS_BADGE: Record<PurchaseOrderStatus, string> = {
  draft: 'badge-on_hold',
  sent: 'badge-pending',
  partially_received: 'badge-in_progress',
  received: 'badge-completed',
  closed: 'badge-completed',
  cancelled: 'badge-cancelled'
};

/** 12.5 → "12.5", 0.3333 → "0.3333": stock quantities keep up to 4 decimals. */
export const formatQty = (q: number) => q.toLocaleString('en-US', { maximumFractionDigits: 4 });

/** "12.5" → 12.5; null if not a positive number with at most 4 decimals. */
export function parseQty(text: string): number | null {
  const t = text.trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,4})?$/.test(t)) return null;
  const q = Number(t);
  return q > 0 ? q : null;
}

export const receiveGoods = (
  orderId: string,
  input: { receivedOn?: string; deliveredBy?: string; deliveryNote?: string; notes?: string; lines: Array<{ purchaseOrderLineId: string; quantity: number }>; idempotencyKey: string }
) => apiPost<PurchaseOrder>(`/api/purchasing/orders/${orderId}/receipts`, input);

export const billFromOrder = (orderId: string, input: { amount?: number; billDate?: string; dueDate: string; reference?: string; idempotencyKey: string }) =>
  apiPost<import('./finance').SupplierBill>(`/api/purchasing/orders/${orderId}/bills`, input);
