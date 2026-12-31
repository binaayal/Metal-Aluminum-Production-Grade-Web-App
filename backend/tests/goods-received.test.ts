import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createItem, key, prisma, resetDatabase, signedIn, startApp, uid } from './helpers.js';
import { addDays, businessDay } from '../src/lib/dates.js';

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof signedIn>>;
let finance: Awaited<ReturnType<typeof signedIn>>;
let staff: Awaited<ReturnType<typeof signedIn>>;
let supplierId: string;
let cat: { id: string; subId: string };

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  [owner, finance, staff] = await Promise.all([signedIn(app, 'owner'), signedIn(app, 'finance'), signedIn(app, 'staff')]);
  supplierId = (await owner.api('POST', '/api/finance/suppliers', { name: `Metals PLC ${uid()}` })).body.id;
  const name = `Raw ${uid()}`;
  const cats = (await owner.api('POST', '/api/finance/categories', { name, subcategories: ['aluminium'] })).body;
  const c = cats.find((x: any) => x.name === name);
  cat = { id: c.id, subId: c.subcategories[0].id };
});
afterAll(async () => {
  await app.close();
});

/** A sent order for 10 kg of sheet and 4.5 kg of rod. */
async function sentOrder() {
  const sheet = await createItem(owner.api, 'raw_material', { name: `Sheet ${uid()}` });
  const rod = await createItem(owner.api, 'raw_material', { name: `Rod ${uid()}` });
  const po = (await owner.api('POST', '/api/purchasing/orders', {
    supplierId, categoryId: cat.id, subcategoryId: cat.subId,
    lines: [{ itemId: sheet.id, quantity: 10, unitPrice: 300_00 }, { itemId: rod.id, quantity: 4.5, unitPrice: 120_00 }],
  })).body;
  await owner.api('POST', `/api/purchasing/orders/${po.id}/send`);
  return { po, sheet, rod, sheetLine: po.lines[0].id, rodLine: po.lines[1].id };
}
const receive = (who: typeof owner, orderId: string, lines: Array<{ purchaseOrderLineId: string; quantity: number }>, extra: object = {}) =>
  who.api('POST', `/api/purchasing/orders/${orderId}/receipts`, { lines, deliveredBy: 'Truck 3-12345', deliveryNote: 'DN-881', idempotencyKey: key(), ...extra });
const stockOf = async (itemId: string) => (await owner.api('GET', `/api/inventory/items/${itemId}`)).body.currentStock;

