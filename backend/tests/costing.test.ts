import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createItem, key, resetDatabase, signedIn, startApp, uid } from './helpers.js';
import { businessDay } from '../src/lib/dates.js';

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
  supplierId = (await owner.api('POST', '/api/finance/suppliers', { name: `Metals ${uid()}` })).body.id;
  const name = `Raw ${uid()}`;
  const cats = (await owner.api('POST', '/api/finance/categories', { name, subcategories: ['metal'] })).body;
  const c = cats.find((x: any) => x.name === name);
  cat = { id: c.id, subId: c.subcategories[0].id };
});
afterAll(async () => {
  await app.close();
});

/** Buy and receive `quantity` of an item at `unitPrice` santim through a purchase order. */
async function buy(itemId: string, quantity: number, unitPrice: number) {
  const po = (await owner.api('POST', '/api/purchasing/orders', { supplierId, categoryId: cat.id, subcategoryId: cat.subId, lines: [{ itemId, quantity, unitPrice }] })).body;
  await owner.api('POST', `/api/purchasing/orders/${po.id}/send`);
  await owner.api('POST', `/api/purchasing/orders/${po.id}/receipts`, { lines: [{ purchaseOrderLineId: po.lines[0].id, quantity }], idempotencyKey: key() });
}
const newJob = async (extra: object = {}) =>
  (await owner.api('POST', '/api/production/jobs', { description: `Job ${uid()}`, targetQuantity: 10, targetCompletionDate: '2027-02-01', ...extra })).body;
const run = (jobId: string, body: object) => staff.api('POST', `/api/production/jobs/${jobId}/runs`, body);
const jobCosts = async (jobId: string) => (await finance.api('GET', `/api/production/jobs/${jobId}/costs`)).body;

