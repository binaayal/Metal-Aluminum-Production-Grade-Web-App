import prisma, { Prisma } from '../../lib/prisma.js';
import { fromDb, fromDbDate } from '../../lib/money.js';
import { quantityTimesPrice, scaledQuantity, vatOf } from '../../lib/pricing.js';
import type { Amounts, GoodsReceiptResponse, PurchaseOrderResponse, PurchaseOrderStatus } from './types.js';

type TxClient = Prisma.TransactionClient;

export const orderInclude = {
  supplier: { select: { name: true } },
  category: { select: { name: true } },
  subcategory: { select: { name: true } },
  creator: { select: { name: true } },
  sender: { select: { name: true } },
  closer: { select: { name: true } },
  lines: {
    include: { item: { select: { name: true, unitOfMeasure: true } }, receiptLines: { select: { quantity: true } } },
    orderBy: [{ position: 'asc' as const }, { id: 'asc' as const }],
  },
  receipts: {
    include: {
      receiver: { select: { name: true } },
      lines: { include: { purchaseOrderLine: { include: { item: { select: { name: true, unitOfMeasure: true } } } } } },
    },
    orderBy: { number: 'asc' as const },
  },
} satisfies Prisma.PurchaseOrderInclude;

type OrderRow = Prisma.PurchaseOrderGetPayload<{ include: typeof orderInclude }>;

export const poRef = (n: number) => `PO-${String(n).padStart(4, '0')}`;
export const grnRef = (n: number) => `GRN-${String(n).padStart(4, '0')}`;
const unscale = (q: bigint) => Number(q) / 10000; // exact for 4-decimal quantities in range

const amounts = (subtotal: number, vatRateBp: number): Amounts => {
  const vat = vatOf(subtotal, vatRateBp);
  return { subtotal, vat, total: subtotal + vat };
};

const OPEN: PurchaseOrderStatus[] = ['sent', 'partially_received'];

export function toOrderResponse(o: OrderRow, bills: { billed: number; paid: number } = { billed: 0, paid: 0 }): PurchaseOrderResponse {
  const status = o.status as PurchaseOrderStatus;
  let orderedSubtotal = 0;
  let receivedSubtotal = 0;
  const lines = o.lines.map((l) => {
    const unitPrice = fromDb(l.unitPrice);
    const ordered = scaledQuantity(l.quantity.toString());
    const received = l.receiptLines.reduce((sum, r) => sum + scaledQuantity(r.quantity.toString()), 0n);
    const lineTotal = quantityTimesPrice(l.quantity.toString(), unitPrice);
    orderedSubtotal += lineTotal;
    receivedSubtotal += quantityTimesPrice(unscale(received), unitPrice);
    return {
      id: l.id,
      itemId: l.itemId,
      itemName: l.item.name,
      unitOfMeasure: l.item.unitOfMeasure,
      quantity: unscale(ordered),
      unitPrice,
      lineTotal,
      notes: l.notes,
      received: unscale(received),
      // Only an open order still expects goods
      outstanding: OPEN.includes(status) || status === 'draft' ? unscale(ordered > received ? ordered - received : 0n) : 0,
    };
  });
  const receipts: GoodsReceiptResponse[] = o.receipts.map((r) => ({
    id: r.id,
    number: r.number,
    ref: grnRef(r.number),
    receivedOn: fromDbDate(r.receivedOn),
    deliveredBy: r.deliveredBy,
    deliveryNote: r.deliveryNote,
    notes: r.notes,
    receivedByName: r.receiver.name,
    createdAt: r.createdAt.toISOString(),
    lines: r.lines.map((rl) => ({
      purchaseOrderLineId: rl.purchaseOrderLineId,
      itemName: rl.purchaseOrderLine.item.name,
      unitOfMeasure: rl.purchaseOrderLine.item.unitOfMeasure,
      quantity: Number(rl.quantity.toString()),
      unitPrice: fromDb(rl.unitPrice),
      value: quantityTimesPrice(rl.quantity.toString(), fromDb(rl.unitPrice)),
    })),
  }));
  return {
    id: o.id,
    number: o.number,
    ref: poRef(o.number),
    supplierId: o.supplierId,
    supplierName: o.supplier.name,
    categoryId: o.categoryId,
    categoryName: o.category.name,
    subcategoryId: o.subcategoryId,
    subcategoryName: o.subcategory.name,
    status,
    orderDate: fromDbDate(o.orderDate),
    expectedDate: o.expectedDate ? fromDbDate(o.expectedDate) : null,
    vatRateBp: o.vatRateBp,
    notes: o.notes,
    version: o.version,
    lines,
    ordered: amounts(orderedSubtotal, o.vatRateBp),
    receivedValue: amounts(receivedSubtotal, o.vatRateBp),
    billed: bills.billed,
    paid: bills.paid,
    createdByName: o.creator.name,
    createdAt: o.createdAt.toISOString(),
    sentAt: o.sentAt?.toISOString() ?? null,
    sentByName: o.sender?.name ?? null,
    closedAt: o.closedAt?.toISOString() ?? null,
    closedByName: o.closer?.name ?? null,
    closeReason: o.closeReason,
    receipts,
  };
}

export async function findOrders(where: Prisma.PurchaseOrderWhereInput, limit: number, offset: number) {
  const [rows, total] = await Promise.all([
    prisma.purchaseOrder.findMany({ where, include: orderInclude, orderBy: { number: 'desc' }, take: limit, skip: offset }),
    prisma.purchaseOrder.count({ where }),
  ]);
  return { rows, total };
}

export const findOrderRow = (client: TxClient | typeof prisma, id: string) => client.purchaseOrder.findUnique({ where: { id }, include: orderInclude });

