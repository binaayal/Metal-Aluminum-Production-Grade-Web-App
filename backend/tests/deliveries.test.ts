import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createItem, key, prisma, resetDatabase, signedIn, startApp, uid } from './helpers.js';
import { addDays, businessDay } from '../src/lib/dates.js';

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof signedIn>>;
let finance: Awaited<ReturnType<typeof signedIn>>;
let staff: Awaited<ReturnType<typeof signedIn>>;
let fg: { id: string };
let customerId: string;
let account: string;

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  [owner, finance, staff] = await Promise.all([signedIn(app, 'owner'), signedIn(app, 'finance'), signedIn(app, 'staff')]);
  fg = await createItem(owner.api, 'finished_good', { stock: 100 }); // delivery ships from stock (Phase 2 priority 5)
  customerId = (await owner.api('POST', '/api/orders/customers', { name: `Delivery Co ${uid()}` })).body.id;
  account = (await owner.api('POST', '/api/finance/accounts', { name: `Till ${uid()}`, type: 'cash', openingBalance: 0, openingDate: '2026-01-01' })).body.id;
});
afterAll(async () => {
  await app.close();
});

// 10,000.00 + VAT = 11,500.00, 50% deposit (5,750.00) paid, then in production
async function orderInProduction() {
  const order = (await owner.api('POST', '/api/orders', { customerId, requestedDeliveryDate: '2027-03-01', lineItems: [{ finishedGoodId: fg.id, quantity: 1, unitPrice: 10_000_00 }] })).body;
  await finance.api('POST', '/api/finance/income', { amount: 5_750_00, businessDate: '2026-12-30', accountId: account, paymentMethod: 'cash', orderId: order.id, idempotencyKey: key() });
  return (await owner.api('PATCH', `/api/orders/${order.id}`, { status: 'In Production', version: order.version })).body;
}
const deliver = (order: { id: string; version: number }, extra: object = {}, as = owner) =>
  as.api('POST', `/api/orders/${order.id}/delivery`, { deliveredBy: 'Tesfaye (driver)', receivedBy: 'Site manager', version: order.version, ...extra });

describe('deliveries (Phase 2)', () => {
  it('records the delivery and fulfils the order in one step, with the balance still owed', async () => {
    const order = await orderInProduction();
    const res = await deliver(order, { note: 'Left at gate 2' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('Fulfilled');
    expect(res.body.fulfilledAt).not.toBeNull();
    expect(res.body.delivery).toMatchObject({ deliveredOn: businessDay(), deliveredBy: 'Tesfaye (driver)', receivedBy: 'Site manager', note: 'Left at gate 2', recordedByName: owner.user.name });
    expect((await owner.api('GET', `/api/orders/${order.id}`)).body.statusHistory.at(-1)).toMatchObject({ fromStatus: 'In Production', toStatus: 'Fulfilled', changedBy: owner.user.id });

    // Delivered before full payment: the balance is still owed, here and in Money Owed
    const pay = (await finance.api('GET', `/api/finance/orders/${order.id}/payments`)).body;
    expect(pay).toMatchObject({ status: 'Fulfilled', paid: 5_750_00, outstanding: 5_750_00 });
    const owed = (await finance.api('GET', '/api/finance/owed/customers')).body.customers.flatMap((c: any) => c.orders).find((o: any) => o.orderId === order.id);
    expect(owed.outstanding).toBe(5_750_00);
    // and the next payment is labelled as the balance
    const balance = (await finance.api('POST', '/api/finance/income', { amount: 5_750_00, businessDate: businessDay(), accountId: account, paymentMethod: 'cash', orderId: order.id, idempotencyKey: key() })).body;
    expect(balance.paymentPurpose).toBe('balance');
    expect((await finance.api('GET', `/api/finance/orders/${order.id}/payments`)).body.outstanding).toBe(0);
  });

  it('delivers from Ready for Delivery, with a past delivery date', async () => {
    const started = await orderInProduction();
    const ready = (await owner.api('PATCH', `/api/orders/${started.id}`, { status: 'Ready for Delivery', version: started.version })).body;
    const res = await deliver(ready, { deliveredOn: addDays(businessDay(), -2) });
    expect(res.body.delivery.deliveredOn).toBe(addDays(businessDay(), -2));
  });

  it('refuses marking Fulfilled without a delivery', async () => {
    const order = await orderInProduction();
    const res = await owner.api('PATCH', `/api/orders/${order.id}`, { status: 'Fulfilled', version: order.version });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/Record the delivery/);
  });

  it('refuses delivering orders not yet in production, already fulfilled, or cancelled', async () => {
    const received = (await owner.api('POST', '/api/orders', { customerId, requestedDeliveryDate: '2027-03-01', lineItems: [{ finishedGoodId: fg.id, quantity: 1 }], depositPercent: 0 })).body;
    expect((await deliver(received)).status).toBe(400);
    const done = (await deliver(await orderInProduction())).body;
    expect((await deliver(done)).body.error.message).toMatch(/this one is Fulfilled/);
    const cancelled = (await owner.api('PATCH', `/api/orders/${received.id}`, { status: 'Cancelled', version: received.version })).body;
    expect((await deliver(cancelled)).status).toBe(400);
  });

  it('refuses future dates, missing names, stale versions, and makes one delivery under a double submit', async () => {
    const order = await orderInProduction();
    expect((await deliver(order, { deliveredOn: addDays(businessDay(), 1) })).status).toBe(400);
    expect((await deliver(order, { deliveredBy: '  ' })).status).toBe(400);
    expect((await deliver(order, { version: order.version - 1 })).status).toBe(409);
    const results = await Promise.all([deliver(order), deliver(order)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.delivery.count({ where: { orderId: order.id } })).toBe(1);
  });

  it('removes the delivery if the fulfilment is undone, so it can be delivered again', async () => {
    const order = await orderInProduction();
    const delivered = (await deliver(order)).body;
    const undone = (await owner.api('PATCH', `/api/orders/${order.id}`, { status: 'Ready for Delivery', version: delivered.version })).body;
    expect(undone).toMatchObject({ status: 'Ready for Delivery', fulfilledAt: null, delivery: null });
    expect((await deliver(undone, { receivedBy: 'Owner in person' })).body.delivery.receivedBy).toBe('Owner in person');
  });

  it('only the owner records deliveries', async () => {
    const order = await orderInProduction();
    expect((await deliver(order, {}, staff)).status).toBe(403);
    expect((await deliver(order, {}, finance)).status).toBe(403);
  });
});
