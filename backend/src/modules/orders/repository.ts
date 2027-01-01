import prisma, { Prisma } from '../../lib/prisma.js';
import { fromDb } from '../../lib/money.js';
import { documentTotals, lineTotal } from '../../lib/pricing.js';
import type { OrderStatus } from '@prisma/client';
import type { CustomerResponse, OrderResponse } from './types.js';

// Map Prisma OrderStatus enum to display strings
const statusDisplayMap: Record<string, string> = {
  'Received': 'Received',
  'InProduction': 'In Production',
  'ReadyForDelivery': 'Ready for Delivery',
  'Fulfilled': 'Fulfilled',
  'Cancelled': 'Cancelled',
};

const statusToEnum: Record<string, OrderStatus> = {
  'Received': 'Received',
  'In Production': 'InProduction',
  'Ready for Delivery': 'ReadyForDelivery',
  'Fulfilled': 'Fulfilled',
  'Cancelled': 'Cancelled',
};

function formatOrderStatus(status: OrderStatus): string {
  return statusDisplayMap[status] || status;
}

export function parseOrderStatus(status: string): OrderStatus {
  return statusToEnum[status] || (status as OrderStatus);
}

function toCustomerResponse(c: { id: string; name: string; contactInfo: string | null; createdAt: Date }): CustomerResponse {
  return {
    id: c.id,
    name: c.name,
    contactInfo: c.contactInfo || '',
    createdAt: c.createdAt.toISOString(),
  };
}

function toOrderResponse(order: any): OrderResponse {
  return {
    id: order.id,
    customerId: order.customerId,
    customerName: order.customer?.name || '',
    createdBy: order.createdBy,
    createdByName: order.creator?.name || '',
    status: formatOrderStatus(order.status),
    requestedDeliveryDate: order.requestedDeliveryDate instanceof Date
      ? order.requestedDeliveryDate.toISOString().split('T')[0]
      : order.requestedDeliveryDate,
    version: order.version,
    fulfilledAt: order.fulfilledAt ? order.fulfilledAt.toISOString() : null,
    delivery: order.delivery
      ? {
          deliveredOn: order.delivery.deliveredOn.toISOString().slice(0, 10),
          deliveredBy: order.delivery.deliveredBy,
          receivedBy: order.delivery.receivedBy,
          note: order.delivery.note,
          recordedByName: order.delivery.recorder?.name ?? null,
          recordedAt: order.delivery.recordedAt.toISOString(),
        }
      : null,
    price: order.price === null || order.price === undefined ? null : fromDb(order.price),
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    lineItems: (order.lineItems || []).map((li: any) => ({
      id: li.id,
      orderId: li.orderId,
      finishedGoodId: li.finishedGoodId,
      finishedGoodName: li.finishedGood?.name || '',
      quantity: li.quantity,
      unitPrice: li.unitPrice === null || li.unitPrice === undefined ? null : fromDb(li.unitPrice),
      lineTotal: li.unitPrice === null || li.unitPrice === undefined ? null : lineTotal(li.quantity, fromDb(li.unitPrice)),
      specNotes: li.specNotes || null,
    })),
    quoteId: order.quoteId ?? null,
    source: order.source ?? null,
    pricing: documentTotals({
      lines: (order.lineItems || []).map((li: any) => ({ quantity: li.quantity, unitPrice: li.unitPrice === null ? null : fromDb(li.unitPrice) })),
      vatRateBp: order.vatRateBp ?? 0,
      depositPercent: order.depositPercent ?? 0,
      legacyPrice: order.price === null || order.price === undefined ? null : fromDb(order.price),
    }),
    linkedJobsCount: order._count?.jobs ?? 0,
    ...(order.statusEvents && {
      statusHistory: order.statusEvents.map((e: any) => ({
        fromStatus: e.fromStatus ? formatOrderStatus(e.fromStatus) : null,
        toStatus: formatOrderStatus(e.toStatus),
        changedBy: e.changedBy,
        changedByName: e.changer?.name ?? null,
        changedAt: e.changedAt ? e.changedAt.toISOString() : null,
      })),
    }),
  };
}

