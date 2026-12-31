import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createItem, key, resetDatabase, signedIn, startApp, uid } from './helpers.js';
import { addDays, businessDay } from '../src/lib/dates.js';

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof signedIn>>;
let finance: Awaited<ReturnType<typeof signedIn>>;
let staff: Awaited<ReturnType<typeof signedIn>>;

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  [owner, finance, staff] = await Promise.all([signedIn(app, 'owner'), signedIn(app, 'finance'), signedIn(app, 'staff')]);
});
afterAll(async () => {
  await app.close();
});

const today = async (who = owner) => (await who.api('GET', '/api/reports/today')).body;

describe('today list on the dashboard (finishing F.5)', () => {
  it('lists orders ready to deliver, purchase orders to receive, and jobs short of materials', async () => {
    const customerId = (await owner.api('POST', '/api/orders/customers', { name: `Ready Co ${uid()}` })).body.id;
    const gate = await createItem(owner.api, 'finished_good', { name: `Gate ${uid()}`, stock: 2 });
    const ready = (await owner.api('POST', '/api/orders', { customerId, requestedDeliveryDate: '2027-03-01', depositPercent: 0, lineItems: [{ finishedGoodId: gate.id, quantity: 2 }] })).body;
    const notReady = (await owner.api('POST', '/api/orders', { customerId, requestedDeliveryDate: '2027-03-02', depositPercent: 0, lineItems: [{ finishedGoodId: gate.id, quantity: 5 }] })).body;
    await owner.api('POST', `/api/orders/${ready.id}/reserve`);

    const supplierId = (await owner.api('POST', '/api/finance/suppliers', { name: `Supplier ${uid()}` })).body.id;
    const name = `Raw ${uid()}`;
    const cats = (await owner.api('POST', '/api/finance/categories', { name, subcategories: ['steel'] })).body;
    const cat = cats.find((c: any) => c.name === name);
    const steel = await createItem(owner.api, 'raw_material', { name: `Steel ${uid()}`, stock: 5 });
    const po = (await owner.api('POST', '/api/purchasing/orders', { supplierId, categoryId: cat.id, subcategoryId: cat.subcategories[0].id, expectedDate: addDays(businessDay(), 3), lines: [{ itemId: steel.id, quantity: 10, unitPrice: 100_00 }] })).body;
    await owner.api('POST', `/api/purchasing/orders/${po.id}/send`);

    await owner.api('POST', '/api/production/recipes', { finishedGoodId: gate.id, replacesVersion: null, lines: [{ materialId: steel.id, quantityPerUnit: 4 }] });
    const job = (await owner.api('POST', `/api/orders/${notReady.id}/jobs`, { orderLineItemId: notReady.lineItems[0].id, quantity: 3 })).body.job; // needs 12 steel, 5 in stock

    const t = await today();
    expect(t.readyToDeliver.map((o: any) => o.orderId)).toEqual([ready.id]);
    expect(t.toReceive).toEqual([expect.objectContaining({ id: po.id, ref: po.ref, overdue: false, partlyReceived: false })]);
    expect(t.shortOfMaterials).toEqual([expect.objectContaining({ jobId: job.id, short: [expect.objectContaining({ materialId: steel.id, needed: 12, held: 5, short: 7 })] })]);
  });

  it('adds money items only for the roles allowed to see them', async () => {
    const account = (await owner.api('POST', '/api/finance/accounts', { name: `Cash ${uid()}`, type: 'cash', openingBalance: 1_000_00, openingDate: '2026-01-01' })).body.id;
    const name = `Cat ${uid()}`;
    const cats = (await owner.api('POST', '/api/finance/categories', { name, subcategories: ['misc'] })).body;
    const cat = cats.find((c: any) => c.name === name);
    await staff.api('POST', '/api/finance/expenses', { amount: 50_00, businessDate: businessDay(), accountId: account, categoryId: cat.id, subcategoryId: cat.subcategories[0].id, paidBy: 'Staff', idempotencyKey: key() });
    await owner.api('POST', '/api/finance/expenses', { amount: 20_00, businessDate: businessDay(), reimburse: true, categoryId: cat.id, subcategoryId: cat.subcategories[0].id, paidBy: 'Hana', idempotencyKey: key() });

    const asFinance = await today(finance);
    expect(asFinance.approvalsWaiting).toEqual({ count: 1, amount: 50_00 });
    expect(asFinance.claimsToPay).toEqual({ count: 1, amount: 20_00 });
    expect(asFinance.billsDue).toMatchObject({ overdue: 0, dueSoon: 0 });

    const asStaff = await today(staff);
    expect(asStaff).not.toHaveProperty('approvalsWaiting');
    expect(asStaff).not.toHaveProperty('claimsToPay');
    expect(asStaff).not.toHaveProperty('billsDue');
    expect(asStaff).toHaveProperty('toReceive');
  });
});
