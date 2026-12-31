import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createItem, prisma, resetDatabase, signedIn, startApp } from './helpers.js';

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

/** Local calendar date n days from today, as YYYY-MM-DD. */
function daysFromToday(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function orderWithStatus(customerId: string, finishedGoodId: string, status?: string, requestedDeliveryDate = '2027-03-01') {
  const order = (await api('POST', '/api/orders', { customerId, requestedDeliveryDate, lineItems: [{ finishedGoodId, quantity: 1 }], depositPercent: 0 })).body;
  if (status === 'Fulfilled') {
    // Fulfilment is recorded as a delivery (Phase 2), from In Production
    const started = (await api('PATCH', `/api/orders/${order.id}`, { status: 'In Production', version: order.version })).body;
    // Delivery ships from stock (Phase 2 priority 5): make the unit first; stock nets back to zero
    await api('POST', '/api/inventory/movements', { itemId: finishedGoodId, movementType: 'receipt', quantity: 1 });
    await api('POST', `/api/orders/${order.id}/delivery`, { deliveredBy: 'Driver', version: started.version });
  } else if (status) {
    await api('PATCH', `/api/orders/${order.id}`, { status, version: order.version });
  }
  return order;
}

describe('GET /api/reports/summary', () => {
  it('counts every record, not just one page', async () => {
    const fg = await createItem(api, 'finished_good', { stock: 0, threshold: 5 }); // low
    await createItem(api, 'raw_material', { stock: 50, threshold: 5 }); // healthy
    const customer = (await api('POST', '/api/orders/customers', { name: 'Summary Customer' })).body;

    for (let i = 0; i < 3; i++) await orderWithStatus(customer.id, fg.id); // Received
    await orderWithStatus(customer.id, fg.id, 'Fulfilled');
    await orderWithStatus(customer.id, fg.id, 'Fulfilled');
    await orderWithStatus(customer.id, fg.id, 'Cancelled');

    const job = (await api('POST', '/api/production/jobs', { description: 'Summary job', targetQuantity: 5, targetCompletionDate: '2027-01-01' })).body;
    await api('POST', '/api/production/jobs', { description: 'Summary job 2', targetQuantity: 5, targetCompletionDate: '2027-01-01' });
    await api('POST', `/api/production/jobs/${job.id}/runs`, { quantityProduced: 1, materialsConsumed: [] }); // → In Progress

    const summary = (await api('GET', '/api/reports/summary')).body;
    expect(summary).toEqual({
      jobs: { pending: 1, inProgress: 1, onHold: 0 },
      orders: { active: 3, fulfilled: 2, nonCancelled: 5, overdue: 0, dueSoon: 0 },
      dueOrders: [],
      lowStockCount: 1,
    });
  });

  it('lists overdue and due-soon active orders, most urgent first (FR-5.1)', async () => {
    await resetDatabase();
    ({ api } = await signedIn(app, 'owner'));
    const fg = await createItem(api, 'finished_good');
    const customer = (await api('POST', '/api/orders/customers', { name: 'Due Customer' })).body;
    const late = await orderWithStatus(customer.id, fg.id, 'In Production', daysFromToday(-3));
    const today = await orderWithStatus(customer.id, fg.id, undefined, daysFromToday(0));
    const soon = await orderWithStatus(customer.id, fg.id, undefined, daysFromToday(5));
    await orderWithStatus(customer.id, fg.id, undefined, daysFromToday(30)); // not due yet
    await orderWithStatus(customer.id, fg.id, 'Fulfilled', daysFromToday(-10)); // done, not overdue
    await orderWithStatus(customer.id, fg.id, 'Cancelled', daysFromToday(-10)); // cancelled, not overdue

    const summary = (await api('GET', '/api/reports/summary')).body;
    expect(summary.orders).toMatchObject({ overdue: 1, dueSoon: 2 });
    expect(summary.dueOrders.map((o: any) => [o.id, o.overdue])).toEqual([
      [late.id, true],
      [today.id, false],
      [soon.id, false],
    ]);
    expect(summary.dueOrders[0]).toMatchObject({ customerName: 'Due Customer', status: 'In Production', requestedDeliveryDate: daysFromToday(-3) });
  });

  it('requires a session', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/reports/summary' });
    expect(res.statusCode).toBe(401);
  });
});

