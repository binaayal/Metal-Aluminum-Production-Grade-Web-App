import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createUser, key, login, client, prisma, resetDatabase, signedIn, startApp } from './helpers.js';
import { addDays, businessDay, weekStart } from '../src/lib/dates.js';
import { splitEvenly, transfersFor } from '../src/modules/finance/settlement.js';

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof signedIn>>; // not a partner: runs the books
let finance: Awaited<ReturnType<typeof signedIn>>;
let staff: Awaited<ReturnType<typeof signedIn>>;
let abebe: { id: string; api: ReturnType<typeof client> };
let kebede: { id: string; api: ReturnType<typeof client> };
let abebeCbe: string;
let kebedeTelebirr: string;
let sharedCash: string;
let cat: { id: string; subId: string };

// A past week: Sunday 5 April – Saturday 11 April 2026
const SUN = '2026-04-05';
const SAT = '2026-04-11';

const post = (who: { api: ReturnType<typeof client> }, path: string, body: object) => who.api('POST', path, { ...body, idempotencyKey: key() });
const income = (who: { api: ReturnType<typeof client> }, accountId: string, amount: number, businessDate: string) =>
  post(who, '/api/finance/income', { amount, businessDate, accountId, paymentMethod: 'cash' });
const expense = (who: { api: ReturnType<typeof client> }, accountId: string, amount: number, businessDate: string) =>
  post(who, '/api/finance/expenses', { amount, businessDate, accountId, categoryId: cat.id, subcategoryId: cat.subId, paidBy: 'Workshop' });
const week = async (day = SUN, who = finance) => (await who.api('GET', `/api/finance/settlements/week?week=${day}`)).body;

async function partner(name: string) {
  const user = await createUser('owner');
  await prisma.user.update({ where: { id: user.id }, data: { name } });
  expect((await owner.api('PATCH', `/api/users/${user.id}`, { isPartner: true })).status).toBe(200);
  const { cookie } = await login(app, user.email, user.password);
  return { id: user.id, api: client(app, cookie) };
}

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  [owner, finance, staff] = await Promise.all([signedIn(app, 'owner'), signedIn(app, 'finance'), signedIn(app, 'staff')]);
  abebe = await partner('Abebe');
  kebede = await partner('Kebede');
  const cats = (await owner.api('POST', '/api/finance/categories', { name: 'Workshop', subcategories: ['steel'] })).body;
  const c = cats.find((x: any) => x.name === 'Workshop');
  cat = { id: c.id, subId: c.subcategories[0].id };
  const account = async (name: string, holderId: string | null) =>
    (await owner.api('POST', '/api/finance/accounts', { name, type: 'bank', openingBalance: 0, openingDate: '2026-01-01', holderId })).body.id as string;
  abebeCbe = await account('Abebe – CBE', abebe.id);
  kebedeTelebirr = await account('Kebede – Telebirr', kebede.id);
  sharedCash = await account('Workshop cash', null);

  // The client's example: Abebe spent a lot and collected little, Kebede collected a lot
  await income(abebe, abebeCbe, 100_00, '2026-04-06');
  await expense(abebe, abebeCbe, 300_00, '2026-04-07');
  await income(kebede, kebedeTelebirr, 500_00, SUN);
  await expense(kebede, kebedeTelebirr, 50_00, SAT);
  await income(owner, sharedCash, 40_00, '2026-04-08'); // whoever types it, it's the account that counts
  await expense(owner, sharedCash, 10_00, '2026-04-08');
  await post(abebe, '/api/finance/transfers', { fromAccountId: abebeCbe, toAccountId: kebedeTelebirr, amount: 70_00, businessDate: '2026-04-09' }); // not income
  await income(kebede, kebedeTelebirr, 999_00, '2026-04-04'); // Saturday before: previous week
  await income(kebede, kebedeTelebirr, 888_00, '2026-04-12'); // Sunday after: next week
});
afterAll(async () => {
  await app.close();
});

