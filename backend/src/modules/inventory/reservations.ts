// Stock reservations — part of the inventory module. Available = on hand − active
// reservations. Every change happens under the item's row lock (lockItem), the same lock
// stock movements take, so reservations and movements on an item are serialized.
import prisma, { Prisma } from '../../lib/prisma.js';
import { NotFoundError, ValidationError } from '../../lib/errors.js';
import { scaledQuantity } from '../../lib/pricing.js';
import * as repo from './repository.js';
import { t } from '../../i18n/index.js';

type TxClient = Prisma.TransactionClient;
export type ReservationTarget = { orderId: string; orderLineItemId: string } | { jobId: string };

const toNumber = (scaled: bigint) => Number(scaled) / 10000;
const decimal = (scaled: bigint) => new Prisma.Decimal(toNumber(scaled).toFixed(4));
const isLine = (target: ReservationTarget): target is { orderId: string; orderLineItemId: string } => 'orderLineItemId' in target;

/** Active reserved quantity per item, exact (scaled by 10,000). */
export async function reservedByItem(itemIds: string[], client: TxClient | typeof prisma = prisma): Promise<Map<string, bigint>> {
  if (itemIds.length === 0) return new Map();
  const rows = await client.stockReservation.groupBy({ by: ['itemId'], where: { itemId: { in: itemIds }, status: 'active' }, _sum: { quantity: true } });
  return new Map(rows.map((r) => [r.itemId, scaledQuantity(r._sum.quantity?.toString() ?? '0')]));
}

/** On hand, reserved and available per item. */
export async function availability(itemIds: string[], client: TxClient | typeof prisma = prisma) {
  const [onHand, reserved] = await Promise.all([
    client.stockMovement.groupBy({ by: ['itemId'], where: { itemId: { in: itemIds } }, _sum: { quantity: true } }),
    reservedByItem(itemIds, client),
  ]);
  const hand = new Map(onHand.map((r) => [r.itemId, scaledQuantity(r._sum.quantity?.toString() ?? '0')]));
  return new Map(
    itemIds.map((id) => {
      const h = hand.get(id) ?? 0n;
      const r = reserved.get(id) ?? 0n;
      return [id, { onHand: toNumber(h), reserved: toNumber(r), available: toNumber(h - r) }];
    })
  );
}

const activeFor = (tx: TxClient, itemId: string, target: ReservationTarget) =>
  tx.stockReservation.findFirst({
    where: { itemId, status: 'active', ...(isLine(target) ? { orderLineItemId: target.orderLineItemId } : { jobId: target.jobId }) },
  });

/**
 * Hold stock for an order line or a job. With `upTo`, holds as much as is available (up
 * to the quantity) and returns what it held; without, it holds all of it or refuses.
 */
export async function reserve(
  tx: TxClient,
  data: { itemId: string; quantity: number; target: ReservationTarget; createdBy: string; upTo?: boolean }
): Promise<number> {
  const item = await repo.lockItem(tx, data.itemId);
  if (!item) throw new NotFoundError('InventoryItem', data.itemId);
  const onHand = scaledQuantity(await repo.computeCurrentStock(data.itemId, tx));
  const reserved = (await reservedByItem([data.itemId], tx)).get(data.itemId) ?? 0n;
  const available = onHand - reserved;
  const wanted = scaledQuantity(data.quantity);
  const take = data.upTo ? (wanted < available ? wanted : available) : wanted;
  if (!data.upTo && wanted > available) {
    throw new ValidationError(t('inv.onlyAvailableToReserve', { quantity: toNumber(available > 0n ? available : 0n), unit: item.unitOfMeasure, item: item.name }), {
      quantity: t('field.moreThanAvailable'),
    });
  }
  if (take <= 0n) return 0;

  const existing = await activeFor(tx, data.itemId, data.target);
  if (existing) {
    await tx.stockReservation.update({
      where: { id: existing.id },
      data: {
        quantity: decimal(scaledQuantity(existing.quantity.toString()) + take),
        reservedQuantity: decimal(scaledQuantity(existing.reservedQuantity.toString()) + take),
      },
    });
  } else {
    await tx.stockReservation.create({
      data: { itemId: data.itemId, quantity: decimal(take), reservedQuantity: decimal(take), createdBy: data.createdBy, ...data.target },
    });
  }
  return toNumber(take);
}

/**
 * Let go of active reservations (by id, for an order, or for a job). Returns how many.
 * Reasons the system gives ('Used', 'Delivered', 'Order cancelled', 'Job completed',
 * 'Job cancelled') are stored in English and translated on screen, so every viewer sees
 * them in their own language; a reason someone types is stored as typed.
 */
