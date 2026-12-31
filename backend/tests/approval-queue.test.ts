import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { key, resetDatabase, signedIn, startApp, uid } from './helpers.js';
import { businessDay } from '../src/lib/dates.js';

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof signedIn>>;
let finance: Awaited<ReturnType<typeof signedIn>>;
let staffA: Awaited<ReturnType<typeof signedIn>>;
let staffB: Awaited<ReturnType<typeof signedIn>>;
let accountId: string;
let catX: { id: string; subId: string };
let catY: { id: string; subId: string };

async function newCategory() {
  const name = `Cat ${uid()}`;
  const cats = (await owner.api('POST', '/api/finance/categories', { name, subcategories: ['main'] })).body;
  const c = cats.find((x: any) => x.name === name);
  return { id: c.id, subId: c.subcategories[0].id };
}
const MONTH = businessDay().slice(0, 7);
const submit = (who: typeof owner, cat: { id: string; subId: string }, amount: number, extra: object = {}) =>
  who.api('POST', '/api/finance/expenses', { amount, businessDate: businessDay(), categoryId: cat.id, subcategoryId: cat.subId, paidBy: who.user.name, idempotencyKey: key(), ...extra });
const queue = async (query = '') => (await finance.api('GET', `/api/finance/approvals${query}`)).body;

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  [owner, finance, staffA, staffB] = await Promise.all([signedIn(app, 'owner'), signedIn(app, 'finance'), signedIn(app, 'staff'), signedIn(app, 'staff')]);
  accountId = (await owner.api('POST', '/api/finance/accounts', { name: `Cash ${uid()}`, type: 'cash', openingBalance: 100_000_00, openingDate: '2026-01-01' })).body.id;
  [catX, catY] = [await newCategory(), await newCategory()];
  await owner.api('PUT', '/api/finance/budgets', { categoryId: catY.id, month: MONTH, amount: 100_00 });

  await submit(staffA, catX, 300_00, { accountId }); // created_at is immutable, so order of entry is the age order
  await submit(staffB, catY, 250_00, { accountId }); // over catY's 100.00 budget
  await submit(staffA, catX, 120_00, { reimburse: true });
});
afterAll(async () => {
  await app.close();
});

describe('approval queue (Phase 2 priority 2)', () => {
  it('lists what waits for a decision, oldest first, with totals and budget impact', async () => {
    const q = await queue();
    expect(q).toMatchObject({ tab: 'pending', count: 3, totalAmount: 670_00, truncated: false });
    expect(q.items.map((e: any) => e.amount)).toEqual([300_00, 250_00, 120_00]);
    expect(q.items.every((e: any) => e.daysWaiting === 0)).toBe(true);
    expect(q.items.find((e: any) => e.amount === 250_00).budgetImpact.exceeds).toBe(true);
    expect(q.filters.people.map((p: any) => p.id).sort()).toEqual([staffA.user.id, staffB.user.id].sort());
    expect(q.filters.categories).toHaveLength(2);
  });

  it('filters by submitter, category and over-budget, keeping the filter choices', async () => {
    const byA = await queue(`?submittedBy=${staffA.user.id}`);
    expect(byA.items.map((e: any) => e.amount)).toEqual([300_00, 120_00]);
    expect(byA.filters.people).toHaveLength(2);
    expect((await queue(`?categoryId=${catY.id}`)).items.map((e: any) => e.amount)).toEqual([250_00]);
    expect((await queue('?overBudget=true')).items.map((e: any) => e.amount)).toEqual([250_00]);
  });

  it('groups approved claims to pay back by person, with totals', async () => {
    const claimA = (await queue()).items.find((e: any) => e.reimburse);
    await finance.api('POST', `/api/finance/entries/${claimA.id}/approve`, {});
    await submit(finance, catX, 80_00, { reimburse: true, paidBy: 'Hana (driver)' }); // approved at once
    await submit(owner, catX, 20_00, { reimburse: true, paidBy: 'Hana (driver)' });
    const q = await queue('?tab=to-pay');
    expect(q.count).toBe(3);
    expect(q.totalAmount).toBe(220_00);
    const hana = q.groups.find((g: any) => g.paidBy === 'Hana (driver)');
    expect(hana).toMatchObject({ count: 2, total: 100_00 });
    expect(q.groups.find((g: any) => g.paidBy === staffA.user.name)).toMatchObject({ count: 1, total: 120_00 });
  });

  it('lists recent rejections with their reasons', async () => {
    const first = (await queue()).items[0];
    await finance.api('POST', `/api/finance/entries/${first.id}/reject`, { reason: 'Duplicate of last week' });
    const q = await queue('?tab=rejected');
    expect(q.items[0]).toMatchObject({ id: first.id, rejectionReason: 'Duplicate of last week' });
  });

  it('puts claims awaiting payment in the weekly report and its CSV', async () => {
    const r = (await finance.api('GET', '/api/finance/reports/weekly')).body;
    expect(r.claimsToPay.total).toBe(220_00);
    const csv = await app.inject({ method: 'GET', url: '/api/finance/reports/weekly?format=csv', headers: { cookie: finance.cookie } });
    expect(csv.body).toContain('Approved claims to pay back');
    expect(csv.body).toContain('Hana (driver)');
  });

  it('is limited to owner and finance; staff filter their own expenses by status', async () => {
    expect((await staffA.api('GET', '/api/finance/approvals')).status).toBe(403);
    expect((await owner.api('GET', '/api/finance/approvals?tab=to-pay')).status).toBe(200);
    expect((await finance.api('GET', '/api/finance/approvals?tab=nope')).status).toBe(400);
    const mine = (await staffA.api('GET', '/api/finance/entries?kind=expense&status=approved')).body.items;
    expect(mine.every((e: any) => e.createdBy === staffA.user.id && e.status === 'approved')).toBe(true);
    expect(mine).toHaveLength(1);
  });
});