const orderInclude = {
  customer: { select: { name: true } },
  creator: { select: { name: true } },
  lineItems: {
    include: {
      finishedGood: { select: { name: true } },
    },
    orderBy: [{ position: 'asc' as const }, { id: 'asc' as const }],
  },
  delivery: { include: { recorder: { select: { name: true } } } },
  _count: { select: { jobs: true } },
};

// ── Customers ───────────────────────────────────────────

export async function findCustomers(search?: string): Promise<CustomerResponse[]> {
  const where: Prisma.CustomerWhereInput = {};
  if (search) {
    where.name = { contains: search, mode: 'insensitive' };
  }

  const customers = await prisma.customer.findMany({
    where,
    orderBy: { name: 'asc' },
  });
  return customers.map(toCustomerResponse);
}

export async function findCustomerById(id: string): Promise<CustomerResponse | null> {
  const customer = await prisma.customer.findUnique({ where: { id } });
  return customer ? toCustomerResponse(customer) : null;
}

export async function createCustomer(data: { name: string; contactInfo?: string }): Promise<CustomerResponse> {
  const customer = await prisma.customer.create({
    data: {
      name: data.name,
      contactInfo: data.contactInfo || null,
    },
  });
  return toCustomerResponse(customer);
}

// ── Orders ──────────────────────────────────────────────

export async function findAllOrders(params: {
  status?: string;
  customerId?: string;
  search?: string;
  from?: string;
  to?: string;
  limit: number;
  offset: number;
}): Promise<{ items: OrderResponse[]; total: number }> {
  const where: Prisma.OrderWhereInput = {};

  if (params.status) {
    where.status = parseOrderStatus(params.status);
  }
  if (params.customerId) {
    where.customerId = params.customerId;
  }
  if (params.search) {
    where.customer = { name: { contains: params.search, mode: 'insensitive' } };
  }
  if (params.from || params.to) {
    where.createdAt = {};
    if (params.from) where.createdAt.gte = new Date(params.from);
    if (params.to) where.createdAt.lte = new Date(params.to);
  }

  const [orders, total] = await Promise.all([
    prisma.order.findMany({
      where,
      include: orderInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], // id breaks ties, so paging never skips or repeats an order
      take: params.limit,
      skip: params.offset,
    }),
    prisma.order.count({ where }),
  ]);

  return {
    items: orders.map(toOrderResponse),
    total,
  };
}

export async function findOrderById(id: string): Promise<OrderResponse | null> {
  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      ...orderInclude,
      statusEvents: {
        include: { changer: { select: { name: true } } },
        // Reconstructed events have no time; they postdate every recorded one, so sort last
        orderBy: { changedAt: { sort: 'asc', nulls: 'last' } },
      },
    },
  });

  if (!order) return null;
  return toOrderResponse(order);
}

export async function createOrder(data: {
  customerId: string;
  createdBy: string;
  requestedDeliveryDate: string;
  lineItems: Array<{ finishedGoodId: string; quantity: number; unitPrice?: number; specNotes?: string }>;
  price?: number;
  vatRateBp: number;
  depositPercent: number;
  quoteId?: string;
  source?: string;
}, tx: Prisma.TransactionClient | typeof prisma = prisma): Promise<OrderResponse> {
  const order = await tx.order.create({
    data: {
      customerId: data.customerId,
      price: data.price === undefined ? null : BigInt(data.price),
      vatRateBp: data.vatRateBp,
      depositPercent: data.depositPercent,
      quoteId: data.quoteId ?? null,
      source: data.source ?? null,
      createdBy: data.createdBy,
      status: 'Received',
      requestedDeliveryDate: new Date(data.requestedDeliveryDate),
      statusEvents: { create: { toStatus: 'Received', changedBy: data.createdBy } },
      lineItems: {
        create: data.lineItems.map((li, position) => ({
          position,
          finishedGoodId: li.finishedGoodId,
          quantity: li.quantity,
          unitPrice: li.unitPrice === undefined ? null : BigInt(li.unitPrice),
          specNotes: li.specNotes || null,
        })),
      },
    },
    include: orderInclude,
  });

  return toOrderResponse(order);
}