export async function release(
  tx: TxClient,
  filter: { id?: string; orderId?: string; jobId?: string },
  actorId: string,
  reason: string
): Promise<number> {
  const where: Prisma.StockReservationWhereInput = { status: 'active', ...filter };
  const rows = await tx.stockReservation.findMany({ where, select: { id: true, itemId: true }, orderBy: { itemId: 'asc' } });
  for (const r of rows) {
    await repo.lockItem(tx, r.itemId); // same lock order as movements
    await tx.stockReservation.update({ where: { id: r.id }, data: { quantity: 0, status: 'released', closedAt: new Date(), closedBy: actorId, closeReason: reason } });
  }
  return rows.length;
}

/**
 * For a stock-out movement (already holding the item lock): how much of `quantity` is
 * covered, and whether the rest fits in free stock. Stock reserved for someone else can't
 * be taken; the caller's own reservation (if `own` is given) can.
 */
export async function checkStockOut(tx: TxClient, item: { id: string; name: string; unitOfMeasure: string }, quantity: number, own?: ReservationTarget) {
  const onHand = scaledQuantity(await repo.computeCurrentStock(item.id, tx));
  const reserved = (await reservedByItem([item.id], tx)).get(item.id) ?? 0n;
  const mine = own ? await activeFor(tx, item.id, own) : null;
  const ownHeld = mine ? scaledQuantity(mine.quantity.toString()) : 0n;
  const usable = onHand - (reserved - ownHeld);
  const needed = scaledQuantity(Math.abs(quantity));
  if (needed > usable) {
    const heldForOthers = reserved - ownHeld;
    throw new ValidationError(
      heldForOthers > 0n
        ? t('inv.reservedForOthers', { usable: toNumber(usable > 0n ? usable : 0n), unit: item.unitOfMeasure, item: item.name, held: toNumber(heldForOthers) })
        : t('inv.insufficientStock', { item: item.name, onHand: toNumber(onHand), unit: item.unitOfMeasure, needed: toNumber(needed) }),
      { quantity: t('field.onlyAvailable', { quantity: toNumber(usable > 0n ? usable : 0n), unit: item.unitOfMeasure }) }
    );
  }
  return { reservation: mine, use: mine ? (needed < ownHeld ? needed : ownHeld) : 0n };
}

/** After a stock-out: reduce the caller's own reservation by what it used; closed when empty. */
export async function consume(tx: TxClient, reservation: { id: string; quantity: Prisma.Decimal }, used: bigint) {
  if (used <= 0n) return;
  const left = scaledQuantity(reservation.quantity.toString()) - used;
  await tx.stockReservation.update({
    where: { id: reservation.id },
    data: left > 0n ? { quantity: decimal(left) } : { quantity: 0, status: 'consumed', closedAt: new Date(), closeReason: 'Used' },
  });
}

/** What is held right now for an order (per order line) or a job (per item). */
export async function heldFor(filter: { orderId: string } | { jobId: string }, client: TxClient | typeof prisma = prisma): Promise<Map<string, number>> {
  const rows = await client.stockReservation.findMany({ where: { status: 'active', ...filter }, select: { orderLineItemId: true, itemId: true, quantity: true } });
  const key = (r: (typeof rows)[number]) => ('orderId' in filter ? r.orderLineItemId! : r.itemId);
  const totals = new Map<string, bigint>();
  for (const r of rows) totals.set(key(r), (totals.get(key(r)) ?? 0n) + scaledQuantity(r.quantity.toString()));
  return new Map([...totals].map(([k, v]) => [k, toNumber(v)]));
}

/** Reservations on an item (active first), for the item page. */
export async function listForItem(itemId: string) {
  const rows = await prisma.stockReservation.findMany({
    where: { itemId },
    include: {
      order: { select: { id: true, customer: { select: { name: true } } } },
      job: { select: { id: true, description: true } },
      creator: { select: { name: true } },
      closer: { select: { name: true } },
    },
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    take: 100,
  });
  return rows.map(toReservationResponse);
}

export function toReservationResponse(r: Prisma.StockReservationGetPayload<{ include: { order: { select: { id: true; customer: { select: { name: true } } } }; job: { select: { id: true; description: true } }; creator: { select: { name: true } }; closer: { select: { name: true } } } }>) {
  return {
    id: r.id,
    itemId: r.itemId,
    quantity: Number(r.quantity.toString()),
    reservedQuantity: Number(r.reservedQuantity.toString()),
    status: r.status,
    orderId: r.orderId,
    orderLineItemId: r.orderLineItemId,
    customerName: r.order?.customer.name ?? null,
    jobId: r.jobId,
    jobDescription: r.job?.description ?? null,
    createdByName: r.creator.name,
    createdAt: r.createdAt.toISOString(),
    closedAt: r.closedAt?.toISOString() ?? null,
    closedByName: r.closer?.name ?? null,
    closeReason: r.closeReason,
  };
}