describe('Saturday settlement (S.1)', () => {
  it('shows each partner\'s income and expenses, the profit split in half, and who sends whom how much', async () => {
    const s = await week('2026-04-08');
    expect(s).toMatchObject({ weekStart: SUN, weekEnd: SAT, status: 'open', pendingApprovals: 0, ended: true });
    expect(s.totals).toEqual({ income: 640_00, expenses: 360_00, profit: 280_00 });
    expect(s.partners).toEqual([
      { userId: abebe.id, name: 'Abebe', income: 100_00, expenses: 300_00, net: -200_00, profitShare: 140_00, settlement: -325_00 },
      { userId: kebede.id, name: 'Kebede', income: 500_00, expenses: 50_00, net: 450_00, profitShare: 140_00, settlement: 325_00 },
    ]);
    expect(s.shared).toEqual({ income: 40_00, expenses: 10_00, net: 30_00, accounts: ['Workshop cash'] });
    expect(s.transfers).toEqual([{ fromUserId: kebede.id, fromName: 'Kebede', toUserId: abebe.id, toName: 'Abebe', amount: 325_00 }]);
    // After the transfer each holds 125.00, plus half the shared 30.00 = their 140.00 share
  });

  it('runs Sunday to Saturday', async () => {
    expect((await week(SAT)).weekStart).toBe(SUN);
    expect((await week('2026-04-12')).weekStart).toBe('2026-04-12');
    expect((await week('2026-04-04')).partners.find((p: any) => p.name === 'Kebede').income).toBe(999_00);
  });

  it('splits odd santim exactly and pays in the fewest transfers', () => {
    expect(splitEvenly(101, 2)).toEqual([51, 50]);
    expect(splitEvenly(-101, 2)).toEqual([-50, -51]); // a loss splits exactly too
    expect(splitEvenly(100, 3)).toEqual([34, 33, 33]);
    expect(transfersFor([{ userId: 'a', name: 'A', settlement: 50 }, { userId: 'b', name: 'B', settlement: -30 }, { userId: 'c', name: 'C', settlement: -20 }])).toEqual([
      { fromUserId: 'a', fromName: 'A', toUserId: 'b', toName: 'B', amount: 30 },
      { fromUserId: 'a', fromName: 'A', toUserId: 'c', toName: 'C', amount: 20 },
    ]);
  });

  it('is for the owner and finance only; only a partner can hold an account, and only an owner decides that', async () => {
    expect((await staff.api('GET', `/api/finance/settlements/week?week=${SUN}`)).status).toBe(403);
    expect((await staff.api('POST', '/api/finance/settlements/close', { weekStart: SUN })).status).toBe(403);
    const notPartner = await owner.api('POST', '/api/finance/accounts', { name: 'Someone', type: 'cash', openingBalance: 0, openingDate: '2026-01-01', holderId: finance.user.id });
    expect(notPartner.status).toBe(400);
    expect(notPartner.body.error.fields.holderId).toBe('Not a partner');
    expect((await finance.api('PATCH', `/api/finance/accounts/${sharedCash}`, { holderId: abebe.id })).status).toBe(403);
    const unmark = await owner.api('PATCH', `/api/users/${abebe.id}`, { isPartner: false });
    expect(unmark.status).toBe(400);
    expect(unmark.body.error.message).toContain('Abebe – CBE');
    expect((await finance.api('GET', '/api/finance/partners')).body.map((p: any) => p.name)).toEqual(['Abebe', 'Kebede']);
  });

  it('can\'t close a week before its Saturday, or while an expense dated in it waits for approval', async () => {
    const future = weekStart(addDays(businessDay(), 7));
    const early = await finance.api('POST', '/api/finance/settlements/close', { weekStart: future });
    expect(early.status).toBe(400);
    expect(early.body.error.message).toContain('it can be closed from then');
    expect((await finance.api('POST', '/api/finance/settlements/close', { weekStart: '2026-04-06' })).status).toBe(400); // not a Sunday

    const waiting = (await post(staff, '/api/finance/expenses', { amount: 5_00, businessDate: '2026-04-09', accountId: sharedCash, categoryId: cat.id, subcategoryId: cat.subId, paidBy: 'Helper' })).body;
    expect(waiting.status).toBe('pending');
    const blocked = await finance.api('POST', '/api/finance/settlements/close', { weekStart: SUN });
    expect(blocked.status).toBe(400);
    expect(blocked.body.error.message).toContain('1 expense(s) dated this week still wait for approval');
    expect((await week()).pendingApprovals).toBe(1);
    await finance.api('POST', `/api/finance/entries/${waiting.id}/reject`, { reason: 'Not ours' });
  });

  it('closes the week: saves the figures and locks the money dated in it', async () => {
    // A claim spent this week, approved but not yet paid back: it counts when it's paid, so it doesn't block
    const claim = (await post(staff, '/api/finance/expenses', { amount: 20_00, businessDate: '2026-04-10', reimburse: true, categoryId: cat.id, subcategoryId: cat.subId, paidBy: 'Helper' })).body;
    await finance.api('POST', `/api/finance/entries/${claim.id}/approve`);

    const closed = await finance.api('POST', '/api/finance/settlements/close', { weekStart: SUN });
    expect(closed.status).toBe(200);
    expect(closed.body).toMatchObject({ status: 'settled', totals: { profit: 280_00 } });
    expect(closed.body.history[0]).toMatchObject({ status: 'settled', closedByName: finance.user.name });
    expect((await finance.api('POST', '/api/finance/settlements/close', { weekStart: SUN })).status).toBe(409);

    // Nothing dated in it can be added, reversed or paid into it
    const late = await income(kebede, kebedeTelebirr, 1_00, '2026-04-10');
    expect(late.status).toBe(409);
    expect(late.body.error).toMatchObject({ code: 'WEEK_SETTLED', message: expect.stringContaining('The week of 2026-04-05 to 2026-04-11 is settled') });
    expect((await expense(abebe, abebeCbe, 1_00, SAT)).status).toBe(409);
    expect((await post(abebe, '/api/finance/transfers', { fromAccountId: abebeCbe, toAccountId: sharedCash, amount: 1_00, businessDate: SUN })).status).toBe(409);
    const anEntry = (await finance.api('GET', `/api/finance/entries?accountId=${abebeCbe}&from=${SUN}&to=${SAT}`)).body.items.find((e: any) => e.kind === 'income');
    expect((await owner.api('POST', `/api/finance/entries/${anEntry.id}/reverse`, { reason: 'Typed twice', idempotencyKey: key() })).status).toBe(409);
    expect((await finance.api('POST', '/api/finance/claims/pay', { entryIds: [claim.id], accountId: sharedCash, paidOn: SAT })).status).toBe(409);
    // …but the next week is open, and the claim can be paid back into it
    expect((await income(kebede, kebedeTelebirr, 1_00, '2026-04-13')).status).toBe(201);
    expect((await finance.api('POST', '/api/finance/claims/pay', { entryIds: [claim.id], accountId: sharedCash, paidOn: '2026-04-13' })).status).toBe(201);
    // The message is in the user's language
    const am = await kebede.api('PUT', '/api/auth/locale', { locale: 'am' });
    expect(am.status).toBe(200);
    expect((await income(kebede, kebedeTelebirr, 1_00, '2026-04-10')).body.error.message).toContain('ሳምንት ተዘግቷል');
    await kebede.api('PUT', '/api/auth/locale', { locale: 'en' });
  });

  it('keeps the settled figures, even if an account later changes hands', async () => {
    await owner.api('PATCH', `/api/finance/accounts/${sharedCash}`, { holderId: abebe.id });
    const s = await week();
    expect(s.status).toBe('settled');
    expect(s.shared.net).toBe(30_00);
    expect(s.transfers[0].amount).toBe(325_00);
    await owner.api('PATCH', `/api/finance/accounts/${sharedCash}`, { holderId: null });
    const list = (await finance.api('GET', '/api/finance/settlements')).body;
    expect(list[0]).toMatchObject({ weekStart: SUN, weekEnd: SAT, totals: { profit: 280_00 } });
  });

  it('is locked in the database itself, whatever writes to it', async () => {
    await expect(prisma.$executeRaw`
      INSERT INTO finance.entries (id, kind, status, amount, business_date, account_id, created_by, idempotency_key, payment_method)
      VALUES (gen_random_uuid(), 'income', 'posted', 100, ${SAT}::date, ${abebeCbe}::uuid, ${owner.user.id}::uuid, ${key()}, 'cash')`).rejects.toThrow(/WEEK_SETTLED/);
  });

  it('can be reopened by an owner, with a reason, then corrected and closed again', async () => {
    expect((await finance.api('POST', '/api/finance/settlements/reopen', { weekStart: SUN, reason: 'Forgot a sale' })).status).toBe(403);
    expect((await owner.api('POST', '/api/finance/settlements/reopen', { weekStart: SUN, reason: 'x' })).status).toBe(400);
    const reopened = await owner.api('POST', '/api/finance/settlements/reopen', { weekStart: SUN, reason: 'Forgot a sale' });
    expect(reopened.status).toBe(200);
    expect(reopened.body.status).toBe('open');
    expect((await income(abebe, abebeCbe, 50_00, '2026-04-10')).status).toBe(201);
    const again = await finance.api('POST', '/api/finance/settlements/close', { weekStart: SUN });
    expect(again.body.totals.profit).toBe(330_00);
    expect(again.body.history.map((h: any) => h.status)).toEqual(['settled', 'reopened']);
    expect(again.body.history[1]).toMatchObject({ reopenReason: 'Forgot a sale', reopenedByName: owner.user.name });
    expect((await owner.api('POST', '/api/finance/settlements/reopen', { weekStart: '2026-04-12', reason: 'Never closed' })).status).toBe(409);
  });

  it('lets only one of two simultaneous closes through', async () => {
    const next = '2026-04-19';
    const results = await Promise.all([finance.api('POST', '/api/finance/settlements/close', { weekStart: next }), owner.api('POST', '/api/finance/settlements/close', { weekStart: next })]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });
});
