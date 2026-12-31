import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { key, resetDatabase, signedIn, startApp, uid } from './helpers.js';

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof signedIn>>;
let finance: Awaited<ReturnType<typeof signedIn>>;
let staff: Awaited<ReturnType<typeof signedIn>>;
let bank: string;
let cash: string;
let cat: { id: string; subId: string };

const post = (path: string, body: object) => finance.api('POST', path, { ...body, idempotencyKey: key() });

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  [owner, finance, staff] = await Promise.all([signedIn(app, 'owner'), signedIn(app, 'finance'), signedIn(app, 'staff')]);
  const name = `Cat ${uid()}`;
  const cats = (await owner.api('POST', '/api/finance/categories', { name, subcategories: ['steel'] })).body;
  const c = cats.find((x: any) => x.name === name);
  cat = { id: c.id, subId: c.subcategories[0].id };
  bank = (await owner.api('POST', '/api/finance/accounts', { name: 'CBE Bank', type: 'bank', openingBalance: 10_000_00, openingDate: '2026-01-01' })).body.id;
  cash = (await owner.api('POST', '/api/finance/accounts', { name: 'Cash box', type: 'cash', openingBalance: 500_00, openingDate: '2026-02-10' })).body.id;

  await post('/api/finance/income', { amount: 3_000_00, businessDate: '2026-01-20', accountId: bank, paymentMethod: 'bank_transfer' }); // before the period
  await post('/api/finance/income', { amount: 2_000_00, businessDate: '2026-02-03', accountId: bank, paymentMethod: 'bank_transfer', description: 'Gate deposit' });
  await post('/api/finance/expenses', { amount: 1_200_00, businessDate: '2026-02-05', accountId: bank, categoryId: cat.id, subcategoryId: cat.subId, paidBy: 'Abebe' });
  await post('/api/finance/transfers', { fromAccountId: bank, toAccountId: cash, amount: 800_00, businessDate: '2026-02-12' });
  await post('/api/finance/income', { amount: 999_00, businessDate: '2026-03-02', accountId: bank, paymentMethod: 'cash' }); // after the period
});
afterAll(async () => {
  await app.close();
});

const statement = async (id: string, query = '?from=2026-02-01&to=2026-02-28') => (await finance.api('GET', `/api/finance/accounts/${id}/statement${query}`)).body;

describe('account statements (Phase 2 priority 2)', () => {
  it('gives the opening balance, each movement with a running balance, and the closing balance', async () => {
    const s = await statement(bank);
    expect(s).toMatchObject({ from: '2026-02-01', to: '2026-02-28', opening: 13_000_00, moneyIn: 2_000_00, moneyOut: 2_000_00, closing: 13_000_00, balanced: true });
    expect(s.lines.map((l: any) => [l.date, l.type, l.moneyIn, l.moneyOut, l.balance])).toEqual([
      ['2026-02-03', 'Money in', 2_000_00, 0, 15_000_00],
      ['2026-02-05', 'Money out', 0, 1_200_00, 13_800_00],
      ['2026-02-12', 'Transfer out', 0, 800_00, 13_000_00],
    ]);
    expect(s.lines[0].note).toBe('Gate deposit');
    expect(s.lines[2].detail).toBe('to Cash box');
    expect(s.currentBalance).toBe(13_999_00); // includes the March entry
  });

  it('shows an account opened mid-period with its opening balance as a line', async () => {
    const s = await statement(cash);
    expect(s).toMatchObject({ opening: 0, closing: 1_300_00, balanced: true });
    expect(s.lines.map((l: any) => [l.date, l.type, l.balance])).toEqual([
      ['2026-02-10', 'Opening balance', 500_00],
      ['2026-02-12', 'Transfer in', 1_300_00],
    ]);
  });

  it('shows reversals on their original date, and paid-back claims on their payment date', async () => {
    const wrong = (await post('/api/finance/expenses', { amount: 50_00, businessDate: '2026-02-20', accountId: bank, categoryId: cat.id, subcategoryId: cat.subId, paidBy: 'Abebe' })).body;
    await owner.api('POST', `/api/finance/entries/${wrong.id}/reverse`, { reason: 'Typed twice', idempotencyKey: key() });
    const claim = (await owner.api('POST', '/api/finance/expenses', { amount: 70_00, businessDate: '2026-02-21', reimburse: true, categoryId: cat.id, subcategoryId: cat.subId, paidBy: 'Hana', idempotencyKey: key() })).body;
    await finance.api('POST', '/api/finance/claims/pay', { entryIds: [claim.id], accountId: bank, paidOn: '2026-02-25' });

    const s = await statement(bank);
    const tail = s.lines.slice(-3).map((l: any) => [l.date, l.type, l.moneyIn, l.moneyOut]);
    expect(tail).toEqual([
      ['2026-02-20', 'Money out', 0, 50_00],
      ['2026-02-20', 'Reversal: Money out', 50_00, 0],
      ['2026-02-25', 'Money out', 0, 70_00],
    ]);
    expect(s.lines.at(-1).detail).toContain('paid back to Hana');
    expect(s.balanced).toBe(true);
    expect(s.closing).toBe(13_000_00 - 70_00);
  });

  it('defaults to this month and refuses bad ranges', async () => {
    const s = await statement(bank, '');
    expect(s.to >= s.from).toBe(true);
    expect(s.from.endsWith('-01')).toBe(true);
    expect((await finance.api('GET', `/api/finance/accounts/${bank}/statement?from=2026-03-01&to=2026-02-01`)).status).toBe(400);
    expect((await finance.api('GET', `/api/finance/accounts/${bank}/statement?from=2024-01-01&to=2026-02-01`)).status).toBe(400);
    expect((await finance.api('GET', '/api/finance/accounts/00000000-0000-0000-0000-000000000000/statement')).status).toBe(404);
    expect((await finance.api('GET', '/api/finance/accounts/nope/statement')).status).toBe(404);
  });

  it('exports CSV with spreadsheet formulas neutralised', async () => {
    await post('/api/finance/income', { amount: 1_00, businessDate: '2026-02-27', accountId: bank, paymentMethod: 'cash', description: '=HYPERLINK("http://evil.example","x")' });
    const res = await app.inject({ method: 'GET', url: `/api/finance/accounts/${bank}/statement?from=2026-02-01&to=2026-02-28&format=csv`, headers: { cookie: finance.cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/csv/);
    expect(res.headers['content-disposition']).toBe('attachment; filename="statement-CBE-Bank-2026-02-01-to-2026-02-28.csv"');
    expect(res.body).toContain('Account statement: CBE Bank');
    expect(res.body).toContain('Opening balance,13000.00');
    expect(res.body).toContain('2026-02-03,Money in');
    expect(res.body).not.toMatch(/(^|,)=HYPERLINK/m);
    expect(res.body).not.toContain('WARNING');
  });

  it('is limited to owner and finance', async () => {
    expect((await staff.api('GET', `/api/finance/accounts/${bank}/statement`)).status).toBe(403);
    expect((await owner.api('GET', `/api/finance/accounts/${bank}/statement`)).status).toBe(200);
  });
});
