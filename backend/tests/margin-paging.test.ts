import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createUser, prisma, resetDatabase, signedIn, startApp } from './helpers.js';
import { getOrderMargins } from '../src/modules/reporting/service.js';
import { withLocale } from '../src/i18n/index.js';

let app: FastifyInstance;

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  // 1,050 priced orders and 5 cancelled ones, all created at the same instant (so paging
  // has to break ties), on one day
  const owner = await createUser('owner');
  const customer = await prisma.customer.create({ data: { name: 'Paging Co' } });
  const createdAt = new Date('2026-05-10T09:00:00+03:00');
  const order = { customerId: customer.id, createdBy: owner.id, requestedDeliveryDate: new Date('2026-06-01'), createdAt };
  await prisma.order.createMany({ data: Array.from({ length: 1050 }, () => ({ ...order, price: 100_00n })) });
  await prisma.order.createMany({ data: Array.from({ length: 5 }, () => ({ ...order, price: 100_00n, status: 'Cancelled' as const })) });
});
afterAll(async () => {
  await app.close();
});

describe('margin per order over many orders (storage follow-up)', () => {
  it('counts every order across pages, each once', async () => {
    const r = await getOrderMargins({ from: '2026-05-10', to: '2026-05-10' });
    expect(r.rows).toHaveLength(1050);
    expect(new Set(r.rows.map((x) => x.orderId)).size).toBe(1050);
    expect(r.totals.revenue).toBe(1050 * 100_00);
  });

  it('refuses a period with more orders than one report covers, instead of cutting it short', async () => {
    await expect(getOrderMargins({ from: '2026-05-10', to: '2026-05-10' }, 1000)).rejects.toThrow(
      'This period has 1055 orders; one margin report covers at most 1000. Choose a shorter period.'
    );
    await expect(withLocale('am', () => getOrderMargins({ from: '2026-05-10', to: '2026-05-10' }, 1000))).rejects.toThrow('ይህ ጊዜ 1055 ትዕዛዞች አሉት');
  });

  it('serves the full report through the API, as JSON and CSV', async () => {
    const { api, cookie } = await signedIn(app, 'finance');
    const res = await api('GET', '/api/reports/order-margins?from=2026-05-10&to=2026-05-10');
    expect(res.status).toBe(200);
    expect(res.body.rows).toHaveLength(1050);
    const csv = await app.inject({ method: 'GET', url: '/api/reports/order-margins?from=2026-05-10&to=2026-05-10&format=csv', headers: { cookie } });
    expect(csv.body.trim().split('\r\n')).toHaveLength(1 + 1 + 1050 + 1 + 1); // title, headings, rows, blank, total
  });
});
