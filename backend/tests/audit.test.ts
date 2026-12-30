import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createItem, prisma, resetDatabase, signedIn, startApp } from './helpers.js';

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof signedIn>>;
let fgId: string;
let customerId: string;
beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  owner = await signedIn(app, 'owner');
  fgId = (await createItem(owner.api, 'finished_good')).id;
  customerId = (await owner.api('POST', '/api/orders/customers', { name: 'Audit Customer' })).body.id;
});
afterAll(async () => {
  await app.close();
});

const newOrder = async () =>
  (await owner.api('POST', '/api/orders', { customerId, requestedDeliveryDate: '2027-03-01', lineItems: [{ finishedGoodId: fgId, quantity: 1 }] })).body;
const orderHistory = async (id: string) => (await owner.api('GET', `/api/orders/${id}`)).body.statusHistory;

describe('order status audit trail (NFR-2.3)', () => {
  it('records creation as Received by the creator', async () => {
    const order = await newOrder();
    expect(await orderHistory(order.id)).toEqual([
      expect.objectContaining({ fromStatus: null, toStatus: 'Received', changedBy: owner.user.id, changedByName: owner.user.name }),
    ]);
  });

  it('records each transition with from/to, actor, and time', async () => {
    const other = await signedIn(app, 'owner');
    const order = await newOrder();
    const v2 = (await owner.api('PATCH', `/api/orders/${order.id}`, { status: 'In Production', version: 1 })).body;
    await other.api('PATCH', `/api/orders/${order.id}`, { status: 'Fulfilled', version: v2.version });

    const history = await orderHistory(order.id);
    expect(history.map((e: any) => [e.fromStatus, e.toStatus, e.changedBy])).toEqual([
      [null, 'Received', owner.user.id],
      ['Received', 'In Production', owner.user.id],
      ['In Production', 'Fulfilled', other.user.id],
    ]);
    const times = history.map((e: any) => Date.parse(e.changedAt));
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it('logs nothing for a conflicting update or a same-status save', async () => {
    const order = await newOrder();
    expect((await owner.api('PATCH', `/api/orders/${order.id}`, { status: 'Fulfilled', version: 99 })).status).toBe(409);
    expect((await owner.api('PATCH', `/api/orders/${order.id}`, { status: 'Received', version: 1 })).status).toBe(200);
    expect(await orderHistory(order.id)).toHaveLength(1);
  });

  it('cannot be edited through the API (no update/delete routes exist)', async () => {
    const order = await newOrder();
    expect((await owner.api('DELETE', `/api/orders/${order.id}`)).status).toBe(404);
  });
});

describe('job status audit trail', () => {
  it('logs creation, the automatic Pending → In Progress on first run, and manual changes', async () => {
    const logger = await signedIn(app, 'owner');
    const job = (await owner.api('POST', '/api/production/jobs', { description: 'Audit job', targetQuantity: 5, targetCompletionDate: '2027-01-15' })).body;
    await logger.api('POST', `/api/production/jobs/${job.id}/runs`, { quantityProduced: 1, materialsConsumed: [] });
    await owner.api('PATCH', `/api/production/jobs/${job.id}`, { status: 'On Hold', version: 2 });

    const history = (await owner.api('GET', `/api/production/jobs/${job.id}`)).body.statusHistory;
    expect(history.map((e: any) => [e.fromStatus, e.toStatus, e.changedBy])).toEqual([
      [null, 'Pending', owner.user.id],
      ['Pending', 'In Progress', logger.user.id],
      ['In Progress', 'On Hold', owner.user.id],
    ]);
  });

  it('keeps the event log consistent with the current status', async () => {
    const rows = await prisma.$queryRaw<Array<{ mismatched: bigint }>>`
      SELECT COUNT(*) AS mismatched FROM production.jobs j
      WHERE j.status <> (SELECT e.to_status FROM production.job_status_events e WHERE e.job_id = j.id ORDER BY e.changed_at DESC LIMIT 1)
    `;
    expect(Number(rows[0].mismatched)).toBe(0);
  });
});