describe('trend reports use the status log', () => {
  it('computes on-time delivery from the actual fulfillment time (FR-6.3)', async () => {
    await resetDatabase();
    ({ api } = await signedIn(app, 'owner'));
    const fg = await createItem(api, 'finished_good');
    const customer = (await api('POST', '/api/orders/customers', { name: 'Trend Customer' })).body;
    await orderWithStatus(customer.id, fg.id, 'Fulfilled', daysFromToday(10)); // fulfilled early → on time
    await orderWithStatus(customer.id, fg.id, 'Fulfilled', daysFromToday(-2)); // fulfilled after the date → late

    const series = (await api('GET', '/api/reports/orders?groupBy=month')).body.series;
    expect(series).toHaveLength(1);
    expect(series[0]).toMatchObject({ orderCount: 2, onTimeRate: 50 });
  });

  it('excludes orders fulfilled before fulfilledAt was recorded from the on-time rate', async () => {
    await resetDatabase();
    ({ api } = await signedIn(app, 'owner'));
    const fg = await createItem(api, 'finished_good');
    const customer = (await api('POST', '/api/orders/customers', { name: 'Legacy Customer' })).body;
    await orderWithStatus(customer.id, fg.id, 'Fulfilled', daysFromToday(10)); // recorded, on time
    // A legacy order: Fulfilled, but its fulfillment time was never recorded
    const legacy = await orderWithStatus(customer.id, fg.id, undefined, daysFromToday(-30));
    await prisma.order.update({ where: { id: legacy.id }, data: { status: 'Fulfilled', fulfilledAt: null } });

    const series = (await api('GET', '/api/reports/orders?groupBy=month')).body.series;
    expect(series[0]).toMatchObject({ orderCount: 2, onTimeRate: 100 });
  });

  it('reports no on-time rate (not 0%) when nothing was fulfilled', async () => {
    await resetDatabase();
    ({ api } = await signedIn(app, 'owner'));
    const fg = await createItem(api, 'finished_good');
    const customer = (await api('POST', '/api/orders/customers', { name: 'Empty Customer' })).body;
    await orderWithStatus(customer.id, fg.id);
    const series = (await api('GET', '/api/reports/orders?groupBy=month')).body.series;
    expect(series[0].onTimeRate).toBeNull();
  });

  it('counts completions and On Hold transitions, filterable by finished good (FR-6.1, FR-6.4)', async () => {
    await resetDatabase();
    ({ api } = await signedIn(app, 'owner'));
    const fgA = await createItem(api, 'finished_good');
    const fgB = await createItem(api, 'finished_good');
    const job = async (finishedGoodId: string, statuses: string[]) => {
      let j = (await api('POST', '/api/production/jobs', { description: 'Trend job', targetQuantity: 5, finishedGoodId, targetCompletionDate: '2027-01-01' })).body;
      for (const status of statuses) j = (await api('PATCH', `/api/production/jobs/${j.id}`, { status, version: j.version })).body;
    };
    await job(fgA.id, ['In Progress', 'On Hold', 'In Progress', 'On Hold', 'In Progress', 'Completed']);
    await job(fgB.id, ['In Progress', 'Completed']);

    // A legacy completed job with no recorded completion time must not be counted
    const legacy = (await api('POST', '/api/production/jobs', { description: 'Legacy job', targetQuantity: 5, finishedGoodId: fgA.id, targetCompletionDate: '2027-01-01' })).body;
    await prisma.job.update({ where: { id: legacy.id }, data: { status: 'Completed', completedAt: null } });

    const all = (await api('GET', '/api/reports/production?groupBy=month')).body.series[0];
    expect(all).toMatchObject({ jobsCompleted: 2, onHoldCount: 2 });
    const onlyB = (await api('GET', `/api/reports/production?groupBy=month&filterBy=${fgB.id}`)).body.series[0];
    expect(onlyB).toMatchObject({ jobsCompleted: 1, onHoldCount: 0 });
  });
});

describe('order search', () => {
  it('matches customer names case-insensitively across all orders', async () => {
    const fg = await createItem(api, 'finished_good');
    const acme = (await api('POST', '/api/orders/customers', { name: 'Acme Steelworks' })).body;
    const other = (await api('POST', '/api/orders/customers', { name: 'Other Metals' })).body;
    await orderWithStatus(acme.id, fg.id);
    await orderWithStatus(other.id, fg.id);

    const res = (await api('GET', '/api/orders?search=STEELWORKS')).body;
    expect(res.total).toBe(1);
    expect(res.items[0].customerName).toBe('Acme Steelworks');
  });
});
