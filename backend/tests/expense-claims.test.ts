import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { key, prisma, resetDatabase, signedIn, startApp, uid } from './helpers.js';
import { addDays, businessDay } from '../src/lib/dates.js';

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof signedIn>>;
let finance: Awaited<ReturnType<typeof signedIn>>;
let finance2: Awaited<ReturnType<typeof signedIn>>;
let staff: Awaited<ReturnType<typeof signedIn>>;
let accountId: string;

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  [owner, finance, finance2, staff] = await Promise.all([signedIn(app, 'owner'), signedIn(app, 'finance'), signedIn(app, 'finance'), signedIn(app, 'staff')]);
  accountId = (await owner.api('POST', '/api/finance/accounts', { name: `Cash ${uid()}`, type: 'cash', openingBalance: 100_000_00, openingDate: '2026-01-01' })).body.id;
});
afterAll(async () => {
  await app.close();
});

async function newCategory() {
  const name = `Cat ${uid()}`;
  const cats = (await owner.api('POST', '/api/finance/categories', { name, subcategories: ['main'] })).body;
  const c = cats.find((x: any) => x.name === name);
  return { id: c.id, subId: c.subcategories[0].id };
}
const SPENT = '2026-03-10';
const claim = async (who: typeof owner, amount = 500_00, extra: object = {}) => {
  const cat = await newCategory();
  return who.api('POST', '/api/finance/expenses', {
    amount, businessDate: SPENT, reimburse: true, categoryId: cat.id, subcategoryId: cat.subId, paidBy: 'Abebe (welder)', idempotencyKey: key(), ...extra,
  });
};
const pay = (who: typeof owner, entryIds: string[], extra: object = {}) =>
  who.api('POST', '/api/finance/claims/pay', { entryIds, accountId, paidOn: '2026-03-20', paymentMethod: 'cash', ...extra });
const balance = async () => (await owner.api('GET', '/api/finance/accounts')).body.find((a: any) => a.id === accountId).balance;

