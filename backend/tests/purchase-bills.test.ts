import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createItem, key, resetDatabase, signedIn, startApp, uid } from './helpers.js';
import { addDays, businessDay } from '../src/lib/dates.js';

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof signedIn>>;
let finance: Awaited<ReturnType<typeof signedIn>>;
let staff: Awaited<ReturnType<typeof signedIn>>;
let supplierId: string;
let cat: { id: string; subId: string };
let accountId: string;

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  [owner, finance, staff] = await Promise.all([signedIn(app, 'owner'), signedIn(app, 'finance'), signedIn(app, 'staff')]);
  supplierId = (await owner.api('POST', '/api/finance/suppliers', { name: `Metals PLC ${uid()}` })).body.id;
  const name = `Raw ${uid()}`;
  const cats = (await owner.api('POST', '/api/finance/categories', { name, subcategories: ['aluminium'] })).body;
  const c = cats.find((x: any) => x.name === name);
  cat = { id: c.id, subId: c.subcategories[0].id };
  accountId = (await owner.api('POST', '/api/finance/accounts', { name: `Bank ${uid()}`, type: 'bank', openingBalance: 1_000_000_00, openingDate: '2026-01-01' })).body.id;
});
afterAll(async () => {
  await app.close();
});

/** Sent order: 10 kg at 1,000.00 = 10,000.00 + 1,500.00 VAT = 11,500.00 */
async function sentOrder() {
  const item = await createItem(owner.api, 'raw_material');
  const po = (await owner.api('POST', '/api/purchasing/orders', { supplierId, categoryId: cat.id, subcategoryId: cat.subId, lines: [{ itemId: item.id, quantity: 10, unitPrice: 1_000_00 }] })).body;
  await owner.api('POST', `/api/purchasing/orders/${po.id}/send`);
  return po;
}
const receive = (po: any, quantity: number) =>
  staff.api('POST', `/api/purchasing/orders/${po.id}/receipts`, { lines: [{ purchaseOrderLineId: po.lines[0].id, quantity }], idempotencyKey: key() });
const bill = (po: any, extra: object = {}) =>
  finance.api('POST', `/api/purchasing/orders/${po.id}/bills`, { dueDate: addDays(businessDay(), 30), reference: 'INV-77', idempotencyKey: key(), ...extra });
const order = async (po: any) => (await owner.api('GET', `/api/purchasing/orders/${po.id}`)).body;

