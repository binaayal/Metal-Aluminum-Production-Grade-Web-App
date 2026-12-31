import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createItem, prisma, resetDatabase, signedIn, startApp, uid } from './helpers.js';
import { recordMovement, releaseReservations, reserveStock } from '../src/modules/inventory/index.js';

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof signedIn>>;
let staff: Awaited<ReturnType<typeof signedIn>>;
let customerId: string;

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  [owner, staff] = await Promise.all([signedIn(app, 'owner'), signedIn(app, 'staff')]);
  customerId = (await owner.api('POST', '/api/orders/customers', { name: `Reserve Co ${uid()}` })).body.id;
});
afterAll(async () => {
  await app.close();
});

/** A finished good with `stock` on hand and an order line asking for `quantity` of it. */
async function orderFor(itemId: string, quantity: number) {
  const order = (await owner.api('POST', '/api/orders', { customerId, requestedDeliveryDate: '2027-03-01', depositPercent: 0, lineItems: [{ finishedGoodId: itemId, quantity }] })).body;
  return { orderId: order.id as string, orderLineItemId: order.lineItems[0].id as string };
}
const reserve = (itemId: string, quantity: number, target: any, upTo = false) =>
  prisma.$transaction((tx) => reserveStock(tx, { itemId, quantity, target, createdBy: owner.user.id, upTo }));
const item = async (id: string) => (await owner.api('GET', `/api/inventory/items/${id}`)).body;

