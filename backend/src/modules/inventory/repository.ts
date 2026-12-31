import prisma, { Prisma } from '../../lib/prisma.js';
import type { ItemType, MovementType } from '@prisma/client';
import type { InventoryItemResponse, StockMovementResponse } from './types.js';

// Transaction client type — allows repository methods to participate in cross-module transactions
type TxClient = Prisma.TransactionClient;

function toItemResponse(
  item: { id: string; name: string; itemType: ItemType; unitOfMeasure: string; lowStockThreshold: Prisma.Decimal; createdAt: Date; updatedAt: Date },
  currentStock: number,
  reservedStock = 0
): InventoryItemResponse {
  return {
    id: item.id,
    name: item.name,
    itemType: item.itemType,
    unitOfMeasure: item.unitOfMeasure,
    lowStockThreshold: Number(item.lowStockThreshold),
    currentStock,
    reservedStock,
    availableStock: Math.round((currentStock - reservedStock) * 10000) / 10000,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };
}

/**
 * Compute current stock for an item by summing all movements.
 * FR-3.2: current stock is always derived, never directly edited.
 */
export async function computeCurrentStock(itemId: string, tx?: TxClient): Promise<number> {
  const client = tx || prisma;
  const result = await client.stockMovement.aggregate({
    where: { itemId },
    _sum: { quantity: true },
  });
  return Number(result._sum.quantity || 0);
}

/**
 * Low stock = at or below the reorder threshold. A threshold of 0 turns alerts off,
 * otherwise every new (empty) item with the default threshold would raise one.
 */
export function isLowStock(item: { currentStock: number; lowStockThreshold: number }): boolean {
  return item.lowStockThreshold > 0 && item.currentStock <= item.lowStockThreshold;
}

/**
 * Current stock for many items in one grouped query (avoids N+1 aggregates).
 */
async function computeStockByItem(itemIds: string[]): Promise<Map<string, number>> {
  if (itemIds.length === 0) return new Map();
  const rows = await prisma.stockMovement.groupBy({
    by: ['itemId'],
    where: { itemId: { in: itemIds } },
    _sum: { quantity: true },
  });
  return new Map(rows.map((row) => [row.itemId, Number(row._sum.quantity || 0)]));
}

/** Active reservations per item (for display; the exact check lives in reservations.ts). */
async function reservedTotals(itemIds: string[]): Promise<Map<string, number>> {
  if (itemIds.length === 0) return new Map();
  const rows = await prisma.stockReservation.groupBy({ by: ['itemId'], where: { itemId: { in: itemIds }, status: 'active' }, _sum: { quantity: true } });
  return new Map(rows.map((r) => [r.itemId, Number(r._sum.quantity ?? 0)]));
}

/**
 * Lock an item row for the rest of the transaction. FOR NO KEY UPDATE serializes
 * concurrent movements on the item without blocking FK inserts that reference it.
 */
export async function lockItem(
  tx: TxClient,
  id: string
): Promise<{ id: string; name: string; unitOfMeasure: string } | null> {
  const rows = await tx.$queryRaw<Array<{ id: string; name: string; unit_of_measure: string }>>`
    SELECT id, name, unit_of_measure
    FROM inventory.inventory_items
    WHERE id = ${id}::uuid
    FOR NO KEY UPDATE
  `;
  if (rows.length === 0) return null;
  return { id: rows[0].id, name: rows[0].name, unitOfMeasure: rows[0].unit_of_measure };
}

export async function findAllItems(params: {
  type?: string;
  belowThreshold?: boolean;
  search?: string;
  limit: number;
  offset: number;
}): Promise<{ items: InventoryItemResponse[]; total: number }> {
  const where: Prisma.InventoryItemWhereInput = {};
  if (params.type) {
    where.itemType = params.type as ItemType;
  }
  if (params.search) {
    where.name = { contains: params.search, mode: 'insensitive' };
  }

  // Stock is derived, so the threshold filter must run before pagination
  if (params.belowThreshold) {
    const lowStock = await findItemsBelowThreshold(where);
    return {
      items: lowStock.slice(params.offset, params.offset + params.limit),
      total: lowStock.length,
    };
  }

  const [items, total] = await Promise.all([
    prisma.inventoryItem.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: params.limit,
      skip: params.offset,
    }),
    prisma.inventoryItem.count({ where }),
  ]);

  const ids = items.map((item) => item.id);
  const [stock, reserved] = await Promise.all([computeStockByItem(ids), reservedTotals(ids)]);
  return {
    items: items.map((item) => toItemResponse(item, stock.get(item.id) || 0, reserved.get(item.id) || 0)),
    total,
  };
}

