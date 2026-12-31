import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createItem, prisma, resetDatabase, signedIn, startApp, uid } from './helpers.js';
import { addDays, businessDay } from '../src/lib/dates.js';

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof signedIn>>;
let finance: Awaited<ReturnType<typeof signedIn>>;
let staff: Awaited<ReturnType<typeof signedIn>>;
let viewer: Awaited<ReturnType<typeof signedIn>>;
let supplierId: string;
let cat: { id: string; subId: string };
let sheet: { id: string };
let bolts: { id: string };

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  [owner, finance, staff, viewer] = await Promise.all([signedIn(app, 'owner'), signedIn(app, 'finance'), signedIn(app, 'staff'), signedIn(app, 'viewer')]);
  supplierId = (await owner.api('POST', '/api/finance/suppliers', { name: `Metals PLC ${uid()}` })).body.id;
  const name = `Raw ${uid()}`;
  const cats = (await owner.api('POST', '/api/finance/categories', { name, subcategories: ['aluminium'] })).body;
  const c = cats.find((x: any) => x.name === name);
  cat = { id: c.id, subId: c.subcategories[0].id };
  sheet = await createItem(owner.api, 'raw_material', { name: `Sheet ${uid()}` });
  bolts = await createItem(owner.api, 'raw_material', { name: `Bolts ${uid()}` });
});
afterAll(async () => {
  await app.close();
});

const LINES = () => [
  { itemId: sheet.id, quantity: 12.5, unitPrice: 1_234_00, notes: '1.2 mm' }, // 15,425.00
  { itemId: bolts.id, quantity: 0.3333, unitPrice: 99_99 }, // 33.3267 → 33.33
];
const newOrder = (extra: object = {}) =>
  owner.api('POST', '/api/purchasing/orders', { supplierId, categoryId: cat.id, subcategoryId: cat.subId, expectedDate: addDays(businessDay(), 7), lines: LINES(), ...extra });

