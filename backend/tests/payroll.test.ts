import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { key, prisma, resetDatabase, signedIn, startApp } from './helpers.js';

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof signedIn>>;
let finance: Awaited<ReturnType<typeof signedIn>>;
let staff: Awaited<ReturnType<typeof signedIn>>;
let cash: string;
let workerId: string;

const worker = async (id = workerId) => (await finance.api('GET', '/api/finance/workers')).body.find((w: any) => w.id === id);
const records = async (id = workerId) => (await finance.api('GET', `/api/finance/workers/${id}/records`)).body;
const advance = (who: typeof owner, amount: number, givenOn = '2026-05-12', extra: object = {}, id = workerId) =>
  who.api('POST', `/api/finance/workers/${id}/advances`, { amount, givenOn, accountId: cash, idempotencyKey: key(), ...extra });
const pay = (who: typeof owner, gross: number, deduct: number, extra: object = {}, id = workerId) =>
  who.api('POST', `/api/finance/workers/${id}/payments`, { gross, deduct, periodStart: '2026-05-10', periodEnd: '2026-05-16', paidOn: '2026-05-16', accountId: cash, idempotencyKey: key(), ...extra });

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  [owner, finance, staff] = await Promise.all([signedIn(app, 'owner'), signedIn(app, 'finance'), signedIn(app, 'staff')]);
  cash = (await owner.api('POST', '/api/finance/accounts', { name: 'Workshop cash', type: 'cash', openingBalance: 100_000_00, openingDate: '2026-01-01' })).body.id;
  const w = await finance.api('POST', '/api/finance/workers', { name: 'Tesfaye', phone: '0911000000', payPeriod: 'weekly', rate: 2_000_00 });
  expect(w.status).toBe(201);
  workerId = w.body.id;
});
afterAll(async () => {
  await app.close();
});

