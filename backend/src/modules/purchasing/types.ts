export type PurchaseOrderStatus = 'draft' | 'sent' | 'partially_received' | 'received' | 'closed' | 'cancelled';

export interface Amounts {
  subtotal: number; // santim, excluding VAT
  vat: number;
  total: number;
}

export interface PurchaseOrderLineResponse {
  id: string;
  itemId: string;
  itemName: string;
  unitOfMeasure: string;
  quantity: number;
  unitPrice: number; // santim, excluding VAT
  lineTotal: number;
  notes: string | null;
  received: number;
  outstanding: number; // 0 once the order is received, closed or cancelled
}

export interface GoodsReceiptResponse {
  id: string;
  number: number;
  ref: string; // GRN-0001
  receivedOn: string;
  deliveredBy: string | null;
  deliveryNote: string | null;
  notes: string | null;
  receivedByName: string;
  createdAt: string;
  lines: Array<{ purchaseOrderLineId: string; itemName: string; unitOfMeasure: string; quantity: number; unitPrice: number; value: number }>;
}

export interface PurchaseOrderResponse {
  id: string;
  number: number;
  ref: string; // PO-0001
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
  lines: PurchaseOrderLineResponse[];
  ordered: Amounts; // as ordered
  receivedValue: Amounts; // what has arrived, at order prices
  billed: number; // non-voided bills, incl. VAT
  paid: number;
  createdByName: string;
  createdAt: string;
  sentAt: string | null;
  sentByName: string | null;
  closedAt: string | null;
  closedByName: string | null;
  closeReason: string | null;
  receipts: GoodsReceiptResponse[];
}
