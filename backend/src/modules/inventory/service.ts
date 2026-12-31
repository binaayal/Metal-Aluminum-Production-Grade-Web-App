import { NotFoundError, ValidationError } from '../../lib/errors.js';
import * as repo from './repository.js';
import * as reservations from './reservations.js';
import prisma from '../../lib/prisma.js';
import type { Prisma } from '../../lib/prisma.js';
import type { InventoryItemResponse, StockMovementResponse } from './types.js';

type TxClient = Prisma.TransactionClient;

// ── Public Interface (module-interfaces.md) ─────────────

/**
 * InventoryService.recordMovement
 * Called by: Production module (for material consumption and finished goods receipt)
 *            and directly by routes for manual movements.
 * Accepts optional tx for cross-module transaction participation.
 */
export async function recordMovement(
  itemId: string,
  movementType: string,
  quantity: number,
  referenceType: string,
  referenceId: string | undefined,
  recordedBy: string,
  notes?: string,
  tx?: TxClient,
  ownReservation?: reservations.ReservationTarget // a stock-out may use what is reserved for this order line or job
): Promise<StockMovementResponse> {
  // The stock check and insert must share a transaction to be race-free
  if (!tx) {
    return prisma.$transaction((t) =>
      recordMovement(itemId, movementType, quantity, referenceType, referenceId, recordedBy, notes, t, ownReservation)
    );
  }

  // Lock the item row so concurrent movements against it are serialized
  const item = await repo.lockItem(tx, itemId);
  if (!item) {
    throw new NotFoundError('InventoryItem', itemId);
  }

  // Stock is SUM(movements) and must never drop below zero, and a stock-out can't take
  // what is reserved for another order or job (only its own reservation and free stock)
  const out = quantity < 0 ? await reservations.checkStockOut(tx, item, quantity, ownReservation) : null;

  const movement = await repo.createMovement(
    {
      itemId,
      movementType,
      quantity,
      recordedBy,
      referenceType,
      referenceId,
      notes,
    },
    tx
  );
  if (out?.reservation) await reservations.consume(tx, out.reservation, out.use);
  return movement;
}

/**
 * InventoryService.getCurrentStock
 * Called by: Orders module (read-only), Reporting module, Dashboard.
 */
export async function getCurrentStock(itemId: string): Promise<{ itemId: string; quantity: number; unit: string }> {
  const item = await repo.findItemById(itemId);
  if (!item) {
    throw new NotFoundError('InventoryItem', itemId);
  }
  return {
    itemId: item.id,
    quantity: item.currentStock,
    unit: item.unitOfMeasure,
  };
}

/**
 * InventoryService.getItemsBelowThreshold
 * Called by: Dashboard summary view (FR-5.1).
 */
export async function getItemsBelowThreshold(): Promise<InventoryItemResponse[]> {
  return repo.findItemsBelowThreshold();
}

// ── Route-facing service methods ────────────────────────

export async function listItems(params: {
  type?: string;
  belowThreshold?: boolean;
  search?: string;
  limit: number;
  offset: number;
}): Promise<{ items: InventoryItemResponse[]; total: number }> {
  return repo.findAllItems(params);
}

export async function getItem(id: string): Promise<InventoryItemResponse> {
  const item = await repo.findItemById(id);
  if (!item) {
    throw new NotFoundError('InventoryItem', id);
  }
  return item;
}

export async function createItem(data: {
  name: string;
  itemType: string;
  unitOfMeasure: string;
  lowStockThreshold: number;
}): Promise<InventoryItemResponse> {
  return repo.createItem(data);
}

export async function getMovements(
  itemId: string,
  params: { from?: string; to?: string; limit: number; offset: number }
): Promise<{ items: StockMovementResponse[]; total: number }> {
  // Verify item exists
  const item = await repo.findItemById(itemId);
  if (!item) {
    throw new NotFoundError('InventoryItem', itemId);
  }
  return repo.findMovementsByItemId(itemId, params);
}

export async function recordManualMovement(data: {
  itemId: string;
  movementType: string;
  quantity: number;
  notes?: string;
  recordedBy: string;
}): Promise<StockMovementResponse> {
  return recordMovement(
    data.itemId,
    data.movementType,
    data.quantity,
    'manual',
    undefined,
    data.recordedBy,
    data.notes
  );
}

// ── Standard cost (used for costing when an item has no purchase history) ──

/** Standard costs in santim per unit; items without one are left out. */
export async function getStandardCosts(itemIds: string[]): Promise<Map<string, number>> {
  if (itemIds.length === 0) return new Map();
  const rows = await prisma.inventoryItem.findMany({ where: { id: { in: itemIds }, standardCost: { not: null } }, select: { id: true, standardCost: true } });
  return new Map(rows.map((r) => [r.id, Number(r.standardCost)]));
}

export async function setStandardCost(itemId: string, standardCost: number | null) {
  const item = await prisma.inventoryItem.findUnique({ where: { id: itemId }, select: { id: true } });
  if (!item) throw new NotFoundError('InventoryItem', itemId);
  await prisma.inventoryItem.update({ where: { id: itemId }, data: { standardCost: standardCost === null ? null : BigInt(standardCost) } });
}

// ── Reservations (used by Orders and Production through the barrel) ──

export const stockAvailability = (itemIds: string[]) => reservations.availability(itemIds);
export const reserveStock = reservations.reserve;
export const releaseReservations = reservations.release;
export const stockHeldFor = reservations.heldFor;
export const listItemReservations = async (itemId: string) => {
  await getItem(itemId);
  return reservations.listForItem(itemId);
};

/** Owner lets go of one reservation by hand, with a reason. */
export async function releaseReservation(id: string, reason: string, actorId: string) {
  const released = await prisma.$transaction((tx) => reservations.release(tx, { id }, actorId, reason));
  if (released === 0) throw new NotFoundError('Active reservation', id);
}

/** Movements recorded for one business record (e.g. what a delivery shipped). */
export async function movementsFor(referenceType: string, referenceId: string, tx: TxClient) {
  const rows = await tx.stockMovement.findMany({ where: { referenceType, referenceId }, select: { itemId: true, quantity: true } });
  return rows.map((r) => ({ itemId: r.itemId, quantity: Number(r.quantity.toString()) }));
}
