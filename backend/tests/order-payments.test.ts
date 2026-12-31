import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createItem, key, resetDatabase, signedIn, startApp, uid } from './helpers.js';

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
  fg = await createItem(owner.api, 'finished_good');
  customerId = (await owner.api('POST', '/api/orders/customers', { name: `Payer ${uid()}` })).body.id;
  account = (await owner.api('POST', '/api/finance/accounts', { name: `Till ${uid()}`, type: 'cash', openingBalance: 0, openingDate: '2026-01-01' })).body.id;
});
afterAll(async () => {
  await app.close();
});

// 10,000.00 + 15% VAT = 11,500.00; 50% deposit = 5,750.00
const pricedOrder = async (extra: object = {}) =>
  (await owner.api('POST', '/api/orders', { customerId, requestedDeliveryDate: '2027-03-01', lineItems: [{ finishedGoodId: fg.id, quantity: 1, unitPrice: 10_000_00 }], ...extra })).body;
const pay = (orderId: string, amount: number, extra: object = {}) =>
  finance.api('POST', '/api/finance/income', { amount, businessDate: '2026-12-30', accountId: account, paymentMethod: 'cash', orderId, idempotencyKey: key(), ...extra });
const startProduction = (order: { id: string; version: number }) => owner.api('PATCH', `/api/orders/${order.id}`, { status: 'In Production', version: order.version });
const payments = async (orderId: string) => (await finance.api('GET', `/api/finance/orders/${orderId}/payments`)).body;

describe('deposits and order payments (Phase 2)', () => {
  it('blocks production until the deposit is paid', async () => {
    const order = await pricedOrder();
    const blocked = await startProduction(order);
    expect(blocked.status).toBe(400);
    expect(blocked.body.error.message).toContain('ETB 0.00 of ETB 5,750.00');

    await pay(order.id, 5_000_00);
    expect((await startProduction(order)).body.error.message).toContain('ETB 5,000.00 of ETB 5,750.00');

    await pay(order.id, 750_00);
    const started = await startProduction(order);
    expect(started.status).toBe(200);
    expect(started.body.status).toBe('In Production');
  });

  it('lets a 0% deposit start production straight away', async () => {
    const order = await pricedOrder({ depositPercent: 0 });
    expect((await startProduction(order)).status).toBe(200);
  });

  it('asks for prices first when a deposit is due on an unpriced order', async () => {
    const order = (await owner.api('POST', '/api/orders', { customerId, requestedDeliveryDate: '2027-03-01', lineItems: [{ finishedGoodId: fg.id, quantity: 1 }] })).body;
    const res = await startProduction(order);
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/no prices yet/);
  });

  it('labels payments deposit, then balance, and accepts an explicit purpose', async () => {
    const order = await pricedOrder();
    expect((await pay(order.id, 3_000_00)).body.paymentPurpose).toBe('deposit');
    expect((await pay(order.id, 2_750_00)).body.paymentPurpose).toBe('deposit'); // still below 5,750 when recorded
    expect((await pay(order.id, 1_000_00)).body.paymentPurpose).toBe('balance');
    expect((await pay(order.id, 100_00, { paymentPurpose: 'other' })).body.paymentPurpose).toBe('other');
    // Only order payments can carry a purpose
    expect((await finance.api('POST', '/api/finance/income', { amount: 1_00, businessDate: '2026-12-30', accountId: account, paymentMethod: 'cash', paymentPurpose: 'deposit', idempotencyKey: key() })).status).toBe(400);
  });

  it('summarises total, deposit, paid and outstanding, net of reversals', async () => {
    const order = await pricedOrder();
    const first = (await pay(order.id, 6_000_00)).body;
    await pay(order.id, 1_000_00);
    let s = await payments(order.id);
    expect(s).toMatchObject({ paid: 7_000_00, outstanding: 4_500_00, depositRequired: 5_750_00, depositOutstanding: 0, depositCovered: true });
    expect(s.pricing.total).toBe(11_500_00);
    expect(s.payments).toHaveLength(2);

    // Reversing the deposit uncovers it again, and keeps its label
    const reversal = (await owner.api('POST', `/api/finance/entries/${first.id}/reverse`, { reason: 'Cheque bounced', idempotencyKey: key() })).body;
    expect(reversal.paymentPurpose).toBe('deposit');
    s = await payments(order.id);
    expect(s).toMatchObject({ paid: 1_000_00, outstanding: 10_500_00, depositOutstanding: 4_750_00, depositCovered: false });
    expect((await startProduction(order)).status).toBe(400);
  });

  it('shows credit when a customer overpays, and nothing owed on a cancelled order', async () => {
    const order = await pricedOrder({ depositPercent: 0 });
    await pay(order.id, 12_000_00);
    expect((await payments(order.id)).outstanding).toBe(-500_00);
    const cancelled = await pricedOrder();
    await pay(cancelled.id, 1_000_00);
    await owner.api('PATCH', `/api/orders/${cancelled.id}`, { status: 'Cancelled', version: cancelled.version });
    expect((await payments(cancelled.id)).outstanding).toBe(-1_000_00);
  });

  it('restricts the payments summary to finance and the owner', async () => {
    const order = await pricedOrder();
    expect((await staff.api('GET', `/api/finance/orders/${order.id}/payments`)).status).toBe(403);
    expect((await owner.api('GET', `/api/finance/orders/${order.id}/payments`)).status).toBe(200);
    expect((await finance.api('GET', '/api/finance/orders/00000000-0000-0000-0000-000000000000/payments')).status).toBe(404);
  });
});
