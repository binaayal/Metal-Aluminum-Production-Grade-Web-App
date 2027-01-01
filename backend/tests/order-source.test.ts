import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createItem, resetDatabase, signedIn, startApp } from './helpers.js';

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof signedIn>>;
let staff: Awaited<ReturnType<typeof signedIn>>;
let body: { customerId: string; lineItems: Array<{ finishedGoodId: string; quantity: number }>; requestedDeliveryDate: string };

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  [owner, staff] = await Promise.all([signedIn(app, 'owner'), signedIn(app, 'staff')]);
  const customer = (await owner.api('POST', '/api/orders/customers', { name: 'Selam', contactInfo: '0911 111 111' })).body;
  const bed = await createItem(owner.api, 'finished_good', { name: 'Loft bed' });
  body = { customerId: customer.id, lineItems: [{ finishedGoodId: bed.id, quantity: 1 }], requestedDeliveryDate: '2027-02-01' };
});
afterAll(async () => {
  await app.close();
});

describe('where an order came from (S.4)', () => {
  it('is recorded with the order, optional, from a fixed list', async () => {
    const tiktok = await owner.api('POST', '/api/orders', { ...body, source: 'tiktok' });
    expect(tiktok.status).toBe(201);
    expect(tiktok.body.source).toBe('tiktok');
    expect((await owner.api('POST', '/api/orders', body)).body.source).toBeNull();
    expect((await owner.api('POST', '/api/orders', { ...body, source: 'billboard' })).status).toBe(400);
  });

  it('can be changed or cleared by the owner, with the usual version check', async () => {
    const order = (await owner.api('POST', '/api/orders', body)).body;
    const changed = await owner.api('PATCH', `/api/orders/${order.id}`, { source: 'walk_in', version: order.version });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ source: 'walk_in', status: 'Received' });
    expect((await owner.api('PATCH', `/api/orders/${order.id}`, { source: 'telegram', version: order.version })).status).toBe(409); // stale
    expect((await owner.api('PATCH', `/api/orders/${order.id}`, { source: null, version: changed.body.version })).body.source).toBeNull();
    expect((await staff.api('PATCH', `/api/orders/${order.id}`, { source: 'phone', version: changed.body.version + 1 })).status).toBe(403);
  });
});