describe('purchase orders (Phase 2 priority 3)', () => {
  it('creates a numbered draft with decimal quantities priced exactly, VAT at 15%', async () => {
    const res = await newOrder({ notes: 'Deliver to back gate' });
    expect(res.status).toBe(201);
    const po = res.body;
    expect(po).toMatchObject({ status: 'draft', orderDate: businessDay(), vatRateBp: 1500, billed: 0, paid: 0 });
    expect(po.ref).toMatch(/^PO-\d{4}$/);
    expect(po.lines.map((l: any) => [l.quantity, l.unitPrice, l.lineTotal, l.received, l.outstanding])).toEqual([
      [12.5, 1_234_00, 15_425_00, 0, 12.5],
      [0.3333, 99_99, 33_33, 0, 0.3333],
    ]);
    expect(po.ordered).toEqual({ subtotal: 15_458_33, vat: 2_318_75, total: 17_777_08 });
    expect(po.receivedValue.total).toBe(0);
  });

  it('edits drafts only, with optimistic locking', async () => {
    const po = (await newOrder()).body;
    const edited = await owner.api('PATCH', `/api/purchasing/orders/${po.id}`, { version: po.version, vatRateBp: 0, lines: [{ itemId: sheet.id, quantity: 2, unitPrice: 500_00 }] });
    expect(edited.status).toBe(200);
    expect(edited.body.ordered).toEqual({ subtotal: 1_000_00, vat: 0, total: 1_000_00 });
    expect((await owner.api('PATCH', `/api/purchasing/orders/${po.id}`, { version: po.version, notes: 'stale' })).status).toBe(409);
    const sent = (await owner.api('POST', `/api/purchasing/orders/${po.id}/send`)).body;
    expect(sent).toMatchObject({ status: 'sent', sentByName: owner.user.name });
    expect((await owner.api('PATCH', `/api/purchasing/orders/${po.id}`, { version: sent.version, notes: 'after sending' })).status).toBe(400);
    expect((await owner.api('POST', `/api/purchasing/orders/${po.id}/send`)).status).toBe(409);
  });

  it('cancels while nothing has arrived, and needs a reason', async () => {
    const po = (await newOrder()).body;
    await owner.api('POST', `/api/purchasing/orders/${po.id}/send`);
    expect((await owner.api('POST', `/api/purchasing/orders/${po.id}/cancel`, { reason: '' })).status).toBe(400);
    const cancelled = (await owner.api('POST', `/api/purchasing/orders/${po.id}/cancel`, { reason: 'Supplier out of stock' })).body;
    expect(cancelled).toMatchObject({ status: 'cancelled', closeReason: 'Supplier out of stock', closedByName: owner.user.name });
    expect(cancelled.lines.every((l: any) => l.outstanding === 0)).toBe(true);
    // Closing short needs something received first
    const other = (await newOrder()).body;
    await owner.api('POST', `/api/purchasing/orders/${other.id}/send`);
    expect((await owner.api('POST', `/api/purchasing/orders/${other.id}/close`, { reason: 'No longer needed' })).status).toBe(400);
  });

  it('validates supplier, category, items, quantities and dates', async () => {
    const inactive = (await owner.api('POST', '/api/finance/suppliers', { name: `Gone ${uid()}` })).body;
    await owner.api('PATCH', `/api/finance/suppliers/${inactive.id}`, { active: false });
    expect((await newOrder({ supplierId: inactive.id })).status).toBe(400);
    const otherName = `Other ${uid()}`;
    const otherCats = (await owner.api('POST', '/api/finance/categories', { name: otherName, subcategories: ['misc'] })).body;
    const otherSub = otherCats.find((x: any) => x.name === otherName).subcategories[0].id;
    expect((await newOrder({ subcategoryId: otherSub })).status).toBe(400); // subcategory of a different category
    expect((await newOrder({ lines: [{ itemId: '00000000-0000-0000-0000-000000000000', quantity: 1, unitPrice: 1 }] })).status).toBe(400);
    expect((await newOrder({ lines: [{ itemId: sheet.id, quantity: 1.23456, unitPrice: 1 }] })).status).toBe(400);
    expect((await newOrder({ lines: [{ itemId: sheet.id, quantity: 0, unitPrice: 1 }] })).status).toBe(400);
    expect((await newOrder({ lines: [] })).status).toBe(400);
    expect((await newOrder({ orderDate: addDays(businessDay(), 1) })).status).toBe(400);
    expect((await newOrder({ orderDate: businessDay(), expectedDate: addDays(businessDay(), -1) })).status).toBe(400);
    expect((await owner.api('GET', '/api/purchasing/orders/not-a-uuid')).status).toBe(404);
  });

  it('counts sent, unbilled orders as committed in the budget of the order month', async () => {
    const month = businessDay().slice(0, 7);
    const name = `Budgeted ${uid()}`;
    const cats = (await owner.api('POST', '/api/finance/categories', { name, subcategories: ['main'] })).body;
    const b = cats.find((x: any) => x.name === name);
    await owner.api('PUT', '/api/finance/budgets', { categoryId: b.id, month, amount: 50_000_00 });
    const row = async () => (await owner.api('GET', `/api/finance/budgets?month=${month}`)).body.find((r: any) => r.categoryId === b.id);
    const po = (await newOrder({ categoryId: b.id, subcategoryId: b.subcategories[0].id })).body;
    expect((await row()).committed).toBe(0); // a draft commits nothing
    await owner.api('POST', `/api/purchasing/orders/${po.id}/send`);
    expect((await row()).committed).toBe(17_777_08);
    await owner.api('POST', `/api/purchasing/orders/${po.id}/cancel`, { reason: 'Changed plan' });
    expect((await row()).committed).toBe(0);
  });

  it('lists with status filters; "open" means sent or partly received', async () => {
    const draft = (await newOrder()).body;
    const sent = (await newOrder()).body;
    await owner.api('POST', `/api/purchasing/orders/${sent.id}/send`);
    const open = (await owner.api('GET', '/api/purchasing/orders?status=open&limit=200')).body.items.map((o: any) => o.id);
    expect(open).toContain(sent.id);
    expect(open).not.toContain(draft.id);
    const drafts = (await owner.api('GET', `/api/purchasing/orders?status=draft&supplierId=${supplierId}&limit=200`)).body.items.map((o: any) => o.id);
    expect(drafts).toContain(draft.id);
  });

  it('lets everyone read orders but only the owner place and manage them', async () => {
    const po = (await newOrder()).body;
    expect((await viewer.api('GET', `/api/purchasing/orders/${po.id}`)).status).toBe(200);
    expect((await staff.api('POST', '/api/purchasing/orders', { supplierId, categoryId: cat.id, subcategoryId: cat.subId, lines: LINES() })).status).toBe(403);
    expect((await finance.api('POST', `/api/purchasing/orders/${po.id}/send`)).status).toBe(403);
  });

  it('keeps sent orders and their lines tamper-proof in the database', async () => {
    const po = (await newOrder()).body;
    await owner.api('POST', `/api/purchasing/orders/${po.id}/send`);
    await expect(prisma.purchaseOrderLine.updateMany({ where: { purchaseOrderId: po.id }, data: { unitPrice: 1n } })).rejects.toThrow();
    await expect(prisma.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: po.id } })).rejects.toThrow();
    await expect(prisma.purchaseOrder.delete({ where: { id: po.id } })).rejects.toThrow();
    await expect(prisma.purchaseOrder.update({ where: { id: po.id }, data: { status: 'draft' } })).rejects.toThrow(); // sent_at set: not a draft
  });
});