describe('material cost and margin (Phase 2 priority 4)', () => {
  it('costs consumption at the weighted average purchase price, excluding VAT', async () => {
    const sheet = await createItem(owner.api, 'raw_material');
    await buy(sheet.id, 10, 100_00);
    await buy(sheet.id, 30, 120_00); // average (1,000 + 3,600) / 40 = 115.00 per kg
    expect((await finance.api('GET', `/api/production/costs/items/${sheet.id}`)).body).toMatchObject({ unitCost: 115_00, source: 'purchases', averagePurchaseCost: 115_00, purchasedQuantity: 40 });
    const job = await newJob();
    await run(job.id, { quantityProduced: 2, materialsConsumed: [{ itemId: sheet.id, quantity: 2.5 }] });
    expect(await jobCosts(job.id)).toMatchObject({ materialCost: 287_50, fullyCosted: true, goodUnits: 2, costPerGoodUnit: 143_75 });
  });

  it('keeps the cost recorded at the time; later purchase prices change only later runs', async () => {
    const rod = await createItem(owner.api, 'raw_material');
    await buy(rod.id, 10, 50_00);
    const job = await newJob();
    await run(job.id, { quantityProduced: 1, materialsConsumed: [{ itemId: rod.id, quantity: 4 }] });
    await buy(rod.id, 10, 150_00); // average now 100.00
    await run(job.id, { quantityProduced: 1, materialsConsumed: [{ itemId: rod.id, quantity: 4 }] });
    const c = await jobCosts(job.id);
    expect(c.materialCost).toBe(200_00 + 400_00);
    expect(c.materials[0]).toMatchObject({ quantity: 8, cost: 600_00, sources: ['purchases'] });
  });

  it('prices fractional averages and quantities exactly, rounding half up', async () => {
    const wire = await createItem(owner.api, 'raw_material');
    await buy(wire.id, 3, 100_00);
    await buy(wire.id, 7, 100_01); // average 10000.7 santim
    const job = await newJob();
    await run(job.id, { quantityProduced: 1, materialsConsumed: [{ itemId: wire.id, quantity: 0.3333 }] }); // 3333.2333… → 3333
    expect((await jobCosts(job.id)).materialCost).toBe(33_33);
  });

  it('falls back to the standard cost, and shows lines with no cost as not costed', async () => {
    const paint = await createItem(owner.api, 'raw_material', { stock: 100 });
    const glue = await createItem(owner.api, 'raw_material', { stock: 100 });
    expect((await owner.api('PUT', `/api/production/costs/items/${paint.id}/standard`, { standardCost: 450_00 })).body).toMatchObject({ unitCost: 450_00, source: 'standard' });
    const job = await newJob();
    await run(job.id, { quantityProduced: 3, quantityRejected: 1, materialsConsumed: [{ itemId: paint.id, quantity: 2 }, { itemId: glue.id, quantity: 1 }] });
    const c = await jobCosts(job.id);
    expect(c).toMatchObject({ materialCost: 900_00, fullyCosted: false, uncostedLines: 1, costPerGoodUnit: 300_00, rejectedCost: 225_00 });
    expect(c.materials.find((m: any) => m.materialId === glue.id)).toMatchObject({ cost: 0, uncostedLines: 1 });
    // Clearing the standard cost affects only future runs
    await owner.api('PUT', `/api/production/costs/items/${paint.id}/standard`, { standardCost: null });
    expect((await finance.api('GET', `/api/production/costs/items/${paint.id}`)).body.unitCost).toBeNull();
    expect((await jobCosts(job.id)).materialCost).toBe(900_00);
  });

  it('gives each customer order a margin: revenue excl. VAT minus the material cost of its jobs', async () => {
    const customerId = (await owner.api('POST', '/api/orders/customers', { name: `Margin Co ${uid()}` })).body.id;
    const product = await createItem(owner.api, 'finished_good');
    const order = (await owner.api('POST', '/api/orders', { customerId, requestedDeliveryDate: '2027-03-01', depositPercent: 0, lineItems: [{ finishedGoodId: product.id, quantity: 2, unitPrice: 1_000_00 }] })).body;
    const sheet = await createItem(owner.api, 'raw_material');
    await buy(sheet.id, 20, 100_00);
    const job = await newJob({ orderId: order.id, finishedGoodId: product.id });
    await run(job.id, { quantityProduced: 2, materialsConsumed: [{ itemId: sheet.id, quantity: 6 }] }); // 600.00
    const m = (await finance.api('GET', `/api/reports/order-margins/${order.id}`)).body;
    expect(m).toMatchObject({ revenue: 2_000_00, revenueSource: 'lines', materialCost: 600_00, margin: 1_400_00, marginPercent: 70, jobs: 1, fullyCosted: true });

    const report = (await finance.api('GET', `/api/reports/order-margins?from=${businessDay()}&to=${businessDay()}`)).body;
    expect(report.basis).toBe('material cost only');
    expect(report.rows.find((r: any) => r.orderId === order.id)).toMatchObject({ margin: 1_400_00 });
    const csv = await app.inject({ method: 'GET', url: `/api/reports/order-margins?from=${businessDay()}&to=${businessDay()}&format=csv`, headers: { cookie: finance.cookie } });
    expect(csv.headers['content-type']).toMatch(/^text\/csv/);
    expect(csv.body).toContain('MATERIAL COST ONLY');
    expect(csv.body).toContain('2000.00,600.00,1400.00,70');
  });

  it('shows an unpriced order without a margin, and leaves cancelled orders out', async () => {
    const customerId = (await owner.api('POST', '/api/orders/customers', { name: `No price ${uid()}` })).body.id;
    const product = await createItem(owner.api, 'finished_good');
    const unpriced = (await owner.api('POST', '/api/orders', { customerId, requestedDeliveryDate: '2027-03-01', depositPercent: 0, lineItems: [{ finishedGoodId: product.id, quantity: 1 }] })).body;
    expect((await finance.api('GET', `/api/reports/order-margins/${unpriced.id}`)).body).toMatchObject({ revenue: null, revenueSource: 'none', margin: null, marginPercent: null });
    const cancelled = (await owner.api('POST', '/api/orders', { customerId, requestedDeliveryDate: '2027-03-01', depositPercent: 0, lineItems: [{ finishedGoodId: product.id, quantity: 1, unitPrice: 1_00 }] })).body;
    await owner.api('PATCH', `/api/orders/${cancelled.id}`, { status: 'Cancelled', version: cancelled.version });
    const report = (await finance.api('GET', '/api/reports/order-margins')).body;
    expect(report.rows.map((r: any) => r.orderId)).not.toContain(cancelled.id);
    expect(report.unpricedOrders).toBeGreaterThanOrEqual(1);
  });

  it('keeps costs and margins away from staff, and only the owner sets standard costs', async () => {
    const item = await createItem(owner.api, 'raw_material', { stock: 10 });
    const job = await newJob();
    await run(job.id, { quantityProduced: 1, materialsConsumed: [{ itemId: item.id, quantity: 1 }] });
    expect((await staff.api('GET', `/api/production/jobs/${job.id}/costs`)).status).toBe(403);
    expect((await staff.api('GET', `/api/production/costs/items/${item.id}`)).status).toBe(403);
    expect((await staff.api('GET', '/api/reports/order-margins')).status).toBe(403);
    expect((await finance.api('PUT', `/api/production/costs/items/${item.id}/standard`, { standardCost: 1_00 })).status).toBe(403);
    // The job itself (which staff can read) carries no cost fields
    expect(JSON.stringify((await staff.api('GET', `/api/production/jobs/${job.id}`)).body)).not.toMatch(/"(unitCost|cost|costSource)"/);
  });
});
