import prisma, { Prisma } from '../../lib/prisma.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { businessDay } from '../../lib/dates.js';
import { DEFAULT_VAT_RATE_BP } from '../../lib/pricing.js';
// Cross-module reads and writes go through the other modules' barrels
import * as finance from '../finance/index.js';
import * as inventory from '../inventory/index.js';
import * as repo from './repository.js';
import type { PurchaseOrderResponse, PurchaseOrderStatus } from './types.js';

type Actor = { id: string };
type LineInput = { itemId: string; quantity: number; unitPrice: number; notes?: string };

const toDate = (d: string) => new Date(`${d}T00:00:00Z`);

async function withBills(rows: Parameters<typeof repo.toOrderResponse>[0][]): Promise<PurchaseOrderResponse[]> {
  const bills = await finance.billTotalsByPurchaseOrder(rows.map((r) => r.id));
  return rows.map((r) => repo.toOrderResponse(r, bills.get(r.id)));
}

export async function listPurchaseOrders(params: { status?: PurchaseOrderStatus | 'open'; supplierId?: string; limit: number; offset: number }) {
  const where: Prisma.PurchaseOrderWhereInput = {};
  if (params.status === 'open') where.status = { in: ['sent', 'partially_received'] };
  else if (params.status) where.status = params.status;
  if (params.supplierId) where.supplierId = params.supplierId;
  const { rows, total } = await repo.findOrders(where, params.limit, params.offset);
  return { items: await withBills(rows), total };
}

export async function getPurchaseOrder(id: string, client: Prisma.TransactionClient | typeof prisma = prisma): Promise<PurchaseOrderResponse> {
  const row = await repo.findOrderRow(client, id);
  if (!row) throw new NotFoundError('Purchase order', id);
  return (await withBills([row]))[0];
}

/** Supplier, category and items must exist and be usable; checked through their modules. */
async function validateReferences(data: { supplierId?: string; categoryId?: string; subcategoryId?: string; lines?: LineInput[] }) {
  if (data.supplierId) await finance.activeSupplier(data.supplierId);
  if (data.categoryId && data.subcategoryId) await finance.checkExpenseClassification(data.categoryId, data.subcategoryId);
  for (const line of data.lines ?? []) {
    await inventory.getItem(line.itemId).catch(() => {
      throw new ValidationError('An item on the order was not found.', { lines: 'Unknown item' });
    });
  }
}

function checkDates(orderDate: string, expectedDate: string | null | undefined) {
  if (orderDate > businessDay()) throw new ValidationError("The order date can't be in the future.", { orderDate: 'In the future' });
  if (expectedDate && expectedDate < orderDate) throw new ValidationError('The expected date is before the order date.', { expectedDate: 'Before the order date' });
}

export async function createPurchaseOrder(
  data: { supplierId: string; categoryId: string; subcategoryId: string; orderDate?: string; expectedDate?: string; vatRateBp?: number; notes?: string; lines: LineInput[] },
  actor: Actor
) {
  const orderDate = data.orderDate ?? businessDay();
  checkDates(orderDate, data.expectedDate);
  await validateReferences(data);
  const row = await repo.createOrder({
    supplierId: data.supplierId,
    categoryId: data.categoryId,
    subcategoryId: data.subcategoryId,
    orderDate: toDate(orderDate),
    expectedDate: data.expectedDate ? toDate(data.expectedDate) : null,
    vatRateBp: data.vatRateBp ?? DEFAULT_VAT_RATE_BP,
    notes: data.notes?.trim() || null,
    lines: data.lines,
    createdBy: actor.id,
  });
  return (await withBills([row]))[0];
}

/** Only drafts change; a sent order is what the supplier has. */
export async function updatePurchaseOrder(
  id: string,
  data: { version: number; supplierId?: string; categoryId?: string; subcategoryId?: string; orderDate?: string; expectedDate?: string | null; vatRateBp?: number; notes?: string | null; lines?: LineInput[] }
) {
  const existing = await getPurchaseOrder(id);
  if (existing.status !== 'draft') throw new ValidationError(`A ${existing.status.replace('_', ' ')} order can't be edited.`);
  if (!!data.categoryId !== !!data.subcategoryId) throw new ValidationError('Choose the category and subcategory together.', { subcategoryId: 'Required with the category' });
  checkDates(data.orderDate ?? existing.orderDate, data.expectedDate === undefined ? existing.expectedDate : data.expectedDate);
  await validateReferences(data);
  const { version, orderDate, expectedDate, notes, ...rest } = data;
  return prisma.$transaction(async (tx) => {
    const ok = await repo.updateDraft(tx, id, version, {
      ...rest,
      ...(orderDate && { orderDate: toDate(orderDate) }),
      ...(expectedDate !== undefined && { expectedDate: expectedDate ? toDate(expectedDate) : null }),
      ...(notes !== undefined && { notes: notes?.trim() || null }),
    });
    if (!ok) throw new ConflictError('This order was changed by someone else. Reload it and try again.');
    return getPurchaseOrder(id, tx);
  });
}

/** Lock the order and check its status allows the change. */
async function transition(id: string, allowed: PurchaseOrderStatus[], change: (tx: Prisma.TransactionClient) => Promise<unknown>) {
  return prisma.$transaction(async (tx) => {
    const order = await repo.lockOrder(tx, id);
    if (!order) throw new NotFoundError('Purchase order', id);
    if (!allowed.includes(order.status as PurchaseOrderStatus)) {
      throw new ConflictError(`This order is ${order.status.replace('_', ' ')}.`);
    }
    await change(tx);
    return getPurchaseOrder(id, tx);
  });
}

export const sendPurchaseOrder = (id: string, actor: Actor) =>
  transition(id, ['draft'], (tx) => repo.setStatus(tx, id, { status: 'sent', sentAt: new Date(), sentBy: actor.id }));

/** Cancel: only while nothing has arrived. */
export async function cancelPurchaseOrder(id: string, reason: string, actor: Actor) {
  return transition(id, ['draft', 'sent'], (tx) => repo.setStatus(tx, id, { status: 'cancelled', closedAt: new Date(), closedBy: actor.id, closeReason: reason.trim() }));
}

/** Close short: some goods arrived and the rest is no longer expected. */
export async function closePurchaseOrder(id: string, reason: string, actor: Actor) {
  const order = await getPurchaseOrder(id);
  if (order.status === 'sent') throw new ValidationError('Nothing has arrived on this order yet: cancel it instead.');
  return transition(id, ['partially_received'], (tx) => repo.setStatus(tx, id, { status: 'closed', closedAt: new Date(), closedBy: actor.id, closeReason: reason.trim() }));
}

/**
 * Budget commitment from purchase orders (used by Finance): what's expected on each
 * order dated in the month (incl. VAT) minus what has been billed, which Finance counts
 * itself. A closed-short order only expects what arrived; drafts and cancelled orders
 * commit nothing.
 */
export async function committedByCategory(start: Date, next: Date, categoryId?: string): Promise<Map<string, number>> {
  const orders = await withBills(await repo.findCommittingOrders(start, next, categoryId));
  const totals = new Map<string, number>();
  for (const o of orders) {
    const expected = o.status === 'closed' ? o.receivedValue.total : o.ordered.total;
    const remaining = Math.max(0, expected - o.billed);
    if (remaining > 0) totals.set(o.categoryId, (totals.get(o.categoryId) ?? 0) + remaining);
  }
  return totals;
}