export async function findItemById(id: string): Promise<InventoryItemResponse | null> {
  const item = await prisma.inventoryItem.findUnique({ where: { id } });
  if (!item) return null;

  const [stock, reserved] = await Promise.all([computeCurrentStock(id), reservedTotals([id])]);
  return toItemResponse(item, stock, reserved.get(id) || 0);
}

export async function createItem(data: {
  name: string;
  itemType: string;
  unitOfMeasure: string;
  lowStockThreshold: number;
}): Promise<InventoryItemResponse> {
  const item = await prisma.inventoryItem.create({
    data: {
      name: data.name,
      itemType: data.itemType as ItemType,
      unitOfMeasure: data.unitOfMeasure,
      lowStockThreshold: data.lowStockThreshold,
    },
  });
  return toItemResponse(item, 0); // New item starts with 0 stock
}

export async function findMovementsByItemId(
  itemId: string,
  params: { from?: string; to?: string; limit: number; offset: number }
): Promise<{ items: StockMovementResponse[]; total: number }> {
  const where: Prisma.StockMovementWhereInput = { itemId };

  if (params.from || params.to) {
    where.recordedAt = {};
    if (params.from) where.recordedAt.gte = new Date(params.from);
    if (params.to) where.recordedAt.lte = new Date(params.to);
  }

  const [movements, total] = await Promise.all([
    prisma.stockMovement.findMany({
      where,
      include: {
        item: { select: { name: true } },
        recorder: { select: { name: true } },
      },
      orderBy: { recordedAt: 'desc' },
      take: params.limit,
      skip: params.offset,
    }),
    prisma.stockMovement.count({ where }),
  ]);

  return {
    items: movements.map((m) => ({
      id: m.id,
      itemId: m.itemId,
      itemName: m.item.name,
      recordedBy: m.recordedBy,
      recordedByName: m.recorder.name,
      movementType: m.movementType,
      quantity: Number(m.quantity),
      referenceType: m.referenceType,
      referenceId: m.referenceId,
      notes: m.notes,
      recordedAt: m.recordedAt.toISOString(),
    })),
    total,
  };
}

/**
 * Create a stock movement. Accepts optional transaction client for
 * cross-module transaction support (Production module calls this
 * inside its own $transaction).
 */
export async function createMovement(
  data: {
    itemId: string;
    movementType: string;
    quantity: number;
    recordedBy: string;
    referenceType?: string;
    referenceId?: string;
    notes?: string;
  },
  tx?: TxClient
): Promise<StockMovementResponse> {
  const client = tx || prisma;

  const movement = await client.stockMovement.create({
    data: {
      itemId: data.itemId,
      movementType: data.movementType as MovementType,
      quantity: data.quantity,
      recordedBy: data.recordedBy,
      referenceType: data.referenceType || 'manual',
      referenceId: data.referenceId || null,
      notes: data.notes || null,
    },
    include: {
      item: { select: { name: true } },
      recorder: { select: { name: true } },
    },
  });

  return {
    id: movement.id,
    itemId: movement.itemId,
    itemName: movement.item.name,
    recordedBy: movement.recordedBy,
    recordedByName: movement.recorder.name,
    movementType: movement.movementType,
    quantity: Number(movement.quantity),
    referenceType: movement.referenceType,
    referenceId: movement.referenceId,
    notes: movement.notes,
    recordedAt: movement.recordedAt.toISOString(),
  };
}

/**
 * Get items at or below their low stock threshold — used by dashboard (FR-3.3).
 * Most critical first: lowest stock relative to its threshold.
 */
export async function findItemsBelowThreshold(
  where: Prisma.InventoryItemWhereInput = {}
): Promise<InventoryItemResponse[]> {
  const items = await prisma.inventoryItem.findMany({ where, orderBy: { createdAt: 'desc' } });
  const stock = await computeStockByItem(items.map((item) => item.id));
  return items
    .map((item) => toItemResponse(item, stock.get(item.id) || 0))
    .filter(isLowStock)
    .sort((a, b) => a.currentStock / a.lowStockThreshold - b.currentStock / b.lowStockThreshold);
}
