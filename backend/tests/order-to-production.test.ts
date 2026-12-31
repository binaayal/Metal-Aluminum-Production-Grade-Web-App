import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createItem, resetDatabase, signedIn, startApp, uid } from './helpers.js';

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof signedIn>>;
let staff: Awaited<ReturnType<typeof signedIn>>;
let customerId: string;

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  [owner, staff] = await Promise.all([signedIn(app, 'owner'), signedIn(app, 'staff')]);
  customerId = (await owner.api('POST', '/api/orders/customers', { name: `Builder ${uid()}` })).body.id;
});
afterAll(async () => {
  await app.close();
});

/** A window product with 3 in stock, a recipe (2 m profile + 5% scrap, 1.5 m² glass), 50 m profile and 4 m² glass in stock. */
async function setup() {
  const windowItem = await createItem(owner.api, 'finished_good', { name: `Window ${uid()}`, stock: 3 });
  const profile = await createItem(owner.api, 'raw_material', { name: `Profile ${uid()}`, stock: 50 });
  const glass = await createItem(owner.api, 'raw_material', { name: `Glass ${uid()}`, stock: 4 });
  await owner.api('POST', '/api/production/recipes', {
    finishedGoodId: windowItem.id, replacesVersion: null,
    lines: [{ materialId: profile.id, quantityPerUnit: 2, scrapBp: 500 }, { materialId: glass.id, quantityPerUnit: 1.5 }],
  });
  return { windowItem, profile, glass };
}
const newOrder = async (itemId: string, quantity: number) =>
  (await owner.api('POST', '/api/orders', { customerId, requestedDeliveryDate: '2027-03-01', depositPercent: 0, lineItems: [{ finishedGoodId: itemId, quantity }] })).body;
const stock = async (orderId: string) => (await owner.api('GET', `/api/orders/${orderId}/stock`)).body;
const item = async (id: string) => (await owner.api('GET', `/api/inventory/items/${id}`)).body;