/**
 * Update order status with optimistic locking (NFR-4.1).
 * Returns null if version conflict. A status change is logged to
 * order_status_events in the same transaction (NFR-2.3).
 */
/** Runs inside the status-change transaction (stock effects of the change). */
export type StatusChangeHook = (tx: Prisma.TransactionClient, change: { from: string; to: string; deliveryId: string | null }) => Promise<void>;

export async function updateOrder(
  id: string,
  data: { status?: string; price?: number | null; source?: string | null },
  expectedVersion: number,
  actorId: string,
  onStatusChange?: StatusChangeHook
): Promise<OrderResponse | null> {
  const newStatus = data.status ? parseOrderStatus(data.status) : undefined;

  return prisma.$transaction(async (tx) => {
    // The version check below guarantees this is the state being replaced
    const before = await tx.order.findUnique({ where: { id }, select: { status: true, version: true, delivery: { select: { id: true } } } });
    if (!before || before.version !== expectedVersion) return null;

    const statusChanged = newStatus !== undefined && newStatus !== before.status;
    const result = await tx.order.updateMany({
      where: { id, version: expectedVersion },
      data: {
        version: { increment: 1 },
        ...(newStatus && { status: newStatus }),
        ...(data.price !== undefined && { price: data.price === null ? null : BigInt(data.price) }),
        ...(data.source !== undefined && { source: data.source }),
        // fulfilledAt marks the real moment of fulfillment; leaving Fulfilled clears it
        ...(statusChanged && newStatus === 'Fulfilled' && { fulfilledAt: new Date() }),
        ...(statusChanged && before.status === 'Fulfilled' && { fulfilledAt: null }),
      },
    });
    if (result.count === 0) return null;

    if (statusChanged) {
      await tx.orderStatusEvent.create({
        data: { orderId: id, fromStatus: before.status, toStatus: newStatus, changedBy: actorId },
      });
      if (onStatusChange) await onStatusChange(tx, { from: before.status, to: newStatus!, deliveryId: before.delivery?.id ?? null });
      // Undoing a fulfilment (a correction) removes its delivery record; the status
      // event above keeps who undid it and when
      if (before.status === 'Fulfilled') await tx.delivery.deleteMany({ where: { orderId: id } });
    }

    const order = await tx.order.findUniqueOrThrow({ where: { id }, include: orderInclude });
    return toOrderResponse(order);
  });
}

export type DeliveryResult =
  | { kind: 'ok'; order: OrderResponse }
  | { kind: 'conflict' }
  | { kind: 'wrong-status'; status: string };

/**
 * Record the hand-over and fulfil the order in one transaction: the delivery row,
 * the status change (with fulfilledAt) and the status event succeed or fail together.
 */
export async function recordDelivery(
  id: string,
  expectedVersion: number,
  data: { deliveredOn: Date; deliveredBy: string; receivedBy?: string; note?: string },
  actorId: string,
  shipGoods?: (tx: Prisma.TransactionClient, deliveryId: string) => Promise<void>
): Promise<DeliveryResult> {
  return prisma.$transaction(async (tx) => {
    const before = await tx.order.findUnique({ where: { id }, select: { status: true, version: true } });
    if (!before || before.version !== expectedVersion) return { kind: 'conflict' as const };
    if (before.status !== 'InProduction' && before.status !== 'ReadyForDelivery') {
      return { kind: 'wrong-status' as const, status: formatOrderStatus(before.status) };
    }
    const result = await tx.order.updateMany({
      where: { id, version: expectedVersion },
      data: { version: { increment: 1 }, status: 'Fulfilled', fulfilledAt: new Date() },
    });
    if (result.count === 0) return { kind: 'conflict' as const };
    await tx.orderStatusEvent.create({ data: { orderId: id, fromStatus: before.status, toStatus: 'Fulfilled', changedBy: actorId } });
    const delivery = await tx.delivery.create({
      data: {
        orderId: id,
        deliveredOn: data.deliveredOn,
        deliveredBy: data.deliveredBy.trim(),
        receivedBy: data.receivedBy?.trim() || null,
        note: data.note?.trim() || null,
        recordedBy: actorId,
      },
    });
    // The goods leave stock in the same transaction; if they can't, nothing is recorded
    if (shipGoods) await shipGoods(tx, delivery.id);
    const order = await tx.order.findUniqueOrThrow({ where: { id }, include: orderInclude });
    return { kind: 'ok' as const, order: toOrderResponse(order) };
  });
}

