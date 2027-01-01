import { NotFoundError, ConflictError, ValidationError } from '../../lib/errors.js';
import * as repo from './repository.js';
import { DEFAULT_DEPOSIT_PERCENT, DEFAULT_QUOTE_VALID_DAYS, DEFAULT_VAT_RATE_BP } from '../../lib/pricing.js';
import { addDays, businessDay } from '../../lib/dates.js';
import { formatETB } from '../../lib/money.js';
import prisma, { Prisma } from '../../lib/prisma.js';
import type { CustomerResponse, OrderResponse } from './types.js';
import * as inventory from '../inventory/index.js';
import { statusLabel, t } from '../../i18n/index.js';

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
  source?: string;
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
  data: { status?: string; price?: number | null; source?: string | null; version: number },
  actorId: string
): Promise<OrderResponse> {
  const existing = await repo.findOrderById(orderId);
  if (!existing) {
    throw new NotFoundError('Order', orderId);
  }

  if (data.status === 'In Production' && existing.status !== 'In Production') {
    await requireDeposit(existing);
  }
  if (data.status === 'Fulfilled' && existing.status !== 'Fulfilled') {
    throw new ValidationError(t('orders.recordDeliveryInstead'));
  }

  const { version, ...updateData } = data;
  const result = await repo.updateOrder(orderId, updateData, version, actorId, (tx, change) => stockOnStatusChange(tx, existing, change, actorId));

  if (!result) {
    throw new ConflictError(t('orders.modified'));
  }

  return result;
}

/**
 * Production starts only once the agreed deposit is in (0% waives it). Payments live
 * in Finance; it's imported lazily because Finance already imports this module.
 */
async function requireDeposit(order: OrderResponse): Promise<void> {
  const { depositPercent, depositRequired } = order.pricing;
  if (depositPercent === 0 || depositRequired === 0) return;
  if (depositRequired === null) {
    throw new ValidationError(
      t('orders.depositNoPrices', { percent: depositPercent })
    );
  }
  const finance = await import('../finance/index.js');
  const paid = await finance.orderPaidTotal(order.id);
  if (paid < depositRequired) {
    throw new ValidationError(
      t('orders.depositUnpaid', { paid: formatETB(paid), required: formatETB(depositRequired) })
    );
  }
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
    if (!result) throw new ConflictError(t('orders.modified'));
    return result;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('LINE_NOT_ON_ORDER:')) {
      throw new ValidationError(t('orders.lineNotOnOrder'), { lines: t('field.unknownLine') });
    }
    throw err;
  }
}

// ── Quotes: quote → order (Phase 2) ─────────────────────

type QuoteLineInput = { finishedGoodId: string; quantity: number; unitPrice: number; specNotes?: string };
const fkViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003';

export async function listQuotes(params: { status?: string; customerId?: string; limit: number; offset: number }) {
  const today = businessDay();
  const where: Prisma.QuoteWhereInput = {};
  if (params.customerId) where.customerId = params.customerId;
  if (params.status === 'expired') {
    Object.assign(where, { status: { in: ['draft', 'sent'] }, validUntil: { lt: new Date(`${today}T00:00:00Z`) } });
  } else if (params.status === 'draft' || params.status === 'sent') {
    Object.assign(where, { status: params.status, validUntil: { gte: new Date(`${today}T00:00:00Z`) } });
  } else if (params.status) {
    where.status = params.status as 'accepted' | 'rejected';
  }
  return repo.findQuotes(where, today, params.limit, params.offset);
}

export async function getQuote(id: string) {
  const quote = await repo.findQuote(prisma, id, businessDay());
  if (!quote) throw new NotFoundError('Quote', id);
  return quote;
}

export async function createQuote(data: {
  customerId: string;
  validUntil?: string;
  vatRateBp?: number;
  depositPercent?: number;
  notes?: string;
  lines: QuoteLineInput[];
  createdBy: string;
}) {
  const today = businessDay();
  await getCustomer(data.customerId).catch(() => {
    throw new ValidationError(t('orders.customerNotFound'), { customerId: t('field.unknownCustomer') });
  });
  const validUntil = data.validUntil ?? addDays(today, DEFAULT_QUOTE_VALID_DAYS);
  if (validUntil < today) throw new ValidationError(t('quotes.wouldBeExpired'), { validUntil: t('field.inThePast') });
  try {
    return await repo.createQuote(
      {
        ...data,
        validUntil: new Date(`${validUntil}T00:00:00Z`),
        vatRateBp: data.vatRateBp ?? DEFAULT_VAT_RATE_BP,
        depositPercent: data.depositPercent ?? DEFAULT_DEPOSIT_PERCENT,
      },
      today
    );
  } catch (err) {
    if (fkViolation(err)) throw new ValidationError(t('quotes.productNotFound'), { lines: t('field.unknownProduct') });
    throw err;
  }
}

