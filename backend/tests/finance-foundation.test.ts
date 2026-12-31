import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createItem, key, prisma, resetDatabase, signedIn, startApp, uid } from './helpers.js';

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof signedIn>>;
let finance: Awaited<ReturnType<typeof signedIn>>;
let finance2: Awaited<ReturnType<typeof signedIn>>;
let staff: Awaited<ReturnType<typeof signedIn>>;
let viewer: Awaited<ReturnType<typeof signedIn>>;

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  [owner, finance, finance2, staff, viewer] = await Promise.all([
    signedIn(app, 'owner'),
    signedIn(app, 'finance'),
    signedIn(app, 'finance'),
    signedIn(app, 'staff'),
    signedIn(app, 'viewer'),
  ]);
});
afterAll(async () => {
  await app.close();
});

const newAccount = async (opening = 100_000_00, extra: object = {}) =>
  (await owner.api('POST', '/api/finance/accounts', { name: `Acct ${uid()}`, type: 'cash', openingBalance: opening, openingDate: '2026-01-01', ...extra })).body;
const balanceOf = async (id: string) =>
  (await owner.api('GET', '/api/finance/accounts')).body.find((a: any) => a.id === id).balance;
const transfer = (api: typeof owner.api, from: string, to: string, amount: number, k = key(), businessDate = '2026-02-01') =>
  api('POST', '/api/finance/transfers', { fromAccountId: from, toAccountId: to, amount, businessDate, idempotencyKey: k });

describe('roles and permissions (§1.1)', () => {
  it('lets staff log production runs and stock movements', async () => {
    const raw = await createItem(owner.api, 'raw_material', { stock: 50 });
    const job = (await owner.api('POST', '/api/production/jobs', { description: 'Staff job', targetQuantity: 5, targetCompletionDate: '2027-01-01' })).body;
    expect((await staff.api('POST', '/api/inventory/movements', { itemId: raw.id, movementType: 'consumption', quantity: -1 })).status).toBe(201);
    expect((await staff.api('POST', `/api/production/jobs/${job.id}/runs`, { quantityProduced: 1, materialsConsumed: [{ itemId: raw.id, quantity: 1 }] })).status).toBe(201);
  });

  it('keeps orders, jobs, catalog and users owner-only', async () => {
    for (const who of [finance, staff, viewer]) {
      expect((await who.api('POST', '/api/production/jobs', { description: 'Nope job', targetQuantity: 1, targetCompletionDate: '2027-01-01' })).status).toBe(403);
      expect((await who.api('POST', '/api/orders/customers', { name: 'Nope Co' })).status).toBe(403);
      expect((await who.api('POST', '/api/inventory/items', { name: 'Nope item', itemType: 'raw_material', unitOfMeasure: 'kg', lowStockThreshold: 0 })).status).toBe(403);
      expect((await who.api('GET', '/api/users')).status).toBe(403);
    }
  });

  it('lets every role read the operations screens', async () => {
    for (const who of [owner, finance, staff, viewer]) {
      expect((await who.api('GET', '/api/production/jobs')).status).toBe(200);
      expect((await who.api('GET', '/api/inventory/items')).status).toBe(200);
    }
  });

  it('keeps finance data away from viewers and staff', async () => {
    expect((await viewer.api('GET', '/api/finance/accounts')).status).toBe(403);
    expect((await staff.api('GET', '/api/finance/accounts')).status).toBe(403);
    expect((await viewer.api('GET', '/api/finance/entries')).status).toBe(403);
    expect((await finance.api('GET', '/api/finance/accounts')).status).toBe(200);
  });

  it('lets only owner and finance move money', async () => {
    const [a, b] = [await newAccount(), await newAccount()];
    expect((await transfer(staff.api, a.id, b.id, 100)).status).toBe(403);
    expect((await transfer(viewer.api, a.id, b.id, 100)).status).toBe(403);
    expect((await transfer(finance.api, a.id, b.id, 100)).status).toBe(201);
  });

  it('can assign the new roles to users', async () => {
    const res = await owner.api('POST', '/api/users', { name: 'New Finance', email: `nf-${uid()}@test.local`, password: 'Ledger-Bolt-Anvil-7', role: 'finance' });
    expect(res.status).toBe(201);
    expect(res.body.role).toBe('finance');
  });
});

