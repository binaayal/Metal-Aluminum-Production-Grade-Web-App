import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { key, resetDatabase, signedIn, startApp } from './helpers.js';
import { addDays, businessDay, weekStart } from '../src/lib/dates.js';

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof signedIn>>;
let finance: Awaited<ReturnType<typeof signedIn>>;
let staff: Awaited<ReturnType<typeof signedIn>>;
let cash: string;
let side: string;
let cat: { id: string; subId: string };

// A past week: Sunday 1 March – Saturday 7 March 2026
const WEEK = '2026-03-04';

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  [owner, finance, staff] = await Promise.all([signedIn(app, 'owner'), signedIn(app, 'finance'), signedIn(app, 'staff')]);
  const cats = (await owner.api('POST', '/api/finance/categories', { name: 'Report Cat', subcategories: ['steel', 'paint'] })).body;
  const c = cats.find((x: any) => x.name === 'Report Cat');
  cat = { id: c.id, subId: c.subcategories.find((s: any) => s.name === 'steel').id };

  cash = (await owner.api('POST', '/api/finance/accounts', { name: 'Cash box', type: 'cash', openingBalance: 1_000_00, openingDate: '2026-01-01' })).body.id;
  // Opened mid-week: its opening balance is its own line in that week
  side = (await owner.api('POST', '/api/finance/accounts', { name: 'Side bank', type: 'bank', openingBalance: 50_00, openingDate: '2026-03-04' })).body.id;

  const post = (path: string, body: object) => finance.api('POST', path, { ...body, idempotencyKey: key() });
  await post('/api/finance/expenses', { amount: 80_00, businessDate: '2026-02-25', accountId: cash, categoryId: cat.id, subcategoryId: cat.subId, paidBy: 'Abebe' }); // previous week
  await post('/api/finance/income', { amount: 500_00, businessDate: '2026-03-03', accountId: cash, paymentMethod: 'cash' });
  await post('/api/finance/expenses', { amount: 200_00, businessDate: '2026-03-04', accountId: cash, categoryId: cat.id, subcategoryId: cat.subId, paidBy: 'Abebe' });
  await post('/api/finance/transfers', { fromAccountId: cash, toAccountId: side, amount: 100_00, businessDate: '2026-03-05' });
});
afterAll(async () => {
  await app.close();
});

const weekly = async (week = WEEK) => (await finance.api('GET', `/api/finance/reports/weekly?week=${week}`)).body;

describe('weekly report (§1.7)', () => {
  it('runs Sunday to Saturday (settled on Saturday)', async () => {
    expect(await weekly()).toMatchObject({ weekStart: '2026-03-01', weekEnd: '2026-03-07', timezone: 'Africa/Addis_Ababa' });
    expect((await weekly('2026-03-07')).weekStart).toBe('2026-03-01'); // Saturday belongs to the same week
    expect((await weekly('2026-03-08')).weekStart).toBe('2026-03-08'); // Sunday starts the next
  });

  it('gives opening, money in, money out and closing per account, with transfers apart', async () => {
    const r = await weekly();
    const c = r.accounts.find((a: any) => a.accountId === cash);
    expect(c).toMatchObject({ opening: 920_00, moneyIn: 500_00, moneyOut: 200_00, transfersIn: 0, transfersOut: 100_00, closing: 1_120_00, balanced: true });
    const s = r.accounts.find((a: any) => a.accountId === side);
    expect(s).toMatchObject({ opening: 0, openedInPeriod: 50_00, transfersIn: 100_00, closing: 150_00, balanced: true });
    expect(r.transfers).toHaveLength(1);
    expect(r.transfers[0]).toMatchObject({ amount: 100_00, accountName: 'Cash box', toAccountName: 'Side bank' });
  });

  it('compares spending by category and subcategory with the previous week', async () => {
    const r = await weekly();
    expect(r.spending).toEqual([{ category: 'Report Cat', subcategory: 'steel', thisWeek: 200_00, previousWeek: 80_00, change: 120_00 }]);
    expect(r.spendingTotals).toEqual({ thisWeek: 200_00, previousWeek: 80_00 });
  });

  it('marks a week revised when entries dated in it were entered after it ended', async () => {
    // Everything above was entered today, long after March: that week is revised
    const r = await weekly();
    expect(r.revised).toBe(true);
    expect(r.revisions.lateEntries.length).toBeGreaterThanOrEqual(3);
  });

  it('is not revised when entries are made during the week, and lists corrections of earlier weeks', async () => {
    const today = businessDay();
    const thisWeek = await weekly(today);
    expect(thisWeek.revised).toBe(false);

    // Reversing a March expense today: it changes March (revised), and shows in this week's report
    const march = (await finance.api('GET', '/api/finance/entries?kind=expense&from=2026-03-01&to=2026-03-31')).body.items[0];
    await owner.api('POST', `/api/finance/entries/${march.id}/reverse`, { reason: 'Billed twice', idempotencyKey: key() });
    const after = await weekly(today);
    expect(after.revisions.changedEarlier.map((e: any) => e.reversalOfId)).toContain(march.id);
    expect(after.revised).toBe(false);
  });

  it('lists pending approvals, approved expenses without receipts, bills and customer balances', async () => {
    const today = businessDay();
    await staff.api('POST', '/api/finance/expenses', { amount: 40_00, businessDate: today, accountId: cash, categoryId: cat.id, subcategoryId: cat.subId, paidBy: 'Staff', idempotencyKey: key() });
    await finance.api('POST', '/api/finance/expenses', { amount: 30_00, businessDate: today, accountId: cash, categoryId: cat.id, subcategoryId: cat.subId, paidBy: 'Abebe', idempotencyKey: key() });
    const r = await weekly(today);
    expect(r.pendingApprovals.map((e: any) => e.amount)).toContain(40_00);
    expect(r.missingReceipts.map((e: any) => e.amount)).toContain(30_00);
    expect(r.bills).toHaveProperty('overdue');
    expect(r.customerBalances).toHaveProperty('totalOutstanding');
    expect(r.budgets.month).toBe(today.slice(0, 7));
  });
});

