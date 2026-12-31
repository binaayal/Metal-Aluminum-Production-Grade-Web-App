import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createItem, prisma, resetDatabase, signedIn, startApp, uid } from './helpers.js';

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof signedIn>>;
let staff: Awaited<ReturnType<typeof signedIn>>;
let customerId: string;

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  [owner, staff] = await Promise.all([signedIn(app, 'owner'), signedIn(app, 'staff')]);
  customerId = (await owner.api('POST', '/api/orders/customers', { name: `Site ${uid()}` })).body.id;
});
afterAll(async () => {
  await app.close();
});

async function orderInProduction(itemId: string, quantity: number) {
  const order = (await owner.api('POST', '/api/orders', { customerId, requestedDeliveryDate: '2027-03-01', depositPercent: 0, lineItems: [{ finishedGoodId: itemId, quantity }] })).body;
  return (await owner.api('PATCH', `/api/orders/${order.id}`, { status: 'In Production', version: order.version })).body;
}
const deliver = (order: { id: string; version: number }) => owner.api('POST', `/api/orders/${order.id}/delivery`, { deliveredBy: 'Driver', version: order.version });
const item = async (id: string) => (await owner.api('GET', `/api/inventory/items/${id}`)).body;
const reservations = async (itemId: string) => (await owner.api('GET', `/api/inventory/items/${itemId}/reservations`)).body;

describe('ready, delivery and release (Phase 2 priority 5)', () => {
  it('ships the goods on delivery, using what is held for the order', async () => {
    const fg = await createItem(owner.api, 'finished_good', { stock: 10 });
    const order = await orderInProduction(fg.id, 4);
    await owner.api('POST', `/api/orders/${order.id}/reserve`);
    const fresh = (await owner.api('GET', `/api/orders/${order.id}`)).body;
    expect((await deliver(fresh)).status).toBe(200);
    expect(await item(fg.id)).toMatchObject({ currentStock: 6, reservedStock: 0, availableStock: 6 });
    expect((await reservations(fg.id))[0]).toMatchObject({ status: 'consumed', quantity: 0 });
    const movements = (await owner.api('GET', `/api/inventory/items/${fg.id}/movements`)).body;
    expect((movements.items ?? movements)[0]).toMatchObject({ movementType: 'shipment', quantity: -4, referenceType: 'delivery' });
  });

  it('ships from free stock when nothing was reserved', async () => {
    const fg = await createItem(owner.api, 'finished_good', { stock: 3 });
    const order = await orderInProduction(fg.id, 3);
    expect((await deliver(order)).status).toBe(200);
    expect((await item(fg.id)).currentStock).toBe(0);
  });

  it('refuses delivery when the goods are not in stock, recording nothing', async () => {
    const fg = await createItem(owner.api, 'finished_good', { stock: 2 });
    const order = await orderInProduction(fg.id, 5);
    const res = await deliver(order);
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/Can't record the delivery: 5 × .* needed/);
    const after = (await owner.api('GET', `/api/orders/${order.id}`)).body;
    expect(after).toMatchObject({ status: 'In Production', delivery: null });
    expect((await item(fg.id)).currentStock).toBe(2);
  });

  it('will not ship stock that is held for another order', async () => {
    const fg = await createItem(owner.api, 'finished_good', { stock: 5 });
    const first = await orderInProduction(fg.id, 4);
    await owner.api('POST', `/api/orders/${first.id}/reserve`);
    const second = await orderInProduction(fg.id, 3);
    const res = await deliver(second);
    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain('reserved for other orders');
  });

  it('releases what is held when an order is cancelled', async () => {
    const fg = await createItem(owner.api, 'finished_good', { stock: 5 });
    const order = await orderInProduction(fg.id, 4);
    const s = (await owner.api('POST', `/api/orders/${order.id}/reserve`)).body;
    expect(s.ready).toBe(true);
    const current = (await owner.api('GET', `/api/orders/${order.id}`)).body;
    await owner.api('PATCH', `/api/orders/${order.id}`, { status: 'Cancelled', version: current.version });
    expect(await item(fg.id)).toMatchObject({ reservedStock: 0, availableStock: 5 });
    expect((await reservations(fg.id))[0]).toMatchObject({ status: 'released', closeReason: 'Order cancelled' });
  });

  it('puts the stock back and holds it again when a delivery is undone', async () => {
    const fg = await createItem(owner.api, 'finished_good', { stock: 6 });
    const order = await orderInProduction(fg.id, 4);
    const delivered = (await deliver(order)).body;
    expect((await item(fg.id)).currentStock).toBe(2);
    const undone = (await owner.api('PATCH', `/api/orders/${order.id}`, { status: 'Ready for Delivery', version: delivered.version })).body;
    expect(undone.status).toBe('Ready for Delivery');
    expect(await item(fg.id)).toMatchObject({ currentStock: 6, reservedStock: 4 });
    expect((await owner.api('GET', `/api/orders/${order.id}/stock`)).body.ready).toBe(true);
    // and it can be delivered again
    expect((await deliver(undone)).status).toBe(200);
    expect(await item(fg.id)).toMatchObject({ currentStock: 2, reservedStock: 0 });
  });

  it('does not invent stock when undoing a delivery recorded before deliveries shipped goods', async () => {
    const fg = await createItem(owner.api, 'finished_good', { stock: 1 });
    const order = await orderInProduction(fg.id, 1);
    // A delivery from before this change: the order is Fulfilled, but no shipment left stock
    await prisma.order.update({ where: { id: order.id }, data: { status: 'Fulfilled', fulfilledAt: new Date(), version: { increment: 1 } } });
    await prisma.delivery.create({ data: { orderId: order.id, deliveredOn: new Date('2026-12-01'), deliveredBy: 'Driver', recordedBy: owner.user.id } });
    const legacy = (await owner.api('GET', `/api/orders/${order.id}`)).body;
    const res = await owner.api('PATCH', `/api/orders/${order.id}`, { status: 'Ready for Delivery', version: legacy.version });
    expect(res.status).toBe(200);
    expect(await item(fg.id)).toMatchObject({ currentStock: 1, reservedStock: 0 }); // nothing added back, nothing reserved
  });

  it('releases the materials held for a job when it is completed', async () => {
    const product = await createItem(owner.api, 'finished_good');
    const steel = await createItem(owner.api, 'raw_material', { stock: 100 });
    await owner.api('POST', '/api/production/recipes', { finishedGoodId: product.id, replacesVersion: null, lines: [{ materialId: steel.id, quantityPerUnit: 10 }] });
    const job = (await owner.api('POST', '/api/production/jobs', { description: 'Frames', targetQuantity: 5, finishedGoodId: product.id, targetCompletionDate: '2027-02-01' })).body;
    await owner.api('POST', `/api/production/jobs/${job.id}/reserve-materials`);
    expect((await item(steel.id)).reservedStock).toBe(50);
    await staff.api('POST', `/api/production/jobs/${job.id}/runs`, { quantityProduced: 2, materialsConsumed: [{ itemId: steel.id, quantity: 20 }] });
    expect((await item(steel.id)).reservedStock).toBe(30);
    const current = (await owner.api('GET', `/api/production/jobs/${job.id}`)).body;
    await owner.api('PATCH', `/api/production/jobs/${job.id}`, { status: 'Completed', version: current.version });
    expect(await item(steel.id)).toMatchObject({ reservedStock: 0, availableStock: 80 });
    expect((await reservations(steel.id)).find((r: any) => r.jobId === job.id)).toMatchObject({ status: 'released', closeReason: 'Job completed' });
  });
});
