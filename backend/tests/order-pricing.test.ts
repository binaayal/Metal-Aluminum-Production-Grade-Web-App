import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createItem, key, resetDatabase, signedIn, startApp, uid } from './helpers.js';

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof signedIn>>;
let finance: Awaited<ReturnType<typeof signedIn>>;
let fg: { id: string };
let customerId: string;

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  [owner, finance] = await Promise.all([signedIn(app, 'owner'), signedIn(app, 'finance')]);
  fg = await createItem(owner.api, 'finished_good');
  customerId = (await owner.api('POST', '/api/orders/customers', { name: `Pricing Co ${uid()}` })).body.id;
});
afterAll(async () => {
  await app.close();
});

const newOrder = (extra: object = {}, lines: object[] = [{ finishedGoodId: fg.id, quantity: 3, unitPrice: 1_000_00 }]) =>
  owner.api('POST', '/api/orders', { customerId, requestedDeliveryDate: '2027-03-01', lineItems: lines, ...extra });

describe('order pricing (Phase 2)', () => {
  it('totals line prices with 15% VAT and a 50% deposit by default', async () => {
    const order = (await newOrder({}, [
      { finishedGoodId: fg.id, quantity: 3, unitPrice: 1_000_00 },
      { finishedGoodId: fg.id, quantity: 2, unitPrice: 250_50 },
    ])).body;
    expect(order.lineItems.map((l: any) => l.lineTotal)).toEqual([3_000_00, 501_00]);
    expect(order.pricing).toEqual({ source: 'lines', subtotal: 3_501_00, vatRateBp: 1500, vat: 525_15, total: 4_026_15, depositPercent: 50, depositRequired: 2_013_08 });
  });

  it('allows VAT-exempt sales and no deposit', async () => {
    const order = (await newOrder({ vatRateBp: 0, depositPercent: 0 })).body;
    expect(order.pricing).toMatchObject({ subtotal: 3_000_00, vat: 0, total: 3_000_00, depositRequired: 0 });
  });

  it('reports orders without prices as unpriced, and keeps Phase 1 single prices working', async () => {
    expect((await newOrder({}, [{ finishedGoodId: fg.id, quantity: 1 }])).body.pricing).toMatchObject({ source: 'none', total: null });
    expect((await newOrder({ price: 5_000_00 }, [{ finishedGoodId: fg.id, quantity: 1 }])).body.pricing).toMatchObject({ source: 'legacy', total: 5_000_00, vat: null });
  });

  it('lets the owner price an order later, with optimistic locking', async () => {
    const order = (await newOrder({}, [{ finishedGoodId: fg.id, quantity: 4 }])).body;
    const line = order.lineItems[0];
    const priced = await owner.api('PATCH', `/api/orders/${order.id}/pricing`, { version: order.version, lines: [{ id: line.id, unitPrice: 200_00 }], depositPercent: 30 });
    expect(priced.status).toBe(200);
    expect(priced.body.pricing).toMatchObject({ source: 'lines', subtotal: 800_00, vat: 120_00, total: 920_00, depositPercent: 30, depositRequired: 276_00 });
    expect(priced.body.version).toBe(order.version + 1);
    expect((await owner.api('PATCH', `/api/orders/${order.id}/pricing`, { version: order.version, vatRateBp: 0 })).status).toBe(409);
  });

  it('refuses lines from another order, invalid rates, and non-owners', async () => {
    const a = (await newOrder()).body;
    const b = (await newOrder()).body;
    expect((await owner.api('PATCH', `/api/orders/${a.id}/pricing`, { version: a.version, lines: [{ id: b.lineItems[0].id, unitPrice: 1 }] })).status).toBe(400);
    expect((await owner.api('PATCH', `/api/orders/${a.id}/pricing`, { version: a.version, vatRateBp: 10001 })).status).toBe(400);
    expect((await owner.api('PATCH', `/api/orders/${a.id}/pricing`, { version: a.version, depositPercent: 101 })).status).toBe(400);
    expect((await finance.api('PATCH', `/api/orders/${a.id}/pricing`, { version: a.version, vatRateBp: 0 })).status).toBe(403);
  });

  it('makes customer balances use the VAT-inclusive total', async () => {
    const order = (await newOrder()).body; // 3,000.00 + 450.00 VAT
    const account = (await owner.api('POST', '/api/finance/accounts', { name: `Acct ${uid()}`, type: 'cash', openingBalance: 0, openingDate: '2026-01-01' })).body;
    await finance.api('POST', '/api/finance/income', { amount: 1_000_00, businessDate: '2026-12-01', accountId: account.id, paymentMethod: 'cash', orderId: order.id, idempotencyKey: key() });
    const row = (await finance.api('GET', '/api/finance/owed/customers')).body.customers[0].orders.find((o: any) => o.orderId === order.id);
    expect(row).toMatchObject({ price: 3_450_00, paid: 1_000_00, outstanding: 2_450_00 });
  });
});
