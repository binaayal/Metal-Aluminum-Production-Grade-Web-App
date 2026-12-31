import { apiGet, apiPost, apiPatch, pageParams } from './client';
import { endOfDay, startOfDay } from './dates';
import type { Customer, Order } from '../types/domain';
import type { CreateCustomerInput, CreateOrderInput, UpdateOrderInput } from '../schemas/validation';

export async function getCustomers(search?: string): Promise<Customer[]> {
  return apiGet<Customer[]>('/api/orders/customers', { search });
}

export async function createCustomer(input: CreateCustomerInput): Promise<Customer> {
  return apiPost<Customer>('/api/orders/customers', input);
}

export async function getOrders(params?: {
  status?: string;
  customerId?: string;
  search?: string;
  from?: string; // YYYY-MM-DD, created on or after (local)
  to?: string; // YYYY-MM-DD, created on or before (local)
  page?: number;
}): Promise<{ items: Order[]; total: number }> {
  // Don't send 'all' to backend — it only understands valid OrderStatus enum values
  const statusParam = params?.status && params.status !== 'all' ? params.status : undefined;
  return apiGet<{ items: Order[]; total: number }>('/api/orders', {
    status: statusParam,
    customerId: params?.customerId,
    search: params?.search,
    from: startOfDay(params?.from),
    to: endOfDay(params?.to),
    ...pageParams(params?.page)
  });
}

export async function getOrder(id: string): Promise<Order> {
  return apiGet<Order>(`/api/orders/${id}`);
}

export async function createOrder(input: CreateOrderInput): Promise<Order> {
  return apiPost<Order>('/api/orders', input);
}

export async function updateOrder(id: string, input: UpdateOrderInput): Promise<Order> {
  return apiPatch<Order>(`/api/orders/${id}`, input);
}

export async function updateOrderPricing(
  id: string,
  input: { version: number; vatRateBp?: number; depositPercent?: number; lines?: Array<{ id: string; unitPrice: number | null }> }
): Promise<Order> {
  return apiPatch<Order>(`/api/orders/${id}/pricing`, input);
}

/** Record the hand-over; the order becomes Fulfilled in the same step. */
export async function recordDelivery(
  id: string,
  input: { deliveredOn?: string; deliveredBy: string; receivedBy?: string; note?: string; version: number }
): Promise<Order> {
  return apiPost<Order>(`/api/orders/${id}/delivery`, input);
}