/** Only drafts can change; a sent quote is what the customer saw. */
export async function updateQuote(
  id: string,
  data: { version: number; customerId?: string; validUntil?: string; vatRateBp?: number; depositPercent?: number; notes?: string | null; lines?: QuoteLineInput[] }
) {
  const today = businessDay();
  const existing = await getQuote(id);
  if (existing.status !== 'draft') throw new ValidationError(t('quotes.cannotEdit', { status: statusLabel(existing.status) }));
  if (data.validUntil && data.validUntil < today) throw new ValidationError(t('quotes.wouldBeExpired'), { validUntil: t('field.inThePast') });
  try {
    return await prisma.$transaction(async (tx) => {
      const ok = await repo.updateDraftQuote(tx, id, data.version, {
        ...data,
        validUntil: data.validUntil ? new Date(`${data.validUntil}T00:00:00Z`) : undefined,
      });
      if (!ok) throw new ConflictError(t('quotes.changed'));
      return (await repo.findQuote(tx, id, today))!;
    });
  } catch (err) {
    if (fkViolation(err)) throw new ValidationError(t('quotes.productOrCustomerNotFound'));
    throw err;
  }
}

/** Lock the quote and check it is still open (not decided, not expired). */
async function openQuote(tx: Prisma.TransactionClient, id: string, allowed: Array<'draft' | 'sent'>) {
  const quote = await repo.lockQuote(tx, id);
  if (!quote) throw new NotFoundError('Quote', id);
  if (!allowed.includes(quote.status as 'draft' | 'sent')) throw new ConflictError(t('quotes.alreadyStatus', { status: statusLabel(quote.status) }));
  if (quote.validUntil.toISOString().slice(0, 10) < businessDay()) {
    throw new ValidationError(t('quotes.expired'));
  }
  return quote;
}

export async function sendQuote(id: string) {
  return prisma.$transaction(async (tx) => {
    await openQuote(tx, id, ['draft']);
    await repo.setQuoteStatus(tx, id, { status: 'sent', sentAt: new Date() });
    return (await repo.findQuote(tx, id, businessDay()))!;
  });
}

export async function rejectQuote(id: string, actorId: string) {
  return prisma.$transaction(async (tx) => {
    const quote = await repo.lockQuote(tx, id);
    if (!quote) throw new NotFoundError('Quote', id);
    if (quote.status !== 'draft' && quote.status !== 'sent') throw new ConflictError(t('quotes.alreadyStatus', { status: statusLabel(quote.status) }));
    await repo.setQuoteStatus(tx, id, { status: 'rejected', decidedAt: new Date(), decidedBy: actorId });
    return (await repo.findQuote(tx, id, businessDay()))!;
  });
}

/**
 * The customer accepted: turn the quote into an order with the same lines, prices,
 * VAT and deposit, in one transaction. The quote row is locked and orders.quote_id is
 * unique, so accepting twice (double click, two people) can only make one order.
 */
export async function acceptQuote(id: string, data: { requestedDeliveryDate: string }, actorId: string) {
  return prisma.$transaction(async (tx) => {
    const quote = await openQuote(tx, id, ['draft', 'sent']);
    if (quote.lines.length === 0) throw new ValidationError(t('quotes.noLines'));
    const order = await repo.createOrder(
      {
        customerId: quote.customerId,
        createdBy: actorId,
        requestedDeliveryDate: data.requestedDeliveryDate,
        vatRateBp: quote.vatRateBp,
        depositPercent: quote.depositPercent,
        quoteId: quote.id,
        lineItems: quote.lines.map((l) => ({ finishedGoodId: l.finishedGoodId, quantity: l.quantity, unitPrice: Number(l.unitPrice), specNotes: l.specNotes ?? undefined })),
      },
      tx
    );
    await repo.setQuoteStatus(tx, id, { status: 'accepted', decidedAt: new Date(), decidedBy: actorId });
    return { quote: (await repo.findQuote(tx, id, businessDay()))!, order };
  });
}

/**
 * The order was handed over: record the delivery and fulfil the order. Delivery may
 * happen before the customer has paid in full; the balance stays owed.
 */