describe('payroll and advances (S.3)', () => {
  it('keeps a list of workers with a weekly or monthly rate; finance and owner only', async () => {
    expect(await worker()).toMatchObject({ name: 'Tesfaye', payPeriod: 'weekly', rate: 2_000_00, active: true, outstandingAdvances: 0, lastPay: null });
    expect((await finance.api('POST', '/api/finance/workers', { name: ' tesfaye ', payPeriod: 'monthly', rate: 1_00 })).status).toBe(400); // same name
    expect((await staff.api('GET', '/api/finance/workers')).status).toBe(403);
    expect((await staff.api('POST', '/api/finance/workers', { name: 'Someone', payPeriod: 'weekly', rate: 1_00 })).status).toBe(403);
    expect((await finance.api('PATCH', `/api/finance/workers/${workerId}`, { rate: 2_200_00 })).body.rate).toBe(2_200_00);
  });

  it('records an advance as a salary expense from the account it came from', async () => {
    const res = await advance(finance, 500_00);
    expect(res.status).toBe(201);
    expect((await worker()).outstandingAdvances).toBe(500_00);
    const [r] = await records();
    expect(r).toMatchObject({ kind: 'advance', amount: 500_00, paidOn: '2026-05-12', entryStatus: 'posted', accountName: 'Workshop cash', voided: false });
    const entry = (await finance.api('GET', `/api/finance/entries/${r.entryId}`)).body;
    expect(entry).toMatchObject({ kind: 'expense', amount: 500_00, businessDate: '2026-05-12', categoryName: 'Salaries and wages', subcategoryName: 'salaries', description: 'Advance to Tesfaye', paidBy: finance.user.name });
  });

  it('deducts advances from the pay; only the net leaves the account', async () => {
    const res = await pay(finance, 2_200_00, 500_00);
    expect(res.status).toBe(201);
    const w = await worker();
    expect(w.outstandingAdvances).toBe(0);
    expect(w.lastPay).toEqual({ periodStart: '2026-05-10', periodEnd: '2026-05-16', paidOn: '2026-05-16' });
    const [r] = await records();
    expect(r).toMatchObject({ kind: 'pay', amount: 2_200_00, deducted: 500_00, net: 1_700_00, periodStart: '2026-05-10', periodEnd: '2026-05-16' });
    const entry = (await finance.api('GET', `/api/finance/entries/${r.entryId}`)).body;
    expect(entry).toMatchObject({ amount: 1_700_00, description: 'Pay for Tesfaye, 2026-05-10 to 2026-05-16' });
  });

  it('refuses to deduct more than is outstanding or more than the pay', async () => {
    const over = await pay(finance, 2_200_00, 1_00);
    expect(over.status).toBe(400);
    expect(over.body.error.message).toBe('Only ETB 0.00 of advances is outstanding for this worker.');
    expect((await pay(finance, 100_00, 200_00)).status).toBe(400);
    expect((await pay(finance, 100_00, 0, { periodStart: '2026-05-20', periodEnd: '2026-05-10' })).status).toBe(400);
    expect((await pay(finance, 100_00, 0, { accountId: undefined })).status).toBe(400); // money leaves: which account?
  });

  it('pays with no money moving when advances cover it all, and can cancel that pay', async () => {
    await advance(finance, 300_00);
    const covered = await pay(finance, 300_00, 300_00, { accountId: undefined });
    expect(covered.status).toBe(201);
    const [r] = await records();
    expect(r).toMatchObject({ kind: 'pay', net: 0, entryId: null });
    expect((await worker()).outstandingAdvances).toBe(0);

    expect((await finance.api('POST', `/api/finance/payroll/${r.id}/void`, { reason: 'Wrong week' })).status).toBe(200);
    expect((await worker()).outstandingAdvances).toBe(300_00); // the advance is owed again
    expect((await records()).find((x: any) => x.id === r.id)).toMatchObject({ voided: true, voidReason: 'voided' });
    expect((await finance.api('POST', `/api/finance/payroll/${r.id}/void`, { reason: 'Wrong week' })).status).toBe(409);
    const moved = (await records()).find((x: any) => x.kind === 'pay' && x.entryId);
    const refuse = await finance.api('POST', `/api/finance/payroll/${moved.id}/void`, { reason: 'Nope' });
    expect(refuse.status).toBe(400);
    expect(refuse.body.error.message).toContain('reverse its expense');
  });

  it('stops counting an advance whose expense is reversed', async () => {
    const before = (await worker()).outstandingAdvances;
    await advance(finance, 400_00);
    const r = (await records()).find((x: any) => x.kind === 'advance' && x.amount === 400_00);
    expect((await worker()).outstandingAdvances).toBe(before + 400_00);
    expect((await owner.api('POST', `/api/finance/entries/${r.entryId}/reverse`, { reason: 'Typed twice', idempotencyKey: key() })).status).toBe(201);
    expect((await worker()).outstandingAdvances).toBe(before);
    expect((await records()).find((x: any) => x.id === r.id)).toMatchObject({ voided: true, voidReason: 'reversed' });
  });

  it('follows the budget rules: over budget goes to the owner, and a rejected advance stops counting', async () => {
    const salaries = (await finance.api('GET', '/api/finance/categories')).body.find((c: any) => c.name === 'Salaries and wages');
    await owner.api('PUT', '/api/finance/budgets', { categoryId: salaries.id, month: '2026-05', amount: 1_00 });
    const before = (await worker()).outstandingAdvances;

    await advance(finance, 250_00);
    const pending = (await records()).find((x: any) => x.kind === 'advance' && x.amount === 250_00);
    expect(pending.entryStatus).toBe('pending'); // finance over budget: waits for the owner
    expect((await worker()).outstandingAdvances).toBe(before + 250_00);
    expect((await owner.api('POST', `/api/finance/entries/${pending.entryId}/reject`, { reason: 'Not agreed' })).status).toBe(200);
    expect((await worker()).outstandingAdvances).toBe(before);
    expect((await records()).find((x: any) => x.id === pending.id)).toMatchObject({ voided: true, voidReason: 'rejected' });

    const noReason = await advance(owner, 100_00);
    expect(noReason.status).toBe(400);
    expect(noReason.body.error.code).toBe('OVER_BUDGET');
    expect((await advance(owner, 100_00, '2026-05-12', { overBudgetReason: 'Family emergency' })).status).toBe(201);
    await owner.api('PUT', '/api/finance/budgets', { categoryId: salaries.id, month: '2026-05', amount: 100_000_00 });
  });

  it('is safe to retry, and two pays at once can\'t deduct one advance twice', async () => {
    const fresh = (await finance.api('POST', '/api/finance/workers', { name: 'Almaz', payPeriod: 'monthly', rate: 8_000_00 })).body.id;
    const k = key();
    const first = await advance(finance, 1_000_00, '2026-05-12', { idempotencyKey: k }, fresh);
    const retry = await advance(finance, 1_000_00, '2026-05-12', { idempotencyKey: k }, fresh);
    expect([first.status, retry.status]).toEqual([201, 200]);
    expect(await records(fresh)).toHaveLength(1);

    const both = await Promise.all([pay(finance, 1_000_00, 1_000_00, { accountId: undefined }, fresh), pay(finance, 1_000_00, 1_000_00, { accountId: undefined }, fresh)]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 400]);
    expect((await worker(fresh)).outstandingAdvances).toBe(0);
  });

  it('counts in the Saturday settlement, and a settled week locks it', async () => {
    await prisma.user.update({ where: { id: owner.user.id }, data: { isPartner: true } });
    const week = (await finance.api('GET', '/api/finance/settlements/week?week=2026-05-12')).body;
    expect(week.totals.expenses).toBeGreaterThanOrEqual(500_00 + 1_700_00);
    expect((await finance.api('POST', '/api/finance/settlements/close', { weekStart: '2026-05-10' })).status).toBe(200);
    const locked = await advance(finance, 10_00, '2026-05-13');
    expect(locked.status).toBe(409);
    expect(locked.body.error.code).toBe('WEEK_SETTLED');
    expect((await advance(finance, 10_00, '2026-05-18')).status).toBe(201); // next week is open
  });

  it('never edits or deletes payroll history', async () => {
    const [r] = await records();
    await expect(prisma.payrollRecord.update({ where: { id: r.id }, data: { note: 'changed' } })).rejects.toThrow(/cannot be changed/);
    await expect(prisma.payrollRecord.delete({ where: { id: r.id } })).rejects.toThrow(/cannot be changed/);
  });
});
