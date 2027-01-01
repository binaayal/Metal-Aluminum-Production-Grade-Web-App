import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { key, prisma, resetDatabase, signedIn, startApp, uid } from './helpers.js';

/**
 * Business dates are plain dates. Whatever time zone the Postgres server runs in, an
 * entry dated on the first or last day of a period belongs to it. (A local server in
 * America/New_York dropped last-day entries from closing balances: comparing a DATE
 * column with a timestamp converts the date using the server's time zone.)
 */
let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof signedIn>>;
let account: string;
let cat: { id: string; subId: string };
let dbName: string;

async function serverTimeZone(zone: string | null) {
  await prisma.$executeRawUnsafe(zone ? `ALTER DATABASE "${dbName}" SET timezone TO '${zone}'` : `ALTER DATABASE "${dbName}" RESET timezone`);
  await prisma.$disconnect(); // new connections pick up the database default
}

beforeAll(async () => {
  await resetDatabase();
  dbName = (await prisma.$queryRaw<Array<{ db: string }>>`SELECT current_database() AS db`)[0].db;
  app = await startApp();
  owner = await signedIn(app, 'owner');
  account = (await owner.api('POST', '/api/finance/accounts', { name: `Bank ${uid()}`, type: 'bank', openingBalance: 1_000_00, openingDate: '2026-02-01' })).body.id;
  const name = `Cat ${uid()}`;
  const cats = (await owner.api('POST', '/api/finance/categories', { name, subcategories: ['main'] })).body;
  const c = cats.find((x: any) => x.name === name);
  cat = { id: c.id, subId: c.subcategories[0].id };
  // March 2026: money in on the 1st, money out on the 31st (a Tuesday); week of 1–7 March ends Saturday the 7th
  await owner.api('POST', '/api/finance/income', { amount: 300_00, businessDate: '2026-03-01', accountId: account, paymentMethod: 'cash', idempotencyKey: key() });
  await owner.api('POST', '/api/finance/expenses', { amount: 50_00, businessDate: '2026-03-07', accountId: account, categoryId: cat.id, subcategoryId: cat.subId, paidBy: 'Abebe', idempotencyKey: key() });
  await owner.api('POST', '/api/finance/expenses', { amount: 70_00, businessDate: '2026-03-31', accountId: account, categoryId: cat.id, subcategoryId: cat.subId, paidBy: 'Abebe', idempotencyKey: key() });
  await owner.api('PUT', '/api/finance/budgets', { categoryId: cat.id, month: '2026-03', amount: 1_000_00 });
});
afterAll(async () => {
  await serverTimeZone(null);
  await app.close();
});

describe.each(['America/New_York', 'Africa/Addis_Ababa', 'Pacific/Kiritimati'])('business dates with the server in %s', (zone) => {
  it('counts the first and last day of each period', async () => {
    await serverTimeZone(zone);

    const s = (await owner.api('GET', `/api/finance/accounts/${account}/statement?from=2026-03-01&to=2026-03-31`)).body;
    expect(s).toMatchObject({ opening: 1_000_00, moneyIn: 300_00, moneyOut: 120_00, closing: 1_180_00, balanced: true });

    const week = (await owner.api('GET', '/api/finance/reports/weekly?week=2026-03-07')).body;
    expect(week.accounts.find((a: any) => a.accountId === account)).toMatchObject({ moneyOut: 50_00, closing: 1_250_00, balanced: true });
    expect(week.spending.find((r: any) => r.subcategory === 'main').thisWeek).toBe(50_00);

    const month = (await owner.api('GET', '/api/finance/reports/monthly?year=2026&month=2026-03')).body;
    expect(month.months.find((m: any) => m.month === '2026-03')).toMatchObject({ moneyIn: 300_00, moneyOut: 120_00 });
    expect(month.accounts.find((a: any) => a.accountId === account)).toMatchObject({ closing: 1_180_00, balanced: true });

    const budget = (await owner.api('GET', '/api/finance/budgets?month=2026-03')).body.find((b: any) => b.categoryId === cat.id);
    expect(budget.spent).toBe(120_00);
  });
});