describe('out-of-pocket claims: record → approve → pay', () => {
  it('records a staff claim with no account, pending, affecting nothing', async () => {
    const before = await balance();
    const res = await claim(staff);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'pending', reimburse: true, accountId: null, spentOn: SPENT, businessDate: SPENT });
    expect(await balance()).toBe(before);
  });

  it('approves into "approved, awaiting payment" without touching balances; paying posts it on the payment date', async () => {
    const before = await balance();
    const c = (await claim(staff, 700_00)).body;
    const approved = (await finance.api('POST', `/api/finance/entries/${c.id}/approve`, {})).body;
    expect(approved).toMatchObject({ status: 'approved', accountId: null, approvedByName: finance.user.name });
    expect(await balance()).toBe(before);

    const res = await pay(finance, [c.id]);
    expect(res.status).toBe(201);
    expect(res.body.paid[0]).toMatchObject({
      status: 'posted', accountId, businessDate: '2026-03-20', spentOn: SPENT, paymentMethod: 'cash', reimbursedByName: finance.user.name,
    });
    expect(await balance()).toBe(before - 700_00);
  });

  it('lets owner and finance record a claim that is approved at once (but not paid)', async () => {
    const c = (await claim(finance)).body;
    expect(c).toMatchObject({ status: 'approved', approvedByName: finance.user.name, accountId: null });
  });

  it('pays several claims in one step, and treats a repeated request as already done', async () => {
    const ids = [(await claim(owner, 100_00)).body.id, (await claim(owner, 200_00)).body.id];
    const before = await balance();
    const first = await pay(finance, ids);
    expect(first.status).toBe(201);
    expect(first.body.paid).toHaveLength(2);
    const again = await pay(finance, ids);
    expect(again.status).toBe(200);
    expect(again.body.replayed).toBe(true);
    expect(await balance()).toBe(before - 300_00);
    // A different payment of the same claims is a conflict, not a replay
    expect((await pay(finance, ids, { paidOn: '2026-03-21' })).status).toBe(409);
  });

  it('pays a claim only once under concurrent requests', async () => {
    const id = (await claim(owner)).body.id;
    const results = await Promise.all([pay(finance, [id]), pay(finance2, [id])]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it('refuses paying pending, rejected or someone-else-blocked claims, and keeps the batch all-or-nothing', async () => {
    const pending = (await claim(staff)).body;
    expect((await pay(finance, [pending.id])).status).toBe(409);

    const rejected = (await claim(staff)).body;
    await finance.api('POST', `/api/finance/entries/${rejected.id}/reject`, { reason: 'No receipt' });
    expect((await pay(finance, [rejected.id])).status).toBe(409);

    // Finance can't pay back their own claim; the owner or another finance user can
    const own = (await claim(finance)).body;
    expect((await pay(finance, [own.id])).status).toBe(403);
    const ok = (await claim(owner)).body;
    const before = await balance();
    expect((await pay(finance, [ok.id, own.id])).status).toBe(403); // whole batch refused
    expect(await balance()).toBe(before);
    expect((await pay(finance2, [own.id])).status).toBe(201);
  });

  it('refuses a payment before the spend date, in the future, or before the account opened', async () => {
    const c = (await claim(owner)).body;
    expect((await pay(finance, [c.id], { paidOn: '2026-03-09' })).status).toBe(400);
    expect((await pay(finance, [c.id], { paidOn: addDays(businessDay(), 1) })).status).toBe(400);
    const late = (await owner.api('POST', '/api/finance/accounts', { name: `New ${uid()}`, type: 'bank', openingBalance: 0, openingDate: '2026-06-01' })).body.id;
    expect((await pay(finance, [c.id], { accountId: late })).status).toBe(400);
  });

  it('refuses a claim with an account, or an ordinary expense without one', async () => {
    expect((await claim(staff, 100_00, { accountId })).status).toBe(400);
    const cat = await newCategory();
    const res = await staff.api('POST', '/api/finance/expenses', { amount: 100_00, businessDate: SPENT, categoryId: cat.id, subcategoryId: cat.subId, paidBy: 'Abebe', idempotencyKey: key() });
    expect(res.status).toBe(400);
  });

  it('counts approved, unpaid claims as committed in the budget of the month they were spent', async () => {
    const cat = await newCategory();
    await owner.api('PUT', '/api/finance/budgets', { categoryId: cat.id, month: '2026-03', amount: 1_000_00 });
    const c = (await owner.api('POST', '/api/finance/expenses', {
      amount: 400_00, businessDate: SPENT, reimburse: true, categoryId: cat.id, subcategoryId: cat.subId, paidBy: 'Abebe', idempotencyKey: key(),
    })).body;
    const row = async (month: string) => (await owner.api('GET', `/api/finance/budgets?month=${month}`)).body.find((b: any) => b.categoryId === cat.id);
    expect(await row('2026-03')).toMatchObject({ spent: 0, committed: 400_00 });
    await pay(finance, [c.id], { paidOn: '2026-04-02' }); // paid next month: spent in April (cash basis)
    expect(await row('2026-03')).toMatchObject({ spent: 0, committed: 0 });
    expect((await row('2026-04')).spent).toBe(400_00);
  });

  it('blocks paying a claim with a staff role, and lists approved claims for finance', async () => {
    const c = (await claim(owner)).body;
    expect((await pay(staff, [c.id])).status).toBe(403);
    const list = (await finance.api('GET', '/api/finance/entries?status=approved&limit=200')).body.items.map((e: any) => e.id);
    expect(list).toContain(c.id);
  });

  it('marks a past period revised when a claim is paid back into it late', async () => {
    const c = (await claim(owner)).body;
    await pay(finance, [c.id], { paidOn: '2026-03-20' }); // dated in March, paid today
    const week = (await finance.api('GET', '/api/finance/reports/weekly?week=2026-03-20')).body;
    expect(week.revised).toBe(true);
    expect(week.revisions.lateEntries.map((e: any) => e.id)).toContain(c.id);
  });

  it('keeps claims tamper-proof in the database', async () => {
    const approved = (await claim(owner)).body;
    // An approved claim can't be edited, only paid
    await expect(prisma.financeEntry.update({ where: { id: approved.id }, data: { amount: 1n } })).rejects.toThrow();
    await expect(prisma.financeEntry.update({ where: { id: approved.id }, data: { status: 'rejected' } })).rejects.toThrow();
    // Not posted without a payment record, and never an approved non-claim
    await expect(prisma.financeEntry.update({ where: { id: approved.id }, data: { status: 'posted', accountId } })).rejects.toThrow();
    const cat = await newCategory();
    const pendingOrdinary = await staff.api('POST', '/api/finance/expenses', {
      amount: 10_00, businessDate: SPENT, accountId, categoryId: cat.id, subcategoryId: cat.subId, paidBy: 'Abebe', idempotencyKey: key(),
    });
    expect(pendingOrdinary.body.status).toBe('pending');
    await expect(prisma.financeEntry.update({ where: { id: pendingOrdinary.body.id }, data: { status: 'approved' } })).rejects.toThrow();
    // Once paid, it's immutable like any posted entry
    const paid = (await pay(finance, [approved.id])).body.paid[0];
    await expect(prisma.financeEntry.update({ where: { id: paid.id }, data: { businessDate: new Date('2026-03-21') } })).rejects.toThrow();
  });

  it('reverses a paid claim like any posted expense', async () => {
    const c = (await claim(owner, 250_00)).body;
    await pay(finance, [c.id]);
    const before = await balance();
    const rev = await owner.api('POST', `/api/finance/entries/${c.id}/reverse`, { reason: 'Paid twice', idempotencyKey: key() });
    expect(rev.status).toBe(201);
    expect(rev.body).toMatchObject({ amount: -250_00, accountId, reimburse: false });
    expect(await balance()).toBe(before + 250_00);
  });
});