/** Orders whose value counts against a month's budget: sent onwards, dated that month. */
export const findCommittingOrders = (start: Date, next: Date, categoryId?: string) =>
  prisma.purchaseOrder.findMany({
    where: { status: { in: ['sent', 'partially_received', 'received', 'closed'] }, orderDate: { gte: start, lt: next }, ...(categoryId && { categoryId }) },
    include: orderInclude,
  });

export async function lockOrder(tx: TxClient, id: string) {
  await tx.$queryRaw`SELECT id FROM purchasing.purchase_orders WHERE id = ${id}::uuid FOR UPDATE`;
  return tx.purchaseOrder.findUnique({ where: { id }, select: { id: true, status: true, version: true } });
}

type LineInput = { itemId: string; quantity: number; unitPrice: number; notes?: string };
const lineRows = (lines: LineInput[]) =>
  lines.map((l, position) => ({ position, itemId: l.itemId, quantity: new Prisma.Decimal(l.quantity.toFixed(4)), unitPrice: BigInt(l.unitPrice), notes: l.notes?.trim() || null }));

export const createOrder = (data: {
  supplierId: string;
  categoryId: string;
  subcategoryId: string;
  orderDate: Date;
  expectedDate: Date | null;
  vatRateBp: number;
  notes: string | null;
  lines: LineInput[];
  createdBy: string;
}) =>
  prisma.purchaseOrder.create({
    data: { ...data, lines: { create: lineRows(data.lines) } },
    include: orderInclude,
  });

/** Replace a draft's fields and lines (versioned). False on a version conflict or if it isn't a draft. */
export async function updateDraft(
  tx: TxClient,
  id: string,
  expectedVersion: number,
  data: Partial<{ supplierId: string; categoryId: string; subcategoryId: string; orderDate: Date; expectedDate: Date | null; vatRateBp: number; notes: string | null }> & { lines?: LineInput[] }
): Promise<boolean> {
  const { lines, ...fields } = data;
  const result = await tx.purchaseOrder.updateMany({ where: { id, version: expectedVersion, status: 'draft' }, data: { ...fields, version: { increment: 1 } } });
  if (result.count === 0) return false;
  if (lines) {
    await tx.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: id } });
    await tx.purchaseOrderLine.createMany({ data: lineRows(lines).map((l) => ({ ...l, purchaseOrderId: id })) });
  }
  return true;
}

export const setStatus = (
  tx: TxClient,
  id: string,
  data: { status: PurchaseOrderStatus; sentAt?: Date; sentBy?: string; closedAt?: Date; closedBy?: string; closeReason?: string }
) => tx.purchaseOrder.update({ where: { id }, data: { ...data, version: { increment: 1 } } });

// ── Goods received ──────────────────────────────────────

export const findReceiptByKey = (idempotencyKey: string) =>
  prisma.goodsReceipt.findUnique({ where: { idempotencyKey }, select: { id: true, purchaseOrderId: true, receivedBy: true } });

/** The order's lines with what has arrived so far, as exact scaled quantities. */
export async function linesWithReceived(tx: TxClient, orderId: string) {
  const lines = await tx.purchaseOrderLine.findMany({
    where: { purchaseOrderId: orderId },
    include: { item: { select: { name: true } }, receiptLines: { select: { quantity: true } } },
    orderBy: [{ position: 'asc' }, { id: 'asc' }],
  });
  return lines.map((l) => ({
    id: l.id,
    itemId: l.itemId,
    itemName: l.item.name,
    unitPrice: l.unitPrice,
    ordered: scaledQuantity(l.quantity.toString()),
    received: l.receiptLines.reduce((sum, r) => sum + scaledQuantity(r.quantity.toString()), 0n),
  }));
}

export const createReceipt = (
  tx: TxClient,
  data: { purchaseOrderId: string; receivedOn: Date; deliveredBy: string | null; deliveryNote: string | null; notes: string | null; receivedBy: string; idempotencyKey: string }
) => tx.goodsReceipt.create({ data });

export const createReceiptLine = (
  tx: TxClient,
  data: { goodsReceiptId: string; purchaseOrderLineId: string; quantity: number; unitPrice: bigint; stockMovementId: string }
) => tx.goodsReceiptLine.create({ data: { ...data, quantity: new Prisma.Decimal(data.quantity.toFixed(4)) } });

/**
 * Serialize billing of one order. NO KEY UPDATE (not UPDATE): the new bill's foreign key
 * to this order takes a KEY SHARE lock, which this must not block.
 */
export async function lockOrderForBilling(tx: TxClient, id: string) {
  await tx.$queryRaw`SELECT id FROM purchasing.purchase_orders WHERE id = ${id}::uuid FOR NO KEY UPDATE`;
}

/** Per item: weighted average unit price (santim, excl. VAT, 4 decimals) over every goods received line. */
export async function averagePurchaseCosts(itemIds: string[]) {
  if (itemIds.length === 0) return new Map<string, { unitCost: string; quantity: string }>();
  const rows = await prisma.$queryRaw<Array<{ item_id: string; unit_cost: string; quantity: string }>>`
    SELECT pol.item_id,
           ROUND(SUM(grl.quantity * grl.unit_price) / SUM(grl.quantity), 4)::text AS unit_cost,
           SUM(grl.quantity)::text AS quantity
    FROM purchasing.goods_receipt_lines grl
    JOIN purchasing.purchase_order_lines pol ON pol.id = grl.purchase_order_line_id
    WHERE pol.item_id = ANY(${itemIds}::uuid[])
    GROUP BY pol.item_id`;
  return new Map(rows.map((r) => [r.item_id, { unitCost: r.unit_cost, quantity: r.quantity }]));
}
