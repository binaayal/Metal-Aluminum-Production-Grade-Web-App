import { NotFoundError, ConflictError, ValidationError } from '../../lib/errors.js';
import * as repo from './repository.js';
import { DEFAULT_DEPOSIT_PERCENT, DEFAULT_VAT_RATE_BP } from '../../lib/pricing.js';
import type { CustomerResponse, OrderResponse } from './types.js';

// ── Public Interface (module-interfaces.md) ─────────────

export async function listCustomers(search?: string): Promise<CustomerResponse[]> {
  return repo.findCustomers(search);
}

export async function getCustomer(id: string): Promise<CustomerResponse> {
  const customer = await repo.findCustomerById(id);
  if (!customer) {
    throw new NotFoundError('Customer', id);
  }
  return customer;
}

export async function createCustomer(data: { name: string; contactInfo?: string }): Promise<CustomerResponse> {
  return repo.createCustomer(data);
}

export async function listOrders(params: {
  status?: string;
  customerId?: string;
  search?: string;
  from?: string;
  to?: string;
  limit: number;
  offset: number;
}): Promise<{ items: OrderResponse[]; total: number }> {
  return repo.findAllOrders(params);
}

export async function getOrder(id: string): Promise<OrderResponse> {
  const order = await repo.findOrderById(id);
  if (!order) {
    throw new NotFoundError('Order', id);
  }
  return order;
}

/**
 * OrdersService.createOrder — Does NOT call InventoryService
 * per §2.4 decision 1. lineItems reference finished goods by FK
 * for display/reporting only, not a stock hold.
 */
export async function createOrder(data: {
  customerId: string;
  createdBy: string;
  requestedDeliveryDate: string;
  lineItems: Array<{ finishedGoodId: string; quantity: number; unitPrice?: number; specNotes?: string }>;
  price?: number;
  vatRateBp?: number;
  depositPercent?: number;
}): Promise<OrderResponse> {
  return repo.createOrder({
    ...data,
    vatRateBp: data.vatRateBp ?? DEFAULT_VAT_RATE_BP,
    depositPercent: data.depositPercent ?? DEFAULT_DEPOSIT_PERCENT,
  });
}

/**
 * OrdersService.updateOrderStatus — with optimistic locking.
 * Called only by Owner UI action — never automatically by Production module.
 */
export async function updateOrderStatus(
  orderId: string,
  data: { status?: string; price?: number | null; version: number },
  actorId: string
): Promise<OrderResponse> {
  const existing = await repo.findOrderById(orderId);
  if (!existing) {
    throw new NotFoundError('Order', orderId);
  }

  const { version, ...updateData } = data;
  const result = await repo.updateOrder(orderId, updateData, version, actorId);

  if (!result) {
    throw new ConflictError(
      'This order was modified by another user. Please refresh and try again.'
    );
  }

  return result;
}

/**
 * OrdersService.getOrdersForJob — read-only cross-module call.
 */
export async function getOrderForJob(jobId: string): Promise<OrderResponse | null> {
  return repo.findOrderByJobId(jobId);
}

/** Owner changes line prices, the VAT rate or the deposit percentage (versioned). */
export async function updateOrderPricing(
  orderId: string,
  data: { vatRateBp?: number; depositPercent?: number; lines?: Array<{ id: string; unitPrice: number | null }>; version: number }
): Promise<OrderResponse> {
  if (!(await repo.findOrderById(orderId))) throw new NotFoundError('Order', orderId);
  const { version, ...changes } = data;
  try {
    const result = await repo.updateOrderPricing(orderId, changes, version);
    if (!result) throw new ConflictError('This order was modified by another user. Please refresh and try again.');
    return result;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('LINE_NOT_ON_ORDER:')) {
      throw new ValidationError('A line item does not belong to this order.', { lines: 'Unknown line' });
    }
    throw err;
  }
}
