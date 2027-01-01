import prisma, { Prisma } from '../../lib/prisma.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { businessDay } from '../../lib/dates.js';
import { DEFAULT_VAT_RATE_BP, scaledQuantity } from '../../lib/pricing.js';
import { formatETB } from '../../lib/money.js';
// Cross-module reads and writes go through the other modules' barrels
import * as finance from '../finance/index.js';
import * as inventory from '../inventory/index.js';
import * as repo from './repository.js';
import type { PurchaseOrderResponse, PurchaseOrderStatus } from './types.js';
import { formatDate, statusLabel, t } from '../../i18n/index.js';

type Actor = { id: string };
type LineInput = { itemId: string; quantity: number; unitPrice: number; notes?: string };

const toDate = (d: string) => new Date(`${d}T00:00:00Z`);

async function withBills(rows: Parameters<typeof repo.toOrderResponse>[0][], client: Prisma.TransactionClient | typeof prisma = prisma): Promise<PurchaseOrderResponse[]> {
  const bills = await finance.billTotalsByPurchaseOrder(rows.map((r) => r.id), client);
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
  return (await withBills([row], client))[0];
}

/** Supplier, category and items must exist and be usable; checked through their modules. */
async function validateReferences(data: { supplierId?: string; categoryId?: string; subcategoryId?: string; lines?: LineInput[] }) {
  if (data.supplierId) await finance.activeSupplier(data.supplierId);
  if (data.categoryId && data.subcategoryId) await finance.checkExpenseClassification(data.categoryId, data.subcategoryId);
  for (const line of data.lines ?? []) {
    await inventory.getItem(line.itemId).catch(() => {
      throw new ValidationError(t('po.itemNotFound'), { lines: t('field.unknownItem') });
    });
  }
}

function checkDates(orderDate: string, expectedDate: string | null | undefined) {
  if (orderDate > businessDay()) throw new ValidationError(t('po.orderDateFuture'), { orderDate: t('field.inTheFuture') });
  if (expectedDate && expectedDate < orderDate) throw new ValidationError(t('po.expectedBeforeOrder'), { expectedDate: t('field.beforeOrderDate') });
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
  if (existing.status !== 'draft') throw new ValidationError(t('po.cannotEdit', { status: statusLabel(existing.status) }));
  if (!!data.categoryId !== !!data.subcategoryId) throw new ValidationError(t('po.categoryTogether'), { subcategoryId: t('field.requiredWithCategory') });
  checkDates(data.orderDate ?? existing.orderDate, data.expectedDate === undefined ? existing.expectedDate : data.expectedDate);
  await validateReferences(data);
  const { version, orderDate, expectedDate, notes, ...rest } = data;
  await prisma.$transaction(async (tx) => {
    const ok = await repo.updateDraft(tx, id, version, {
      ...rest,
      ...(orderDate && { orderDate: toDate(orderDate) }),
      ...(expectedDate !== undefined && { expectedDate: expectedDate ? toDate(expectedDate) : null }),
      ...(notes !== undefined && { notes: notes?.trim() || null }),
    });
    if (!ok) throw new ConflictError(t('po.changed'));
  });
  return getPurchaseOrder(id);
}

/** Lock the order and check its status allows the change. */
// Transactions here use only their own connection; the full order (which includes bill
// totals read from Finance on another connection) is read after commit
async function transition(id: string, allowed: PurchaseOrderStatus[], change: (tx: Prisma.TransactionClient) => Promise<unknown>) {
  await prisma.$transaction(async (tx) => {
    const order = await repo.lockOrder(tx, id);
    if (!order) throw new NotFoundError('Purchase order', id);
    if (!allowed.includes(order.status as PurchaseOrderStatus)) {
      throw new ConflictError(t('po.isStatus', { status: statusLabel(order.status) }));
    }
    await change(tx);
  });
  return getPurchaseOrder(id);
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
  if (order.status === 'sent') throw new ValidationError(t('po.nothingArrived'));
  return transition(id, ['partially_received'], (tx) => repo.setStatus(tx, id, { status: 'closed', closedAt: new Date(), closedBy: actor.id, closeReason: reason.trim() }));
}

// ── Goods received ──────────────────────────────────────

const isKeyClash = (err: unknown) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002' && String(err.meta?.target ?? '').includes('idempotency_key');

/**
 * Record a delivery against an order. Each received line adds stock through Inventory
 * in the same transaction, so stock and the goods received record can't disagree.
 * More than is still outstanding is refused; repeating the same submission returns
 * the order instead of receiving twice.
 */