/**
 * OrdersService.getOrdersForJob — read-only cross-module call.
 * Called by Production to display "this Job is for Order #X".
 */
export async function findOrderByJobId(jobId: string): Promise<OrderResponse | null> {
  const order = await prisma.order.findFirst({
    where: { jobs: { some: { id: jobId } } },
    include: orderInclude,
  });
  if (!order) return null;
  return toOrderResponse(order);
}

/**
 * Change an order's prices, VAT rate or deposit (owner), with optimistic locking.
 * Returns null on a version conflict.
 */
export async function updateOrderPricing(
  id: string,
  data: { vatRateBp?: number; depositPercent?: number; lines?: Array<{ id: string; unitPrice: number | null }> },
  expectedVersion: number
): Promise<OrderResponse | null> {
  return prisma.$transaction(async (tx) => {
    const result = await tx.order.updateMany({
      where: { id, version: expectedVersion },
      data: {
        version: { increment: 1 },
        ...(data.vatRateBp !== undefined && { vatRateBp: data.vatRateBp }),
        ...(data.depositPercent !== undefined && { depositPercent: data.depositPercent }),
      },
    });
    if (result.count === 0) return null;
    for (const line of data.lines ?? []) {
      const updated = await tx.orderLineItem.updateMany({
        where: { id: line.id, orderId: id },
        data: { unitPrice: line.unitPrice === null ? null : BigInt(line.unitPrice) },
      });
      if (updated.count === 0) throw new Error(`LINE_NOT_ON_ORDER:${line.id}`);
    }
    const order = await tx.order.findUniqueOrThrow({ where: { id }, include: orderInclude });
    return toOrderResponse(order);
  });
}

// ── Quotes (Phase 2: quote → order) ─────────────────────

const quoteInclude = {
  customer: { select: { name: true } },
  creator: { select: { name: true } },
  decider: { select: { name: true } },
  lines: { include: { finishedGood: { select: { name: true } } }, orderBy: [{ position: 'asc' as const }, { id: 'asc' as const }] },
  order: { select: { id: true } },
} satisfies Prisma.QuoteInclude;

type QuoteRow = Prisma.QuoteGetPayload<{ include: typeof quoteInclude }>;

export const quoteRef = (n: number) => `Q-${String(n).padStart(4, '0')}`;

export function toQuoteResponse(q: QuoteRow, today: string) {
  const validUntil = q.validUntil.toISOString().slice(0, 10);
  const lines = q.lines.map((l) => ({
    id: l.id,
    finishedGoodId: l.finishedGoodId,
    finishedGoodName: l.finishedGood.name,
    quantity: l.quantity,
    unitPrice: fromDb(l.unitPrice),
    lineTotal: lineTotal(l.quantity, fromDb(l.unitPrice)),
    specNotes: l.specNotes,
  }));
  // Expiry is derived, not stored: an open quote past its date can no longer be accepted
  const expired = (q.status === 'draft' || q.status === 'sent') && validUntil < today;
  return {
    id: q.id,
    number: q.number,
    ref: quoteRef(q.number),
    customerId: q.customerId,
    customerName: q.customer.name,
    status: q.status,
    effectiveStatus: expired ? ('expired' as const) : q.status,
    validUntil,
    vatRateBp: q.vatRateBp,
    depositPercent: q.depositPercent,
    notes: q.notes,
    version: q.version,
    lines,
    totals: documentTotals({ lines, vatRateBp: q.vatRateBp, depositPercent: q.depositPercent }),
    createdBy: q.createdBy,
    createdByName: q.creator.name,
    createdAt: q.createdAt.toISOString(),
    sentAt: q.sentAt?.toISOString() ?? null,
    decidedAt: q.decidedAt?.toISOString() ?? null,
    decidedByName: q.decider?.name ?? null,
    orderId: q.order?.id ?? null,
  };
}