describe('accounts (§1.2)', () => {
  it('computes the balance from the opening balance and posted entries', async () => {
    const acct = await newAccount(1_234_56);
    expect(acct).toMatchObject({ openingBalance: 1_234_56, balance: 1_234_56, openingDate: '2026-01-01' });
  });

  it('rejects duplicate names', async () => {
    const acct = await newAccount();
    const dup = await owner.api('POST', '/api/finance/accounts', { name: acct.name, type: 'bank', openingBalance: 0, openingDate: '2026-01-01' });
    expect(dup.status).toBe(400);
  });

  it('never lets the opening balance change, even directly in the database', async () => {
    const acct = await newAccount();
    // The API only accepts name/active; the database refuses anything else
    await owner.api('PATCH', `/api/finance/accounts/${acct.id}`, { name: `${acct.name} renamed`, openingBalance: 1 });
    expect((await balanceOf(acct.id))).toBe(acct.openingBalance);
    await expect(prisma.financeAccount.update({ where: { id: acct.id }, data: { openingBalance: 1n } })).rejects.toThrow(/opening balance cannot change/);
    await expect(prisma.financeAccount.delete({ where: { id: acct.id } })).rejects.toThrow(/cannot be deleted/);
  });

  it('validates money as whole santim within the safe range', async () => {
    for (const openingBalance of [10.5, '100', 900_000_000_000_001, Number.MAX_SAFE_INTEGER]) {
      const res = await owner.api('POST', '/api/finance/accounts', { name: `Bad ${uid()}`, type: 'cash', openingBalance, openingDate: '2026-01-01' });
      expect(res.status, String(openingBalance)).toBe(400);
    }
    const big = await newAccount(899_999_999_999_999);
    expect(big.balance).toBe(899_999_999_999_999); // exact, no float rounding
  });

  it('rejects impossible dates', async () => {
    const res = await owner.api('POST', '/api/finance/accounts', { name: `Date ${uid()}`, type: 'cash', openingBalance: 0, openingDate: '2026-02-30' });
    expect(res.status).toBe(400);
  });
});

describe('transfers', () => {
  it('moves money between accounts without changing the total', async () => {
    const [a, b] = [await newAccount(500_00), await newAccount(100_00)];
    const res = await transfer(owner.api, a.id, b.id, 120_50);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ kind: 'transfer', status: 'posted', amount: 120_50, accountName: a.name, toAccountName: b.name });
    expect(await balanceOf(a.id)).toBe(379_50);
    expect(await balanceOf(b.id)).toBe(220_50);
  });

  it('refuses the same account, a date before opening, and deactivated accounts', async () => {
    const [a, b] = [await newAccount(), await newAccount()];
    expect((await transfer(owner.api, a.id, a.id, 100)).status).toBe(400);
    expect((await transfer(owner.api, a.id, b.id, 100, key(), '2025-12-31')).status).toBe(400);
    await owner.api('PATCH', `/api/finance/accounts/${b.id}`, { active: false });
    expect((await transfer(owner.api, a.id, b.id, 100)).status).toBe(400);
  });
});

describe('no duplicates from repeated submissions', () => {
  it('returns the original for a retried submission', async () => {
    const [a, b] = [await newAccount(), await newAccount()];
    const k = key();
    const first = await transfer(owner.api, a.id, b.id, 10_00, k);
    const retry = await transfer(owner.api, a.id, b.id, 10_00, k);
    expect(first.status).toBe(201);
    expect(retry.status).toBe(200);
    expect(retry.body).toMatchObject({ id: first.body.id, replayed: true });
    expect(await balanceOf(a.id)).toBe(a.openingBalance - 10_00);
  });

  it('creates exactly one entry when the same submission arrives several times at once', async () => {
    const [a, b] = [await newAccount(), await newAccount()];
    const k = key();
    const results = await Promise.all(Array.from({ length: 6 }, () => transfer(owner.api, a.id, b.id, 7_00, k)));
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(await prisma.financeEntry.count({ where: { idempotencyKey: k } })).toBe(1);
    expect(await balanceOf(b.id)).toBe(b.openingBalance + 7_00);
  });

  it("refuses to replay someone else's submission key", async () => {
    const [a, b] = [await newAccount(), await newAccount()];
    const k = key();
    await transfer(owner.api, a.id, b.id, 1_00, k);
    expect((await transfer(finance.api, a.id, b.id, 1_00, k)).status).toBe(409);
  });
});

