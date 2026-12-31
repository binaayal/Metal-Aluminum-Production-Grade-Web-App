import { apiGet, apiPost, pageParams } from './client';
import type { InventoryItem, StockMovement } from '../types/domain';
import type { CreateInventoryItemInput, RecordMovementInput } from '../schemas/validation';

// Mirrors the backend rule: at or below threshold is low; a threshold of 0 turns alerts off
export function isLowStock(item: Pick<InventoryItem, 'currentStock' | 'lowStockThreshold'>): boolean {
  return item.lowStockThreshold > 0 && item.currentStock <= item.lowStockThreshold;
}

export async function getInventoryItems(params?: {
  type?: string;
  belowThreshold?: boolean;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<{ items: InventoryItem[]; total: number }> {
  // Don't send 'all' to backend — it only understands valid ItemType enum values
  const typeParam = params?.type && params.type !== 'all' ? params.type : undefined;
  return apiGet<{ items: InventoryItem[]; total: number }>('/api/inventory/items', {
    type: typeParam,
    belowThreshold: params?.belowThreshold ? 'true' : undefined,
    search: params?.search,
    ...pageParams(params?.page),
    ...(params?.limit ? { limit: String(params.limit) } : {})
  });
}

export async function getInventoryItem(id: string): Promise<InventoryItem> {
  return apiGet<InventoryItem>(`/api/inventory/items/${id}`);
}

export async function createInventoryItem(input: CreateInventoryItemInput): Promise<InventoryItem> {
  return apiPost<InventoryItem>('/api/inventory/items', input);
}

export async function getItemMovements(
  itemId: string,
  params?: { from?: string; to?: string }
): Promise<{ items: StockMovement[]; total: number }> {
  return apiGet<{ items: StockMovement[]; total: number }>(`/api/inventory/items/${itemId}/movements`, {
    from: params?.from,
    to: params?.to,
  });
}

export async function recordMovement(input: RecordMovementInput): Promise<StockMovement> {
  return apiPost<StockMovement>('/api/inventory/movements', input);
}

export interface StockReservation {
  id: string;
  itemId: string;
  quantity: number; // still held
  reservedQuantity: number;
  status: 'active' | 'consumed' | 'released';
  orderId: string | null;
  orderLineItemId: string | null;
  customerName: string | null;
  jobId: string | null;
  jobDescription: string | null;
  createdByName: string;
  createdAt: string;
  closedAt: string | null;
  closedByName: string | null;
  closeReason: string | null;
}

export async function getItemReservations(itemId: string): Promise<StockReservation[]> {
  return apiGet<StockReservation[]>(`/api/inventory/items/${itemId}/reservations`);
}

export async function releaseReservation(id: string, reason: string): Promise<void> {
  await apiPost<void>(`/api/inventory/reservations/${id}/release`, { reason });
}