export async function findQuotes(where: Prisma.QuoteWhereInput, today: string, limit: number, offset: number) {
  const [rows, total] = await Promise.all([
    prisma.quote.findMany({ where, include: quoteInclude, orderBy: { number: 'desc' }, take: limit, skip: offset }),
    prisma.quote.count({ where }),
  ]);
  return { items: rows.map((q) => toQuoteResponse(q, today)), total };
}

export async function findQuote(client: Prisma.TransactionClient | typeof prisma, id: string, today: string) {
  const q = await client.quote.findUnique({ where: { id }, include: quoteInclude });
  return q ? toQuoteResponse(q, today) : null;
}

type QuoteLineInput = { finishedGoodId: string; quantity: number; unitPrice: number; specNotes?: string };
const lineRows = (lines: QuoteLineInput[]) =>
  lines.map((l, position) => ({ position, finishedGoodId: l.finishedGoodId, quantity: l.quantity, unitPrice: BigInt(l.unitPrice), specNotes: l.specNotes?.trim() || null }));

export async function createQuote(data: {
  customerId: string;
  validUntil: Date;
  vatRateBp: number;
  depositPercent: number;
  notes?: string;
  lines: QuoteLineInput[];
  createdBy: string;
}, today: string) {
  const q = await prisma.quote.create({
    data: {
      customerId: data.customerId,
      validUntil: data.validUntil,
      vatRateBp: data.vatRateBp,
      depositPercent: data.depositPercent,
      notes: data.notes?.trim() || null,
      createdBy: data.createdBy,
      lines: { create: lineRows(data.lines) },
    },
    include: quoteInclude,
  });
  return toQuoteResponse(q, today);
}

export async function lockQuote(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT id FROM orders.quotes WHERE id = ${id}::uuid FOR UPDATE`;
  return tx.quote.findUnique({ where: { id }, include: { lines: { orderBy: [{ position: 'asc' }, { id: 'asc' }] } } });
}

/** Replace a draft's fields and lines in one go (versioned). Returns false on a version conflict. */
export async function updateDraftQuote(
  tx: Prisma.TransactionClient,
  id: string,
  expectedVersion: number,
  data: { customerId?: string; validUntil?: Date; vatRateBp?: number; depositPercent?: number; notes?: string | null; lines?: QuoteLineInput[] }
): Promise<boolean> {
  const result = await tx.quote.updateMany({
    where: { id, version: expectedVersion, status: 'draft' },
    data: {
      version: { increment: 1 },
      ...(data.customerId && { customerId: data.customerId }),
      ...(data.validUntil && { validUntil: data.validUntil }),
      ...(data.vatRateBp !== undefined && { vatRateBp: data.vatRateBp }),
      ...(data.depositPercent !== undefined && { depositPercent: data.depositPercent }),
      ...(data.notes !== undefined && { notes: data.notes?.trim() || null }),
    },
  });
  if (result.count === 0) return false;
  if (data.lines) {
    await tx.quoteLineItem.deleteMany({ where: { quoteId: id } });
    await tx.quoteLineItem.createMany({ data: lineRows(data.lines).map((l) => ({ ...l, quoteId: id })) });
  }
  return true;
}

export const setQuoteStatus = (
  tx: Prisma.TransactionClient,
  id: string,
  data: { status: 'sent' | 'accepted' | 'rejected'; sentAt?: Date; decidedAt?: Date; decidedBy?: string }
) => tx.quote.update({ where: { id }, data: { ...data, version: { increment: 1 } } });