export async function recordDelivery(
  orderId: string,
  data: { deliveredOn?: string; deliveredBy: string; receivedBy?: string; note?: string; version: number },
  actorId: string
): Promise<OrderResponse> {
  const order = await repo.findOrderById(orderId);
  if (!order) throw new NotFoundError('Order', orderId);
  const today = businessDay();
  const deliveredOn = data.deliveredOn ?? today;
  if (deliveredOn > today) throw new ValidationError(t('orders.deliveryInFuture'), { deliveredOn: t('field.inTheFuture') });
  const result = await repo.recordDelivery(orderId, data.version, { ...data, deliveredOn: new Date(`${deliveredOn}T00:00:00Z`) }, actorId, (tx, deliveryId) =>
    shipOrder(tx, order, deliveryId, actorId)
  );
  if (result.kind === 'conflict') throw new ConflictError(t('orders.modified'));
  if (result.kind === 'wrong-status') {
    throw new ValidationError(t('orders.cannotDeliver', { status: statusLabel(result.status) }));
  }
  return result.order;
}

// ── Order to production: stock check → reserve → job ───

const round4 = (n: number) => Math.round(n * 10000) / 10000;
// Production imports this module, so it is loaded lazily here
const production = () => import('../production/index.js');

/**
 * Per order line: ordered, already held for this order, what free stock could still be
 * held now, and the shortfall that needs production. Lines for the same product share
 * the free stock in line order. Ready = every line fully held.
 */
export async function getOrderStock(orderId: string) {
  const order = await getOrder(orderId);
  const itemIds = [...new Set(order.lineItems.map((l) => l.finishedGoodId))];
  const [avail, held, jobs] = await Promise.all([
    inventory.stockAvailability(itemIds),
    inventory.stockHeldFor({ orderId }),
    (await production()).jobsForOrder(orderId),
  ]);
  const free = new Map(itemIds.map((id) => [id, Math.max(0, avail.get(id)?.available ?? 0)]));
  const lines = order.lineItems.map((l) => {
    const reserved = held.get(l.id) ?? 0;
    const stillNeeded = round4(Math.max(0, l.quantity - reserved));
    const reservableNow = round4(Math.min(stillNeeded, free.get(l.finishedGoodId) ?? 0));
    free.set(l.finishedGoodId, round4((free.get(l.finishedGoodId) ?? 0) - reservableNow));
    const openJobs = jobs.filter((j) => j.finishedGoodId === l.finishedGoodId && j.status !== 'Completed' && j.status !== 'Cancelled');
    const inProduction = openJobs.reduce((s, j) => s + Math.max(0, j.targetQuantity - j.producedQuantity), 0);
    const shortfall = round4(stillNeeded - reservableNow);
    return {
      orderLineItemId: l.id,
      finishedGoodId: l.finishedGoodId,
      finishedGoodName: l.finishedGoodName,
      ordered: l.quantity,
      reserved,
      stillNeeded,
      onHand: avail.get(l.finishedGoodId)?.onHand ?? 0,
      availableNow: avail.get(l.finishedGoodId)?.available ?? 0,
      reservableNow,
      shortfall, // not covered by stock
      inProduction, // still to come from this order's open jobs
      toMake: round4(Math.max(0, shortfall - inProduction)), // not covered by stock or production either
    };
  });
  const open = order.status !== 'Fulfilled' && order.status !== 'Cancelled';
  return {
    orderId,
    status: order.status,
    lines,
    ready: open && lines.every((l) => l.stillNeeded === 0),
    jobs: jobs.map((j) => ({ id: j.id, description: j.description, finishedGoodId: j.finishedGoodId, targetQuantity: j.targetQuantity, producedQuantity: j.producedQuantity, status: j.status })),
  };
}

function assertOpen(order: OrderResponse) {
  if (order.status === 'Fulfilled' || order.status === 'Cancelled') throw new ConflictError(t('orders.isStatus', { status: statusLabel(order.status) }));
}

/** Hold whatever free stock covers the order's lines (first come, first served). */
export async function reserveOrderStock(orderId: string, actorId: string) {
  const order = await getOrder(orderId);
  assertOpen(order);
  await prisma.$transaction(async (tx) => {
    const held = await inventory.stockHeldFor({ orderId }, tx);
    // Sorted by item so concurrent reservations lock items in the same order
    for (const l of [...order.lineItems].sort((a, b) => a.finishedGoodId.localeCompare(b.finishedGoodId))) {
      const need = round4(l.quantity - (held.get(l.id) ?? 0));
      if (need > 0) {
        await inventory.reserveStock(tx, { itemId: l.finishedGoodId, quantity: need, target: { orderId, orderLineItemId: l.id }, createdBy: actorId, upTo: true });
      }
    }
  });
  return getOrderStock(orderId);
}

