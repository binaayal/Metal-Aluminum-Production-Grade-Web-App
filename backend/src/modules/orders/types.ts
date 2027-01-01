import type { Totals } from '../../lib/pricing.js';

export interface CustomerResponse {
  id: string;
  name: string;
  contactInfo: string;
  createdAt: string;
}

export interface OrderLineItemResponse {
  id: string;
  orderId: string;
  finishedGoodId: string;
  finishedGoodName: string;
  quantity: number;
  unitPrice: number | null; // santim, excluding VAT
  lineTotal: number | null;
  specNotes: string | null;
}

export interface OrderResponse {
  id: string;
  customerId: string;
  customerName: string;
  createdBy: string;
  createdByName: string;
  status: string;
  requestedDeliveryDate: string;
  version: number;
  fulfilledAt: string | null; // null = not fulfilled, or fulfilled before this was recorded
  delivery: {
    deliveredOn: string;
    deliveredBy: string;
    receivedBy: string | null;
    note: string | null;
    recordedByName: string | null;
    recordedAt: string;
  } | null; // null on orders fulfilled before deliveries were recorded
  price: number | null; // Phase 1 single total in santim (legacy); see pricing
  quoteId: string | null;
  source: string | null; // where the order came from
  pricing: Totals;
  createdAt: string;
  updatedAt: string;
  lineItems: OrderLineItemResponse[];
  linkedJobsCount: number;
  statusHistory?: OrderStatusEventResponse[];
}

/**
 * One lifecycle transition; fromStatus is null for the creation event. changedBy,
 * changedByName and changedAt are null only for events reconstructed for records
 * older than the log (actor and time unknown).
 */
export interface OrderStatusEventResponse {
  fromStatus: string | null;
  toStatus: string;
  changedBy: string | null;
  changedByName: string | null;
  changedAt: string | null;
}