describe('reversals: the only correction for posted entries', () => {
  it('restores balances with a negated copy on the original business date', async () => {
    const [a, b] = [await newAccount(300_00), await newAccount(0)];
    const original = (await transfer(finance.api, a.id, b.id, 50_00, key(), '2026-03-15')).body;
    const res = await owner.api('POST', `/api/finance/entries/${original.id}/reverse`, { reason: 'Entered twice by mistake', idempotencyKey: key() });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ amount: -50_00, businessDate: '2026-03-15', reversalOfId: original.id, kind: 'transfer', description: 'Entered twice by mistake' });
    expect(await balanceOf(a.id)).toBe(300_00);
    expect(await balanceOf(b.id)).toBe(0);
    expect((await owner.api('GET', `/api/finance/entries/${original.id}`)).body.reversedById).toBe(res.body.id);
  });

  it('allows only one reversal, even when two are attempted at once', async () => {
    const [a, b] = [await newAccount(), await newAccount()];
    const original = (await transfer(owner.api, a.id, b.id, 9_00)).body;
    const attempts = await Promise.all([owner, finance].map((who) => who.api('POST', `/api/finance/entries/${original.id}/reverse`, { reason: 'Duplicate', idempotencyKey: key() })));
    expect(attempts.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.financeEntry.count({ where: { reversalOfId: original.id } })).toBe(1);
  });

  it('stops finance from reversing their own entry, but not another finance user or the owner', async () => {
    const [a, b] = [await newAccount(), await newAccount()];
    const own = (await transfer(finance.api, a.id, b.id, 1_00)).body;
    expect((await finance.api('POST', `/api/finance/entries/${own.id}/reverse`, { reason: 'Mine', idempotencyKey: key() })).status).toBe(403);
    expect((await finance2.api('POST', `/api/finance/entries/${own.id}/reverse`, { reason: 'Theirs', idempotencyKey: key() })).status).toBe(201);
    const ownersOwn = (await transfer(owner.api, a.id, b.id, 1_00)).body;
    expect((await owner.api('POST', `/api/finance/entries/${ownersOwn.id}/reverse`, { reason: 'Owner fix', idempotencyKey: key() })).status).toBe(201);
  });

  it('cannot reverse a reversal, and staff/viewers cannot reverse at all', async () => {
    const [a, b] = [await newAccount(), await newAccount()];
    const original = (await transfer(owner.api, a.id, b.id, 1_00)).body;
    const reversal = (await finance.api('POST', `/api/finance/entries/${original.id}/reverse`, { reason: 'Wrong', idempotencyKey: key() })).body;
    expect((await owner.api('POST', `/api/finance/entries/${reversal.id}/reverse`, { reason: 'Undo undo', idempotencyKey: key() })).status).toBe(400);
    const another = (await transfer(owner.api, a.id, b.id, 1_00)).body;
    expect((await staff.api('POST', `/api/finance/entries/${another.id}/reverse`, { reason: 'x', idempotencyKey: key() })).status).toBe(403);
    expect((await viewer.api('POST', `/api/finance/entries/${another.id}/reverse`, { reason: 'x', idempotencyKey: key() })).status).toBe(403);
  });

  it('makes posted entries immutable at the database level', async () => {
    const [a, b] = [await newAccount(), await newAccount()];
    const entry = (await transfer(owner.api, a.id, b.id, 2_00)).body;
    await expect(prisma.financeEntry.update({ where: { id: entry.id }, data: { amount: 1n } })).rejects.toThrow(/immutable/);
    await expect(prisma.financeEntry.delete({ where: { id: entry.id } })).rejects.toThrow(/cannot be deleted/);
  });
});