export async function receiveGoods(
  orderId: string,
  data: { receivedOn?: string; deliveredBy?: string; deliveryNote?: string; notes?: string; lines: Array<{ purchaseOrderLineId: string; quantity: number }>; idempotencyKey: string },
  actor: Actor
): Promise<{ order: PurchaseOrderResponse; replayed: boolean }> {
  const replay = async () => {
    const existing = await repo.findReceiptByKey(data.idempotencyKey);
    if (!existing) return null;
    if (existing.receivedBy !== actor.id || existing.purchaseOrderId !== orderId) throw new ConflictError(t('error.keyUsed'));
    return { order: await getPurchaseOrder(orderId), replayed: true };
  };
  const earlier = await replay();
  if (earlier) return earlier;

  const receivedOn = data.receivedOn ?? businessDay();
  if (receivedOn > businessDay()) throw new ValidationError(t('po.receivedFuture'), { receivedOn: t('field.inTheFuture') });
  const ids = data.lines.map((l) => l.purchaseOrderLineId);
  if (new Set(ids).size !== ids.length) throw new ValidationError(t('po.lineOncePerDelivery'), { lines: t('field.duplicateLine') });

  try {
    await prisma.$transaction(async (tx) => {
      const locked = await repo.lockOrder(tx, orderId);
      if (!locked) throw new NotFoundError('Purchase order', orderId);
      if (locked.status === 'draft') throw new ConflictError(t('po.markSentFirst'));
      if (locked.status !== 'sent' && locked.status !== 'partially_received') {
        throw new ConflictError(t('po.nothingExpected', { status: statusLabel(locked.status) }));
      }
      const current = (await repo.findOrderRow(tx, orderId))!;
      const orderDate = current.orderDate.toISOString().slice(0, 10);
      if (receivedOn < orderDate) {
        throw new ValidationError(t('po.arrivedBeforeOrder', { date: formatDate(orderDate) }), { receivedOn: t('field.beforeOrderDate') });
      }

      const lines = await repo.linesWithReceived(tx, orderId);
      const byId = new Map(lines.map((l) => [l.id, l]));
      for (const input of data.lines) {
        const line = byId.get(input.purchaseOrderLineId);
        if (!line) throw new ValidationError(t('po.lineNotOnOrder'), { lines: t('field.unknownLine') });
        const outstanding = line.ordered - line.received;
        if (scaledQuantity(input.quantity) > outstanding) {
          throw new ValidationError(t('po.onlyExpected', { quantity: Number(outstanding) / 10000, item: line.itemName }), { lines: t('field.moreThanOutstanding') });
        }
      }

      const receipt = await repo.createReceipt(tx, {
        purchaseOrderId: orderId,
        receivedOn: toDate(receivedOn),
        deliveredBy: data.deliveredBy?.trim() || null,
        deliveryNote: data.deliveryNote?.trim() || null,
        notes: data.notes?.trim() || null,
        receivedBy: actor.id,
        idempotencyKey: data.idempotencyKey,
      });
      const note = `${repo.poRef(current.number)} · ${repo.grnRef(receipt.number)} · ${t('po.receivedOn', { date: formatDate(receivedOn) })}`;
      for (const input of data.lines) {
        const line = byId.get(input.purchaseOrderLineId)!;
        const movement = await inventory.recordMovement(line.itemId, 'receipt', input.quantity, 'goods_receipt', receipt.id, actor.id, note, tx);
        await repo.createReceiptLine(tx, { goodsReceiptId: receipt.id, purchaseOrderLineId: line.id, quantity: input.quantity, unitPrice: line.unitPrice, stockMovementId: movement.id });
        line.received += scaledQuantity(input.quantity);
      }

      const complete = lines.every((l) => l.received >= l.ordered);
      await repo.setStatus(tx, orderId, { status: complete ? 'received' : 'partially_received' });
    });
    return { order: await getPurchaseOrder(orderId), replayed: false };
  } catch (err) {
    if (isKeyClash(err)) {
      const again = await replay(); // the same submission arrived twice at once
      if (again) return again;
    }
    throw err;
  }
}

// ── Bill from an order ──────────────────────────────────

/** What an order can be billed for in total: the order, or for a closed-short order what arrived. */
const billableTotal = (o: PurchaseOrderResponse) => (o.status === 'closed' ? o.receivedValue.total : o.ordered.total);

/**
 * Create the supplier's bill for an order (owner, finance). The amount defaults to what
 * has arrived but isn't billed yet; all bills together can't exceed the order's value.
 * The bill itself, its due date and payments are ordinary Finance bills.
 */
export async function billFromOrder(
  orderId: string,
  data: { amount?: number; billDate?: string; dueDate: string; reference?: string; idempotencyKey: string },
  actor: { id: string; role: Parameters<typeof finance.createBill>[1]['role'] }
) {
  // One transaction: the order lock, the checks and Finance writing the bill all share
  // it, so concurrent bills for an order queue on the lock and can't overbill it
  return prisma.$transaction(async (tx) => {
    await repo.lockOrderForBilling(tx, orderId);
    // A repeated submission (perhaps one that waited on the lock) gets the same bill back
    if (await finance.billKeyUsed(data.idempotencyKey, tx)) {
      const order = await getPurchaseOrder(orderId, tx);
      return finance.createBill(
        { supplierId: order.supplierId, categoryId: order.categoryId, subcategoryId: order.subcategoryId, amount: data.amount ?? 1, billDate: data.billDate ?? businessDay(), dueDate: data.dueDate, idempotencyKey: data.idempotencyKey },
        actor,
        tx
      );
    }
    const order = await getPurchaseOrder(orderId, tx);
    if (order.status === 'draft' || order.status === 'cancelled') {
      throw new ConflictError(t('po.cannotBill', { status: statusLabel(order.status) }));
    }
    const left = billableTotal(order) - order.billed;
    const amount = data.amount ?? Math.max(0, order.receivedValue.total - order.billed);
    if (amount <= 0) throw new ValidationError(t('po.nothingToBill'), { amount: t('field.required') });
    if (amount > left) {
      throw new ValidationError(t('po.onlyLeftToBill', { amount: formatETB(Math.max(left, 0)) }), { amount: t('field.moreThanOrder') });
    }
    return finance.createBill(
      {
        supplierId: order.supplierId,
        categoryId: order.categoryId,
        subcategoryId: order.subcategoryId,
        amount,
        billDate: data.billDate ?? businessDay(),
        dueDate: data.dueDate,
        reference: data.reference,
        description: t('po.billDescription', { ref: order.ref }),
        purchaseOrderId: order.id,
        idempotencyKey: data.idempotencyKey,
      },
      actor,
      tx
    );
  });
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

/** For Production costing: weighted average purchase price per item, excl. VAT (santim, 4 decimals as text). */
export const averagePurchaseCosts = (itemIds: string[]) => repo.averagePurchaseCosts(itemIds);
