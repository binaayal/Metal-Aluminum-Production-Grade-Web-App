import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createItem, resetDatabase, signedIn, startApp, uid } from './helpers.js';

let app: FastifyInstance;
let api: Awaited<ReturnType<typeof signedIn>>['api'];
beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  ({ api } = await signedIn(app, 'owner'));
});
afterAll(async () => {
  await app.close();
});

const newJob = (extra: object = {}) =>
  api('POST', '/api/production/jobs', { description: `Job ${uid()}`, targetQuantity: 50, targetCompletionDate: '2027-02-01', ...extra });
const getJob = async (id: string) => (await api('GET', `/api/production/jobs/${id}`)).body;
const stockOf = async (id: string) => (await api('GET', `/api/inventory/items/${id}`)).body.currentStock;
const logRun = (jobId: string, quantityProduced: number, materialsConsumed: Array<{ itemId: string; quantity: number }>) =>
  api('POST', `/api/production/jobs/${jobId}/runs`, { quantityProduced, materialsConsumed });

describe('job creation', () => {
  it('accepts null for unselected order and finished good', async () => {
    const res = await newJob({ orderId: null, finishedGoodId: null });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'Pending', version: 1, orderId: null, finishedGoodId: null });
  });

  it('rejects empty strings for the optional IDs', async () => {
    const res = await newJob({ orderId: '', finishedGoodId: '' });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.error.fields)).toEqual(expect.arrayContaining(['orderId', 'finishedGoodId']));
  });

  it('is owner-only', async () => {
    const viewer = await signedIn(app, 'viewer');
    expect((await viewer.api('POST', '/api/production/jobs', { description: 'Nope', targetQuantity: 1, targetCompletionDate: '2027-01-01' })).status).toBe(403);
  });
});

describe('production runs', () => {
  it('moves Pending → In Progress and bumps the version', async () => {
    const raw = await createItem(api, 'raw_material', { stock: 100 });
    const fg = await createItem(api, 'finished_good');
    const job = (await newJob({ finishedGoodId: fg.id })).body;

    expect((await logRun(job.id, 5, [{ itemId: raw.id, quantity: 2 }])).status).toBe(201);
    expect(await getJob(job.id)).toMatchObject({ status: 'In Progress', version: 2, producedQuantity: 5 });
    expect(await stockOf(raw.id)).toBe(98);
    expect(await stockOf(fg.id)).toBe(5);

    // A client still holding version 1 must get a conflict
    expect((await api('PATCH', `/api/production/jobs/${job.id}`, { status: 'On Hold', version: 1 })).status).toBe(409);
    expect((await api('PATCH', `/api/production/jobs/${job.id}`, { status: 'On Hold', version: 2 })).status).toBe(200);
  });

  it('rolls back the whole run when any material is short', async () => {
    const plenty = await createItem(api, 'raw_material', { stock: 100 });
    const scarce = await createItem(api, 'raw_material', { stock: 1 });
    const fg = await createItem(api, 'finished_good');
    const job = (await newJob({ finishedGoodId: fg.id })).body;

    const res = await logRun(job.id, 5, [{ itemId: plenty.id, quantity: 1 }, { itemId: scarce.id, quantity: 2 }]);
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/Insufficient stock/);
    expect(await getJob(job.id)).toMatchObject({ status: 'Pending', version: 1, producedQuantity: 0 });
    expect(await stockOf(plenty.id)).toBe(100);
    expect(await stockOf(fg.id)).toBe(0);
  });

  it('handles concurrent runs that list materials in opposite order without deadlocking', async () => {
    const a = await createItem(api, 'raw_material', { stock: 100 });
    const b = await createItem(api, 'raw_material', { stock: 100 });
    const job = (await newJob()).body;
    const runs = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        logRun(job.id, 1, i % 2 ? [{ itemId: a.id, quantity: 1 }, { itemId: b.id, quantity: 1 }] : [{ itemId: b.id, quantity: 1 }, { itemId: a.id, quantity: 1 }])
      )
    );
    expect(runs.map((r) => r.status)).toEqual(Array(10).fill(201));
    expect((await getJob(job.id)).producedQuantity).toBe(10);
    expect(await stockOf(a.id)).toBe(90);
  });

  it('blocks runs on cancelled jobs and 404s on missing jobs', async () => {
    const job = (await newJob()).body;
    await api('PATCH', `/api/production/jobs/${job.id}`, { status: 'Cancelled', version: job.version });
    expect((await logRun(job.id, 1, [])).status).toBe(400);
    expect((await logRun('00000000-0000-0000-0000-000000000000', 1, [])).status).toBe(404);
  });
});

describe('job listing', () => {
  it('searches description, customer, and finished good on the server', async () => {
    const tag = `SRCH${uid()}`;
    const fg = await createItem(api, 'finished_good', { name: `${tag} bracket` });
    const customer = (await api('POST', '/api/orders/customers', { name: `${tag} Fabrication Ltd` })).body;
    const order = (await api('POST', '/api/orders', { customerId: customer.id, requestedDeliveryDate: '2027-03-01', lineItems: [{ finishedGoodId: fg.id, quantity: 5 }] })).body;

    const byDesc = (await newJob({ description: `${tag} weld frames` })).body;
    const byFg = (await newJob({ finishedGoodId: fg.id })).body;
    const byCustomer = (await newJob({ orderId: order.id })).body;

    const ids = async (q: string) => (await api('GET', `/api/production/jobs?search=${encodeURIComponent(q)}`)).body.items.map((j: any) => j.id);
    expect(await ids(`${tag} WELD`)).toEqual([byDesc.id]);
    expect(await ids(`${tag} bracket`)).toEqual([byFg.id]);
    expect(await ids(`${tag.toLowerCase()} fabrication`)).toEqual([byCustomer.id]);
  });

  it('filters by created date range (FR-5.2)', async () => {
    const job = (await newJob()).body;
    const created = Date.parse(job.createdAt);
    const ids = async (from: number, to: number) =>
      (await api('GET', `/api/production/jobs?limit=200&from=${new Date(from).toISOString()}&to=${new Date(to).toISOString()}`)).body.items.map((j: any) => j.id);
    expect(await ids(created - 60_000, created + 60_000)).toContain(job.id);
    expect(await ids(created + 60_000, created + 120_000)).not.toContain(job.id);
  });

  it('reports the same produced quantity in the list as in the detail view', async () => {
    const job = (await newJob()).body;
    await logRun(job.id, 7, []);
    await logRun(job.id, 3, []);
    const listed = (await api('GET', '/api/production/jobs?limit=200')).body.items.find((j: any) => j.id === job.id);
    expect(listed.producedQuantity).toBe(10);
    expect((await getJob(job.id)).producedQuantity).toBe(10);
  });
});