describe('goods received (Phase 2 priority 3)', () => {
  it('receives a partial delivery: stock goes up, the order is partly received', async () => {
    const { po, sheet, sheetLine } = await sentOrder();
    const res = await receive(staff, po.id, [{ purchaseOrderLineId: sheetLine, quantity: 6.25 }]);
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('partially_received');
    expect(res.body.lines[0]).toMatchObject({ received: 6.25, outstanding: 3.75 });
    expect(res.body.receivedValue).toEqual({ subtotal: 1_875_00, vat: 281_25, total: 2_156_25 });
    expect(await stockOf(sheet.id)).toBe(6.25);
    const grn = res.body.receipts[0];
    expect(grn).toMatchObject({ deliveredBy: 'Truck 3-12345', deliveryNote: 'DN-881', receivedOn: businessDay(), receivedByName: staff.user.name });
    expect(grn.ref).toMatch(/^GRN-\d{4}$/);
    expect(grn.lines[0]).toMatchObject({ quantity: 6.25, unitPrice: 300_00, value: 1_875_00 });

    // The stock movement points back at the goods received note
    const movements = (await owner.api('GET', `/api/inventory/items/${sheet.id}/movements`)).body;
    const m = (movements.items ?? movements)[0];
    expect(m).toMatchObject({ movementType: 'receipt', quantity: 6.25, referenceType: 'goods_receipt', referenceId: grn.id });
    expect(m.notes).toContain(po.ref);
  });

  it('completes the order when everything has arrived, then expects nothing more', async () => {
    const { po, sheetLine, rodLine } = await sentOrder();
    await receive(owner, po.id, [{ purchaseOrderLineId: sheetLine, quantity: 4 }]);
    const done = (await receive(owner, po.id, [{ purchaseOrderLineId: sheetLine, quantity: 6 }, { purchaseOrderLineId: rodLine, quantity: 4.5 }])).body;
    expect(done.status).toBe('received');
    expect(done.receipts).toHaveLength(2);
    expect(done.lines.every((l: any) => l.outstanding === 0)).toBe(true);
    expect(done.receivedValue.total).toBe(done.ordered.total);
    expect((await receive(owner, po.id, [{ purchaseOrderLineId: rodLine, quantity: 0.0001 }])).status).toBe(409);
  });

  it('refuses more than is still outstanding, leaving stock unchanged', async () => {
    const { po, sheet, sheetLine, rodLine } = await sentOrder();
    await receive(owner, po.id, [{ purchaseOrderLineId: sheetLine, quantity: 9 }]);
    const res = await receive(owner, po.id, [{ purchaseOrderLineId: rodLine, quantity: 1 }, { purchaseOrderLineId: sheetLine, quantity: 1.0001 }]);
    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain('Only 1 of');
    expect(await stockOf(sheet.id)).toBe(9); // the whole delivery was refused, rod included
  });

  it('records a delivery once when the same submission arrives twice', async () => {
    const { po, sheet, sheetLine } = await sentOrder();
    const body = { lines: [{ purchaseOrderLineId: sheetLine, quantity: 2 }], idempotencyKey: key() };
    const [a, b] = await Promise.all([
      owner.api('POST', `/api/purchasing/orders/${po.id}/receipts`, body),
      owner.api('POST', `/api/purchasing/orders/${po.id}/receipts`, body),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(await stockOf(sheet.id)).toBe(2);
    const again = await owner.api('POST', `/api/purchasing/orders/${po.id}/receipts`, body);
    expect(again.status).toBe(200);
    expect(again.body.receipts).toHaveLength(1);
  });

  it('two different deliveries racing cannot over-receive', async () => {
    const { po, sheet, sheetLine } = await sentOrder();
    const results = await Promise.all([0, 1].map(() => receive(owner, po.id, [{ purchaseOrderLineId: sheetLine, quantity: 7 }])));
    expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
    expect(await stockOf(sheet.id)).toBe(7);
  });

  it('refuses drafts, cancelled orders, lines from other orders, duplicates and bad dates', async () => {
    const draft = (await owner.api('POST', '/api/purchasing/orders', {
      supplierId, categoryId: cat.id, subcategoryId: cat.subId, lines: [{ itemId: (await createItem(owner.api, 'raw_material')).id, quantity: 1, unitPrice: 1 }],
    })).body;
    expect((await receive(owner, draft.id, [{ purchaseOrderLineId: draft.lines[0].id, quantity: 1 }])).status).toBe(409);
    const a = await sentOrder();
    const b = await sentOrder();
    expect((await receive(owner, a.po.id, [{ purchaseOrderLineId: b.sheetLine, quantity: 1 }])).status).toBe(400);
    expect((await receive(owner, a.po.id, [{ purchaseOrderLineId: a.sheetLine, quantity: 1 }, { purchaseOrderLineId: a.sheetLine, quantity: 1 }])).status).toBe(400);
    expect((await receive(owner, a.po.id, [{ purchaseOrderLineId: a.sheetLine, quantity: 1 }], { receivedOn: addDays(businessDay(), 1) })).status).toBe(400);
    expect((await receive(owner, a.po.id, [{ purchaseOrderLineId: a.sheetLine, quantity: 1 }], { receivedOn: addDays(businessDay(), -1) })).status).toBe(400); // before the order
    await owner.api('POST', `/api/purchasing/orders/${b.po.id}/cancel`, { reason: 'Not needed' });
    expect((await receive(owner, b.po.id, [{ purchaseOrderLineId: b.sheetLine, quantity: 1 }])).status).toBe(409);
  });

  it('closes short after a partial delivery; the budget then only expects what arrived', async () => {
    const { po, sheetLine } = await sentOrder();
    await receive(owner, po.id, [{ purchaseOrderLineId: sheetLine, quantity: 5 }]);
    const closed = (await owner.api('POST', `/api/purchasing/orders/${po.id}/close`, { reason: 'Supplier ran out' })).body;
    expect(closed).toMatchObject({ status: 'closed', closeReason: 'Supplier ran out' });
    expect(closed.lines.every((l: any) => l.outstanding === 0)).toBe(true);
    expect((await receive(owner, po.id, [{ purchaseOrderLineId: sheetLine, quantity: 1 }])).status).toBe(409);
    const month = businessDay().slice(0, 7);
    const row = (await owner.api('GET', `/api/finance/budgets?month=${month}`)).body.find((r: any) => r.categoryId === cat.id);
    expect(row.committed).toBeGreaterThan(0);
  });

  it('lets owner and staff receive, not finance; goods received records are write-once', async () => {
    const { po, sheetLine } = await sentOrder();
    expect((await receive(finance, po.id, [{ purchaseOrderLineId: sheetLine, quantity: 1 }])).status).toBe(403);
    const got = (await receive(staff, po.id, [{ purchaseOrderLineId: sheetLine, quantity: 1 }])).body;
    const grnId = got.receipts[0].id;
    await expect(prisma.goodsReceipt.update({ where: { id: grnId }, data: { deliveryNote: 'edited' } })).rejects.toThrow();
    await expect(prisma.goodsReceiptLine.deleteMany({ where: { goodsReceiptId: grnId } })).rejects.toThrow();
  });
});