/**
 * Start production for a line's shortfall: a job for the product (following its current
 * recipe), linked to the order, then hold the recipe's materials as far as stock allows.
 */
export async function createJobForLine(
  orderId: string,
  data: { orderLineItemId: string; quantity?: number; targetCompletionDate?: string },
  actorId: string
) {
  const order = await getOrder(orderId);
  assertOpen(order);
  const stock = await getOrderStock(orderId);
  const line = stock.lines.find((l) => l.orderLineItemId === data.orderLineItemId);
  if (!line) throw new ValidationError(t('orders.thatLineNotOnOrder'), { orderLineItemId: t('field.unknownLine') });
  // By default, make only what neither stock nor the order's open jobs will cover
  const quantity = data.quantity ?? Math.ceil(line.toMake);
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new ValidationError(
      line.shortfall > 0 ? t('orders.jobsCoverShortfall') : t('orders.nothingShort'),
      { quantity: t('field.required') }
    );
  }
  const p = await production();
  const job = await p.createJob({
    description: t('orders.jobDescription', { product: line.finishedGoodName, customer: order.customerName }),
    targetQuantity: quantity,
    orderId,
    finishedGoodId: line.finishedGoodId,
    targetCompletionDate: data.targetCompletionDate ?? order.requestedDeliveryDate,
    createdBy: actorId,
  });
  const materials = job.recipeId ? await p.reserveJobMaterials(job.id, actorId) : null;
  return { job, materials };
}

// ── Stock effects of delivery, cancellation and undoing a delivery ──

/**
 * Delivery takes the goods out of stock (shipment movements), using what is held for
 * each line first, then free stock. If any line can't be covered the delivery is
 * refused, so stock never goes wrong. Anything still held afterwards is released.
 */
async function shipOrder(tx: Prisma.TransactionClient, order: OrderResponse, deliveryId: string, actorId: string) {
  for (const line of [...order.lineItems].sort((a, b) => a.finishedGoodId.localeCompare(b.finishedGoodId))) {
    try {
      await inventory.recordMovement(line.finishedGoodId, 'shipment', -line.quantity, 'delivery', deliveryId, actorId, t('orders.deliveredTo', { customer: order.customerName }), tx, {
        orderId: order.id,
        orderLineItemId: line.id,
      });
    } catch (err) {
      if (err instanceof ValidationError) {
        throw new ValidationError(t('orders.deliveryShort', { quantity: line.quantity, product: line.finishedGoodName, problem: err.message }));
      }
      throw err;
    }
  }
  await inventory.releaseReservations(tx, { orderId: order.id }, actorId, 'Delivered');
}

async function stockOnStatusChange(
  tx: Prisma.TransactionClient,
  order: OrderResponse,
  change: { from: string; to: string; deliveryId: string | null },
  actorId: string
) {
  // Cancelled: whatever is held for the order becomes available again
  if (change.to === 'Cancelled') await inventory.releaseReservations(tx, { orderId: order.id }, actorId, 'Order cancelled');

  // Undoing a delivery: put back exactly what it shipped, and hold it for the order again
  if (change.from === 'Fulfilled' && change.deliveryId) {
    const shipped = (await inventory.movementsFor('delivery', change.deliveryId, tx)).filter((m) => m.quantity < 0);
    for (const m of shipped.sort((a, b) => a.itemId.localeCompare(b.itemId))) {
      await inventory.recordMovement(m.itemId, 'adjustment', -m.quantity, 'delivery_undo', change.deliveryId, actorId, t('orders.deliveryUndone', { customer: order.customerName }), tx);
    }
    if (change.to !== 'Cancelled') {
      for (const line of order.lineItems.filter((l) => shipped.some((m) => m.itemId === l.finishedGoodId))) {
        await inventory.reserveStock(tx, { itemId: line.finishedGoodId, quantity: line.quantity, target: { orderId: order.id, orderLineItemId: line.id }, createdBy: actorId, upTo: true });
      }
    }
  }
}

/** Open orders whose goods are all held for them: ready to deliver. */
export async function ordersReadyToDeliver() {
  const { items } = await listOrders({ limit: 200, offset: 0 });
  const open = items.filter((o) => o.status !== 'Fulfilled' && o.status !== 'Cancelled');
  const stock = await Promise.all(open.map((o) => getOrderStock(o.id)));
  return open
    .filter((_, i) => stock[i].ready)
    .map((o) => ({ orderId: o.id, customerName: o.customerName, status: o.status, requestedDeliveryDate: o.requestedDeliveryDate }))
    .sort((a, b) => a.requestedDeliveryDate.localeCompare(b.requestedDeliveryDate));
}