describe('monthly report (§1.6): cash basis', () => {
  it('shows money in minus money out per month, excluding transfers, labelled cash basis', async () => {
    const r = (await finance.api('GET', '/api/finance/reports/monthly?year=2026&month=2026-03')).body;
    expect(r.basis).toBe('cash');
    expect(r.months).toHaveLength(12);
    const march = r.months.find((m: any) => m.month === '2026-03');
    // The March expense (200) was reversed above, so March is corrected and marked revised
    expect(march).toMatchObject({ moneyIn: 500_00, moneyOut: 0, profit: 500_00, revised: true });
    expect(r.months.find((m: any) => m.month === '2026-02')).toMatchObject({ moneyOut: 80_00, profit: -80_00 });
    expect(r.spendingByCategory).toEqual([]); // March spending netted to zero by the reversal
  });

  it('gives month-end account balances', async () => {
    const r = (await finance.api('GET', '/api/finance/reports/monthly?year=2026&month=2026-03')).body;
    expect(r.accounts.find((a: any) => a.accountId === side)).toMatchObject({ closing: 150_00, balanced: true });
  });
});

describe('CSV export', () => {
  it('exports the weekly report as a CSV download', async () => {
    const res = await app.inject({ method: 'GET', url: `/api/finance/reports/weekly?week=${WEEK}&format=csv`, headers: { cookie: finance.cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/csv/);
    expect(res.headers['content-disposition']).toBe('attachment; filename="weekly-report-2026-03-01.csv"');
    expect(res.body).toContain('Weekly finance report 2026-03-01 to 2026-03-07');
    // The 200.00 March expense was reversed earlier in this file, so money out nets to zero
    expect(res.body).toContain('Cash box,920.00,0.00,500.00,0.00,0.00,100.00,1320.00');
    expect(res.body).toContain('REVISED');
  });

  it('labels the monthly CSV as cash basis', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/finance/reports/monthly?year=2026&format=csv', headers: { cookie: finance.cookie } });
    expect(res.body).toContain('CASH BASIS');
    expect(res.body).toContain('2026-03,500.00,0.00,500.00,yes');
  });

  it('neutralises spreadsheet formulas typed into notes', async () => {
    await finance.api('POST', '/api/finance/transfers', { fromAccountId: cash, toAccountId: side, amount: 1_00, businessDate: '2026-03-06', description: '=HYPERLINK("http://evil.example","x")', idempotencyKey: key() });
    const res = await app.inject({ method: 'GET', url: `/api/finance/reports/weekly?week=${WEEK}&format=csv`, headers: { cookie: finance.cookie } });
    expect(res.body).toContain(`"'=HYPERLINK(""http://evil.example"",""x"")"`);
    expect(res.body).not.toMatch(/(^|,)=HYPERLINK/m);
  });
});

describe('report access', () => {
  it('is limited to owner and finance', async () => {
    expect((await staff.api('GET', '/api/finance/reports/weekly')).status).toBe(403);
    expect((await staff.api('GET', '/api/finance/reports/monthly?year=2026')).status).toBe(403);
    expect((await owner.api('GET', '/api/finance/reports/monthly?year=2026')).status).toBe(200);
  });

  it('defaults to the current week in Addis Ababa time', async () => {
    const r = await weekly('');
    expect(r.weekStart).toBe(weekStart(businessDay()));
    expect(r.weekEnd).toBe(addDays(weekStart(businessDay()), 6));
  });
});