describe('stock reservations (Phase 2 priority 5)', () => {
  it('holds stock for an order line: available drops, on hand does not', async () => {
    const fg = await createItem(owner.api, 'finished_good', { stock: 10 });
    const target = await orderFor(fg.id, 6);
    expect(await reserve(fg.id, 6, target)).toBe(6);
    expect(await item(fg.id)).toMatchObject({ currentStock: 10, reservedStock: 6, availableStock: 4 });
    // Reserving more on the same line adds to the same reservation
    expect(await reserve(fg.id, 1, target)).toBe(1);
    const list = (await owner.api('GET', `/api/inventory/items/${fg.id}/reservations`)).body;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ quantity: 7, reservedQuantity: 7, status: 'active', orderId: target.orderId });
  });

  it('never lets two orders hold the same stock, even at the same moment', async () => {
    const fg = await createItem(owner.api, 'finished_good', { stock: 10 });
    const [a, b] = [await orderFor(fg.id, 7), await orderFor(fg.id, 7)];
    const results = await Promise.allSettled([reserve(fg.id, 7, a), reserve(fg.id, 7, b)]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((await item(fg.id)).reservedStock).toBe(7);
    // "Up to" holds only what is left
    const c = await orderFor(fg.id, 7);
    expect(await reserve(fg.id, 7, c, true)).toBe(3);
    expect(await reserve(fg.id, 7, await orderFor(fg.id, 7), true)).toBe(0);
    expect(await item(fg.id)).toMatchObject({ reservedStock: 10, availableStock: 0 });
  });

  it('stops stock-outs from taking stock reserved for someone else', async () => {
    const raw = await createItem(owner.api, 'raw_material', { stock: 10 });
    const fg = await createItem(owner.api, 'finished_good', { stock: 10 });
    await reserve(fg.id, 8, await orderFor(fg.id, 8));
    const out = await owner.api('POST', '/api/inventory/movements', { itemId: fg.id, movementType: 'shipment', quantity: -3 });
    expect(out.status).toBe(400);
    expect(out.body.error.message).toContain('8 is reserved');
    expect((await owner.api('POST', '/api/inventory/movements', { itemId: fg.id, movementType: 'shipment', quantity: -2 })).status).toBe(201);
    // Items without reservations behave exactly as before
    expect((await owner.api('POST', '/api/inventory/movements', { itemId: raw.id, movementType: 'consumption', quantity: -10 })).status).toBe(201);
  });

  it('lets a stock-out use its own reservation, which is used up as it goes', async () => {
    const raw = await createItem(owner.api, 'raw_material', { stock: 20 });
    const job = (await owner.api('POST', '/api/production/jobs', { description: 'Uses steel', targetQuantity: 1, targetCompletionDate: '2027-02-01' })).body;
    const other = (await owner.api('POST', '/api/production/jobs', { description: 'Other job', targetQuantity: 1, targetCompletionDate: '2027-02-01' })).body;
    await reserve(raw.id, 12, { jobId: job.id });
    await reserve(raw.id, 8, { jobId: other.id });
    // All 20 are held; the job can still consume its own 12 (and only that)
    await prisma.$transaction((tx) => recordMovement(raw.id, 'consumption', -5, 'test', undefined, owner.user.id, undefined, tx, { jobId: job.id }));
    let mine = (await owner.api('GET', `/api/inventory/items/${raw.id}/reservations`)).body.find((r: any) => r.jobId === job.id);
    expect(mine).toMatchObject({ quantity: 7, status: 'active' });
    await expect(prisma.$transaction((tx) => recordMovement(raw.id, 'consumption', -8, 'test', undefined, owner.user.id, undefined, tx, { jobId: job.id }))).rejects.toThrow(/reserved for other/);
    await prisma.$transaction((tx) => recordMovement(raw.id, 'consumption', -7, 'test', undefined, owner.user.id, undefined, tx, { jobId: job.id }));
    mine = (await owner.api('GET', `/api/inventory/items/${raw.id}/reservations`)).body.find((r: any) => r.jobId === job.id);
    expect(mine).toMatchObject({ quantity: 0, status: 'consumed', closeReason: 'Used' });
    expect(await item(raw.id)).toMatchObject({ currentStock: 8, reservedStock: 8, availableStock: 0 });
  });

  it('releases reservations for an order, or one by hand with a reason (owner only)', async () => {
    const fg = await createItem(owner.api, 'finished_good', { stock: 10 });
    const a = await orderFor(fg.id, 4);
    const b = await orderFor(fg.id, 3);
    await reserve(fg.id, 4, a);
    await reserve(fg.id, 3, b);
    expect(await prisma.$transaction((tx) => releaseReservations(tx, { orderId: a.orderId }, owner.user.id, 'Order cancelled'))).toBe(1);
    expect((await item(fg.id)).reservedStock).toBe(3);
    const rb = (await owner.api('GET', `/api/inventory/items/${fg.id}/reservations`)).body.find((r: any) => r.orderId === b.orderId && r.status === 'active');
    expect((await staff.api('POST', `/api/inventory/reservations/${rb.id}/release`, { reason: 'Need it' })).status).toBe(403);
    expect((await owner.api('POST', `/api/inventory/reservations/${rb.id}/release`, { reason: '' })).status).toBe(400);
    expect((await owner.api('POST', `/api/inventory/reservations/${rb.id}/release`, { reason: 'Customer will collect later' })).status).toBe(204);
    expect((await owner.api('POST', `/api/inventory/reservations/${rb.id}/release`, { reason: 'Again' })).status).toBe(404);
    const released = (await owner.api('GET', `/api/inventory/items/${fg.id}/reservations`)).body.find((r: any) => r.id === rb.id);
    expect(released).toMatchObject({ status: 'released', closeReason: 'Customer will collect later', closedByName: owner.user.name });
    expect(await item(fg.id)).toMatchObject({ reservedStock: 0, availableStock: 10 });
  });

  it('refuses more than is available unless asked for "up to", and keeps closed reservations unchanged', async () => {
    const fg = await createItem(owner.api, 'finished_good', { stock: 2 });
    const t = await orderFor(fg.id, 5);
    await expect(reserve(fg.id, 5, t)).rejects.toThrow(/Only 2/);
    await reserve(fg.id, 2, t);
    const r = await prisma.stockReservation.findFirstOrThrow({ where: { itemId: fg.id } });
    await expect(prisma.stockReservation.delete({ where: { id: r.id } })).rejects.toThrow();
    await prisma.$transaction((tx) => releaseReservations(tx, { id: r.id }, owner.user.id, 'test'));
    await expect(prisma.stockReservation.update({ where: { id: r.id }, data: { quantity: 1, status: 'active', closedAt: null } })).rejects.toThrow();
  });
});