describe('bill and pay from a purchase order (Phase 2 priority 3)', () => {
  it('bills what has arrived by default, linked to the order, against its category', async () => {
    const po = await sentOrder();
    await receive(po, 4); // 4,000.00 + 600.00 VAT
    const res = await bill(po);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ amount: 4_600_00, supplierId, categoryId: cat.id, subcategoryId: cat.subId, purchaseOrderId: po.id, reference: 'INV-77', status: 'open' });
    expect(res.body.description).toContain(po.ref);
    expect(await order(po)).toMatchObject({ billed: 4_600_00, paid: 0 });
    // Nothing more arrived: no default amount left to bill
    expect((await bill(po)).status).toBe(400);
  });

  it('pays the bill with the existing bill payment, partly then fully', async () => {
    const po = await sentOrder();
    await receive(po, 10);
    const b = (await bill(po)).body;
    expect(b.amount).toBe(11_500_00);
    const pay = (amount: number) =>
      finance.api('POST', `/api/finance/bills/${b.id}/payments`, { amount, businessDate: businessDay(), accountId, paidBy: 'Finance', idempotencyKey: key() });
    expect((await pay(5_000_00)).status).toBe(201);
    expect(await order(po)).toMatchObject({ billed: 11_500_00, paid: 5_000_00 });
    expect((await pay(6_500_00)).status).toBe(201);
    expect(await order(po)).toMatchObject({ paid: 11_500_00 });
    const owed = (await finance.api('GET', '/api/finance/owed/suppliers')).body;
    expect(JSON.stringify(owed)).not.toContain(b.id);
  });

  it('allows billing ahead of delivery up to the order value, never beyond', async () => {
    const po = await sentOrder();
    expect((await bill(po, { amount: 6_000_00 })).status).toBe(201); // advance invoice, nothing received yet
    expect((await bill(po, { amount: 5_500_01 })).body.error.message).toContain('Only ETB 5,500.00');
    expect((await bill(po, { amount: 5_500_00 })).status).toBe(201);
    const o = await order(po);
    expect(o.billed).toBe(11_500_00);
    expect(o.billed).toBeGreaterThan(o.receivedValue.total); // billed beyond what arrived: shown on the order
  });

  it('caps a closed-short order at what arrived, and frees the cap when a bill is voided', async () => {
    const po = await sentOrder();
    await receive(po, 2); // 2,300.00 incl. VAT
    await owner.api('POST', `/api/purchasing/orders/${po.id}/close`, { reason: 'Rest out of stock' });
    expect((await bill(po, { amount: 2_300_01 })).status).toBe(400);
    const b = (await bill(po, { amount: 2_300_00 })).body;
    await finance.api('POST', `/api/finance/bills/${b.id}/void`, { reason: 'Wrong invoice' });
    expect((await order(po)).billed).toBe(0);
    expect((await bill(po, { amount: 2_300_00 })).status).toBe(201);
  });

  it('can not be overbilled by two bills racing', async () => {
    const po = await sentOrder();
    const results = await Promise.all([bill(po, { amount: 8_000_00 }), bill(po, { amount: 8_000_00 })]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
    expect((await order(po)).billed).toBe(8_000_00);
  });

  it('answers a repeated submission with the same bill', async () => {
    const po = await sentOrder();
    const body = { dueDate: addDays(businessDay(), 30), amount: 1_000_00, idempotencyKey: key() };
    const first = await finance.api('POST', `/api/purchasing/orders/${po.id}/bills`, body);
    const again = await finance.api('POST', `/api/purchasing/orders/${po.id}/bills`, body);
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    expect(again.body.id).toBe(first.body.id);
    expect((await order(po)).billed).toBe(1_000_00);
  });

  it('moves the budget commitment from the order to the bill without counting twice', async () => {
    const name = `Budget ${uid()}`;
    const cats = (await owner.api('POST', '/api/finance/categories', { name, subcategories: ['main'] })).body;
    const c = cats.find((x: any) => x.name === name);
    const month = businessDay().slice(0, 7);
    await owner.api('PUT', '/api/finance/budgets', { categoryId: c.id, month, amount: 100_000_00 });
    const item = await createItem(owner.api, 'raw_material');
    const po = (await owner.api('POST', '/api/purchasing/orders', { supplierId, categoryId: c.id, subcategoryId: c.subcategories[0].id, lines: [{ itemId: item.id, quantity: 10, unitPrice: 1_000_00 }] })).body;
    await owner.api('POST', `/api/purchasing/orders/${po.id}/send`);
    const row = async () => (await owner.api('GET', `/api/finance/budgets?month=${month}`)).body.find((r: any) => r.categoryId === c.id);
    expect(await row()).toMatchObject({ spent: 0, committed: 11_500_00 });
    const b = (await bill(po, { amount: 4_600_00 })).body;
    expect(await row()).toMatchObject({ spent: 0, committed: 11_500_00 }); // 6,900 on the order + 4,600 on the bill
    await finance.api('POST', `/api/finance/bills/${b.id}/payments`, { amount: 4_600_00, businessDate: businessDay(), accountId, paidBy: 'Finance', idempotencyKey: key() });
    expect(await row()).toMatchObject({ spent: 4_600_00, committed: 6_900_00 });
  });

  it('refuses drafts and cancelled orders, and anyone but owner and finance', async () => {
    const item = await createItem(owner.api, 'raw_material');
    const draft = (await owner.api('POST', '/api/purchasing/orders', { supplierId, categoryId: cat.id, subcategoryId: cat.subId, lines: [{ itemId: item.id, quantity: 1, unitPrice: 1_00 }] })).body;
    expect((await bill(draft, { amount: 1_00 })).status).toBe(409);
    const po = await sentOrder();
    expect((await staff.api('POST', `/api/purchasing/orders/${po.id}/bills`, { dueDate: addDays(businessDay(), 30), amount: 1_00, idempotencyKey: key() })).status).toBe(403);
    await owner.api('POST', `/api/purchasing/orders/${po.id}/cancel`, { reason: 'Not needed' });
    expect((await bill(po, { amount: 1_00 })).status).toBe(409);
    const listed = (await finance.api('GET', `/api/finance/bills?purchaseOrderId=${po.id}`)).body;
    expect(listed).toEqual([]);
  });
});
