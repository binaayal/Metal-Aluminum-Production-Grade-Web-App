import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createItem, prisma, resetDatabase, signedIn, startApp, uid } from './helpers.js';
import { addDays, businessDay } from '../src/lib/dates.js';

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof signedIn>>;
let finance: Awaited<ReturnType<typeof signedIn>>;
let viewer: Awaited<ReturnType<typeof signedIn>>;
let fgA: { id: string };
let fgB: { id: string };
let customerId: string;

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  [owner, finance, viewer] = await Promise.all([signedIn(app, 'owner'), signedIn(app, 'finance'), signedIn(app, 'viewer')]);
  fgA = await createItem(owner.api, 'finished_good', { name: `Gate ${uid()}` });
  fgB = await createItem(owner.api, 'finished_good', { name: `Rail ${uid()}` });
  customerId = (await owner.api('POST', '/api/orders/customers', { name: `Quote Co ${uid()}` })).body.id;
});
afterAll(async () => {
  await app.close();
});

const LINES = () => [
  { finishedGoodId: fgA.id, quantity: 2, unitPrice: 12_500_00, specNotes: 'Galvanised' },
  { finishedGoodId: fgB.id, quantity: 10, unitPrice: 850_00 },
];
const newQuote = (extra: object = {}) => owner.api('POST', '/api/orders/quotes', { customerId, lines: LINES(), ...extra });

describe('quotes (Phase 2: quote → order)', () => {
  it('creates a numbered draft with 14-day validity, 15% VAT and a 50% deposit by default', async () => {
    const res = await newQuote();
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'draft', effectiveStatus: 'draft', validUntil: addDays(businessDay(), 14), vatRateBp: 1500, depositPercent: 50 });
    expect(res.body.ref).toMatch(/^Q-\d{4}$/);
    expect(res.body.lines.map((l: any) => [l.quantity, l.unitPrice, l.lineTotal])).toEqual([[2, 12_500_00, 25_000_00], [10, 850_00, 8_500_00]]);
    expect(res.body.totals).toMatchObject({ subtotal: 33_500_00, vat: 5_025_00, total: 38_525_00, depositRequired: 19_262_50 });
  });

  it('numbers quotes in sequence', async () => {
    const a = (await newQuote()).body;
    const b = (await newQuote()).body;
    expect(b.number).toBe(a.number + 1);
  });

  it('edits only drafts, with optimistic locking', async () => {
    const q = (await newQuote()).body;
    const edited = await owner.api('PATCH', `/api/orders/quotes/${q.id}`, { version: q.version, lines: [{ finishedGoodId: fgA.id, quantity: 1, unitPrice: 10_000_00 }], vatRateBp: 0 });
    expect(edited.status).toBe(200);
    expect(edited.body.totals).toMatchObject({ subtotal: 10_000_00, vat: 0, total: 10_000_00 });
    expect((await owner.api('PATCH', `/api/orders/quotes/${q.id}`, { version: q.version, notes: 'stale' })).status).toBe(409);
    await owner.api('POST', `/api/orders/quotes/${q.id}/send`);
    expect((await owner.api('PATCH', `/api/orders/quotes/${q.id}`, { version: edited.body.version + 1, notes: 'after sending' })).status).toBe(400);
  });

  it('turns an accepted quote into an order with the same lines, prices, VAT and deposit', async () => {
    const q = (await newQuote({ depositPercent: 40 })).body;
    await owner.api('POST', `/api/orders/quotes/${q.id}/send`);
    const res = await owner.api('POST', `/api/orders/quotes/${q.id}/accept`, { requestedDeliveryDate: '2027-04-15' });
    expect(res.status).toBe(201);
    const { quote, order } = res.body;
    expect(quote).toMatchObject({ status: 'accepted', orderId: order.id, decidedByName: owner.user.name });
    expect(order).toMatchObject({ customerId, quoteId: q.id, status: 'Received', requestedDeliveryDate: '2027-04-15' });
    expect(order.lineItems.map((l: any) => [l.finishedGoodId, l.quantity, l.unitPrice, l.specNotes])).toEqual([
      [fgA.id, 2, 12_500_00, 'Galvanised'],
      [fgB.id, 10, 850_00, null],
    ]);
    expect(order.pricing).toEqual({ ...q.totals, depositPercent: 40, depositRequired: Math.round(q.totals.total * 0.4) });
    expect((await owner.api('POST', `/api/orders/quotes/${q.id}/reject`)).status).toBe(409);
  });

  it('accepts a quote only once, even when two acceptances arrive at the same time', async () => {
    const q = (await newQuote()).body;
    const results = await Promise.all([0, 1].map(() => owner.api('POST', `/api/orders/quotes/${q.id}/accept`, { requestedDeliveryDate: '2027-04-15' })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.order.count({ where: { quoteId: q.id } })).toBe(1);
  });

  it('refuses to send or accept an expired quote and lists it as expired', async () => {
    const q = (await newQuote()).body;
    await prisma.quote.update({ where: { id: q.id }, data: { validUntil: new Date(`${addDays(businessDay(), -1)}T00:00:00Z`) } });
    expect((await owner.api('GET', `/api/orders/quotes/${q.id}`)).body.effectiveStatus).toBe('expired');
    expect((await owner.api('POST', `/api/orders/quotes/${q.id}/accept`, { requestedDeliveryDate: '2027-04-15' })).status).toBe(400);
    expect((await owner.api('POST', `/api/orders/quotes/${q.id}/send`)).status).toBe(400);
    const expired = (await owner.api('GET', '/api/orders/quotes?status=expired&limit=200')).body.items.map((x: any) => x.id);
    expect(expired).toContain(q.id);
    const drafts = (await owner.api('GET', '/api/orders/quotes?status=draft&limit=200')).body.items.map((x: any) => x.id);
    expect(drafts).not.toContain(q.id);
  });

  it('rejects a quote, which then cannot be accepted', async () => {
    const q = (await newQuote()).body;
    expect((await owner.api('POST', `/api/orders/quotes/${q.id}/reject`)).body.status).toBe('rejected');
    expect((await owner.api('POST', `/api/orders/quotes/${q.id}/accept`, { requestedDeliveryDate: '2027-04-15' })).status).toBe(409);
  });

  it('validates input', async () => {
    expect((await newQuote({ lines: [] })).status).toBe(400);
    expect((await newQuote({ validUntil: addDays(businessDay(), -1) })).status).toBe(400);
    expect((await newQuote({ lines: [{ finishedGoodId: fgA.id, quantity: 1 }] })).status).toBe(400); // price required
    expect((await newQuote({ lines: [{ finishedGoodId: '00000000-0000-0000-0000-000000000000', quantity: 1, unitPrice: 1 }] })).status).toBe(400);
    expect((await owner.api('GET', '/api/orders/quotes/not-a-uuid')).status).toBe(404);
  });

  it('lets everyone read quotes, but only the owner change them', async () => {
    const q = (await newQuote()).body;
    expect((await viewer.api('GET', `/api/orders/quotes/${q.id}`)).status).toBe(200);
    expect((await finance.api('POST', '/api/orders/quotes', { customerId, lines: LINES() })).status).toBe(403);
    expect((await finance.api('POST', `/api/orders/quotes/${q.id}/accept`, { requestedDeliveryDate: '2027-04-15' })).status).toBe(403);
  });
});
