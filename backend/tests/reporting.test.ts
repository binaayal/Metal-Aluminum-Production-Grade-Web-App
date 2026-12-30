import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createItem, resetDatabase, signedIn, startApp } from './helpers.js';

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

async function orderWithStatus(customerId: string, finishedGoodId: string, status?: string) {
  const order = (await api('POST', '/api/orders', { customerId, requestedDeliveryDate: '2027-03-01', lineItems: [{ finishedGoodId, quantity: 1 }] })).body;
  if (status) await api('PATCH', `/api/orders/${order.id}`, { status, version: order.version });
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
      orders: { active: 3, fulfilled: 2, nonCancelled: 5 },
      lowStockCount: 1,
    });
  });

  it('requires a session', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/reports/summary' });
    expect(res.statusCode).toBe(401);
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