describe('order to production (Phase 2 priority 5)', () => {
  it('checks stock per line: held, reservable now, and the shortfall', async () => {
    const { windowItem } = await setup();
    const order = await newOrder(windowItem.id, 5);
    const s = await stock(order.id);
    expect(s.ready).toBe(false);
    expect(s.lines[0]).toMatchObject({ ordered: 5, reserved: 0, stillNeeded: 5, onHand: 3, availableNow: 3, reservableNow: 3, shortfall: 2, inProduction: 0, toMake: 2 });
  });

  it('reserves what is available, first come first served', async () => {
    const { windowItem } = await setup();
    const first = await newOrder(windowItem.id, 2);
    const second = await newOrder(windowItem.id, 2);
    expect((await owner.api('POST', `/api/orders/${first.id}/reserve`)).body).toMatchObject({ ready: true });
    const s2 = (await owner.api('POST', `/api/orders/${second.id}/reserve`)).body;
    expect(s2.lines[0]).toMatchObject({ reserved: 1, stillNeeded: 1, reservableNow: 0, shortfall: 1 });
    expect(s2.ready).toBe(false);
    expect(await item(windowItem.id)).toMatchObject({ currentStock: 3, reservedStock: 3, availableStock: 0 });
    // Reserving again changes nothing
    expect((await owner.api('POST', `/api/orders/${first.id}/reserve`)).body.lines[0].reserved).toBe(2);
  });

  it('creates a job for the shortfall that follows the recipe and holds its materials', async () => {
    const { windowItem, profile, glass } = await setup();
    const order = await newOrder(windowItem.id, 5);
    await owner.api('POST', `/api/orders/${order.id}/reserve`); // holds 3, 2 short
    const res = await owner.api('POST', `/api/orders/${order.id}/jobs`, { orderLineItemId: order.lineItems[0].id });
    expect(res.status).toBe(201);
    expect(res.body.job).toMatchObject({ targetQuantity: 2, orderId: order.id, finishedGoodId: windowItem.id, recipeVersion: 1, targetCompletionDate: '2027-03-01' });
    // 2 windows: profile 2.1 × 2 = 4.2 m, glass 1.5 × 2 = 3 m²
    expect(res.body.materials.materials.map((m: any) => [m.materialId, m.needed, m.held, m.short]).sort()).toEqual(
      [[profile.id, 4.2, 4.2, 0], [glass.id, 3, 3, 0]].sort()
    );
    expect(res.body.materials.fullyReserved).toBe(true);
    expect((await item(glass.id)).availableStock).toBe(1);
    expect((await stock(order.id)).lines[0]).toMatchObject({ inProduction: 2, shortfall: 2, toMake: 0 });
    // The running job covers the shortfall: no second job by default
    const again = await owner.api('POST', `/api/orders/${order.id}/jobs`, { orderLineItemId: order.lineItems[0].id });
    expect(again.status).toBe(400);
    expect(again.body.error.message).toContain('jobs already running for this order cover');
  });

  it('suggests making only what stock and running jobs do not cover', async () => {
    const { windowItem } = await setup();
    const order = await newOrder(windowItem.id, 10); // 3 in stock
    await owner.api('POST', `/api/orders/${order.id}/jobs`, { orderLineItemId: order.lineItems[0].id, quantity: 4 });
    expect((await stock(order.id)).lines[0]).toMatchObject({ reservableNow: 3, shortfall: 7, inProduction: 4, toMake: 3 });
    expect((await owner.api('POST', `/api/orders/${order.id}/jobs`, { orderLineItemId: order.lineItems[0].id })).body.job.targetQuantity).toBe(3);
    expect((await stock(order.id)).lines[0].toMake).toBe(0);
  });

  it('reports materials that are short, and reserves more once they arrive', async () => {
    const { windowItem, glass } = await setup();
    const order = await newOrder(windowItem.id, 4); // a job for all 4, needing more glass than is in stock
    const { job, materials } = (await owner.api('POST', `/api/orders/${order.id}/jobs`, { orderLineItemId: order.lineItems[0].id, quantity: 4 })).body;
    expect(materials.materials.find((m: any) => m.materialId === glass.id)).toMatchObject({ needed: 6, held: 4, short: 2 });
    expect(materials.fullyReserved).toBe(false);
    await owner.api('POST', '/api/inventory/movements', { itemId: glass.id, movementType: 'receipt', quantity: 5 });
    const again = (await owner.api('POST', `/api/production/jobs/${job.id}/reserve-materials`)).body;
    expect(again.materials.find((m: any) => m.materialId === glass.id)).toMatchObject({ held: 6, short: 0 });
    expect(again.fullyReserved).toBe(true);
  });

  it('uses the materials reserved for the job when production is logged, and holds the output for the order', async () => {
    const { windowItem, profile, glass } = await setup();
    const order = await newOrder(windowItem.id, 5);
    await owner.api('POST', `/api/orders/${order.id}/reserve`);
    const { job } = (await owner.api('POST', `/api/orders/${order.id}/jobs`, { orderLineItemId: order.lineItems[0].id })).body;
    // Another job can't take the reserved glass…
    const other = (await owner.api('POST', '/api/production/jobs', { description: 'Other', targetQuantity: 1, targetCompletionDate: '2027-02-01' })).body;
    expect((await staff.api('POST', `/api/production/jobs/${other.id}/runs`, { quantityProduced: 0, materialsConsumed: [{ itemId: glass.id, quantity: 2 }] })).status).toBe(400);
    // …but this job can
    const run = await staff.api('POST', `/api/production/jobs/${job.id}/runs`, { quantityProduced: 2, materialsConsumed: [{ itemId: profile.id, quantity: 4.2 }, { itemId: glass.id, quantity: 3 }] });
    expect(run.status).toBe(201);
    const m = (await owner.api('GET', `/api/production/jobs/${job.id}/materials`)).body;
    expect(m.materials.every((x: any) => x.held === 0 && x.needed === 0)).toBe(true);
    const s = await stock(order.id);
    expect(s.lines[0]).toMatchObject({ reserved: 5, stillNeeded: 0 });
    expect(s.ready).toBe(true);
    expect(await item(windowItem.id)).toMatchObject({ currentStock: 5, reservedStock: 5, availableStock: 0 });
  });

  it('does not reserve output beyond what the order still needs', async () => {
    const { windowItem } = await setup();
    const order = await newOrder(windowItem.id, 1);
    const { job } = (await owner.api('POST', `/api/orders/${order.id}/jobs`, { orderLineItemId: order.lineItems[0].id, quantity: 4 })).body;
    await staff.api('POST', `/api/production/jobs/${job.id}/runs`, { quantityProduced: 4, materialsConsumed: [] });
    expect((await stock(order.id)).lines[0].reserved).toBe(1);
    expect(await item(windowItem.id)).toMatchObject({ currentStock: 7, reservedStock: 1 });
  });

  it('refuses closed orders, unknown lines and nothing-short jobs; only the owner reserves', async () => {
    const { windowItem } = await setup();
    const order = await newOrder(windowItem.id, 1);
    expect((await staff.api('POST', `/api/orders/${order.id}/reserve`)).status).toBe(403);
    expect((await staff.api('POST', `/api/orders/${order.id}/jobs`, { orderLineItemId: order.lineItems[0].id })).status).toBe(403);
    expect((await staff.api('GET', `/api/orders/${order.id}/stock`)).status).toBe(200);
    await owner.api('POST', `/api/orders/${order.id}/reserve`);
    expect((await owner.api('POST', `/api/orders/${order.id}/jobs`, { orderLineItemId: order.lineItems[0].id })).status).toBe(400); // nothing short
    expect((await owner.api('POST', `/api/orders/${order.id}/jobs`, { orderLineItemId: '00000000-0000-0000-0000-000000000000' })).status).toBe(400);
    const cancelled = await newOrder(windowItem.id, 1);
    await owner.api('PATCH', `/api/orders/${cancelled.id}`, { status: 'Cancelled', version: cancelled.version });
    expect((await owner.api('POST', `/api/orders/${cancelled.id}/reserve`)).status).toBe(409);
  });
});
