import { apiGet, apiPost, apiPatch, pageParams } from './client';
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
  page?: number;
}): Promise<{ items: Order[]; total: number }> {
  // Don't send 'all' to backend — it only understands valid OrderStatus enum values
  const statusParam = params?.status && params.status !== 'all' ? params.status : undefined;
  return apiGet<{ items: Order[]; total: number }>('/api/orders', {
    status: statusParam,
    customerId: params?.customerId,
    search: params?.search,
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
