import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createItem, key, prisma, resetDatabase, signedIn, startApp, uid } from './helpers.js';
import { addDays, businessDay, nextMonthStart } from '../src/lib/dates.js';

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
  accountId = (await owner.api('POST', '/api/finance/accounts', { name: `Bank ${uid()}`, type: 'bank', openingBalance: 1_000_000_00, openingDate: '2026-01-01' })).body.id;
});
afterAll(async () => {
  await app.close();
});

/** A fresh category per test, so budgets don't interfere. */
async function newCategory() {
  const name = `Cat ${uid()}`;
  const cats = (await owner.api('POST', '/api/finance/categories', { name, subcategories: ['main', 'extra'] })).body;
  const c = cats.find((x: any) => x.name === name);
  return { id: c.id, subId: c.subcategories.find((s: any) => s.name === 'main').id };
}
const MONTH = '2026-03';
const setBudget = (categoryId: string, amount: number, month = MONTH) => owner.api('PUT', '/api/finance/budgets', { categoryId, month, amount });
const budgetRow = async (categoryId: string, month = MONTH) =>
  (await owner.api('GET', `/api/finance/budgets?month=${month}`)).body.find((b: any) => b.categoryId === categoryId);
const expense = (who: typeof owner, cat: { id: string; subId: string }, amount: number, extra: object = {}) =>
  who.api('POST', '/api/finance/expenses', {
    amount, businessDate: `${MONTH}-10`, accountId, categoryId: cat.id, subcategoryId: cat.subId, paidBy: 'Abebe', idempotencyKey: key(), ...extra,
  });
const newSupplier = async () => (await owner.api('POST', '/api/finance/suppliers', { name: `Supplier ${uid()}` })).body;
const newBill = (supplierId: string, cat: { id: string; subId: string }, amount: number, extra: object = {}) =>
  finance.api('POST', '/api/finance/bills', {
    supplierId, categoryId: cat.id, subcategoryId: cat.subId, amount, billDate: `${MONTH}-05`, dueDate: `${MONTH}-25`, idempotencyKey: key(), ...extra,
  });

describe('budgets (§1.4a)', () => {
  it('lets only the owner set budgets', async () => {
    const cat = await newCategory();
    expect((await finance.api('PUT', '/api/finance/budgets', { categoryId: cat.id, month: MONTH, amount: 100 })).status).toBe(403);
    expect((await setBudget(cat.id, 1_000_00)).status).toBe(200);
  });

  it('shows spent, committed, remaining and an 80% warning', async () => {
    const cat = await newCategory();
    await setBudget(cat.id, 1_000_00);
    await expense(owner, cat, 500_00);
    await newBill((await newSupplier()).id, cat, 350_00);
    expect(await budgetRow(cat.id)).toMatchObject({ budget: 1_000_00, spent: 500_00, committed: 350_00, remaining: 150_00, warning: true, over: false });
  });

  it('nets reversals out of spent', async () => {
    const cat = await newCategory();
    await setBudget(cat.id, 1_000_00);
    const e = (await expense(owner, cat, 400_00)).body;
    await finance.api('POST', `/api/finance/entries/${e.id}/reverse`, { reason: 'Wrong category', idempotencyKey: key() });
    expect((await budgetRow(cat.id)).spent).toBe(0);
  });

  it('has no limit when no budget is set', async () => {
    const cat = await newCategory();
    expect((await expense(finance, cat, 999_999_00)).body.status).toBe('posted');
  });
});

describe('the over-budget rule: owner approval and a written reason', () => {
  it('makes the owner give a reason to post an over-budget expense', async () => {
    const cat = await newCategory();
    await setBudget(cat.id, 100_00);
    const refused = await expense(owner, cat, 150_00);
    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatchObject({ code: 'OVER_BUDGET', fields: { overBudgetReason: expect.any(String) } });
    const ok = await expense(owner, cat, 150_00, { overBudgetReason: 'Emergency steel order for Apex' });
    expect(ok.body).toMatchObject({ status: 'posted', overBudgetReason: 'Emergency steel order for Apex' });
  });

  it("sends finance's over-budget expense to the owner", async () => {
    const cat = await newCategory();
    await setBudget(cat.id, 100_00);
    const pending = (await expense(finance, cat, 150_00)).body;
    expect(pending.status).toBe('pending');
    expect((await finance2.api('POST', `/api/finance/entries/${pending.id}/approve`)).status).toBe(403);
    expect((await owner.api('POST', `/api/finance/entries/${pending.id}/approve`)).status).toBe(400); // no reason yet
    const approved = await owner.api('POST', `/api/finance/entries/${pending.id}/approve`, { overBudgetReason: 'Price rise, approved' });
    expect(approved.body).toMatchObject({ status: 'posted', approvedBy: owner.user.id, overBudgetReason: 'Price rise, approved' });
  });

  it('keeps a reason given at submission', async () => {
    const cat = await newCategory();
    await setBudget(cat.id, 100_00);
    const pending = (await expense(finance, cat, 150_00, { overBudgetReason: 'Supplier price rise' })).body;
    expect((await owner.api('POST', `/api/finance/entries/${pending.id}/approve`)).body).toMatchObject({ status: 'posted', overBudgetReason: 'Supplier price rise' });
  });

  it('lets finance approve staff expenses within budget, but not over it', async () => {
    const cat = await newCategory();
    await setBudget(cat.id, 200_00);
    const small = (await expense(staff, cat, 50_00)).body;
    expect((await finance.api('POST', `/api/finance/entries/${small.id}/approve`)).body.status).toBe('posted');
    const big = (await expense(staff, cat, 500_00)).body;
    expect((await finance.api('POST', `/api/finance/entries/${big.id}/approve`)).status).toBe(403);
    expect((await owner.api('POST', `/api/finance/entries/${big.id}/approve`, { overBudgetReason: 'Approved by owner' })).body.status).toBe('posted');
  });

  it('shows approvers the budget impact of each pending expense', async () => {
    const cat = await newCategory();
    await setBudget(cat.id, 100_00);
    const pending = (await expense(staff, cat, 150_00)).body;
    const listed = (await finance.api('GET', '/api/finance/entries?status=pending&limit=200')).body.items.find((e: any) => e.id === pending.id);
    expect(listed.budgetImpact).toMatchObject({ budget: 100_00, amount: 150_00, exceeds: true });
  });

  it('counts committed bills, so an expense over the remainder needs the owner', async () => {
    const cat = await newCategory();
    await setBudget(cat.id, 1_000_00);
    await newBill((await newSupplier()).id, cat, 700_00);
    expect((await expense(finance, cat, 400_00)).body.status).toBe('pending');
  });

  it('cannot be raced: two expenses at once never both fit under the budget', async () => {
    const cat = await newCategory();
    await setBudget(cat.id, 1_000_00);
    const results = await Promise.all([expense(finance, cat, 600_00), expense(finance2, cat, 600_00)]);
    expect(results.map((r) => r.body.status).sort()).toEqual(['pending', 'posted']);
    expect((await budgetRow(cat.id)).spent).toBe(600_00);
  });
});

describe('category management (owner)', () => {
  it('adds categories and subcategories; duplicates are refused; finance cannot', async () => {
    const name = `Packaging ${uid()}`;
    const res = await owner.api('POST', '/api/finance/categories', { name, subcategories: ['boxes', 'tape'] });
    expect(res.status).toBe(201);
    const cat = res.body.find((c: any) => c.name === name);
    expect(cat.subcategories.map((s: any) => s.name)).toEqual(['boxes', 'tape']);
    expect((await owner.api('POST', '/api/finance/categories', { name, subcategories: ['x'] })).status).toBe(400);
    expect((await finance.api('POST', '/api/finance/categories', { name: `X ${uid()}`, subcategories: ['x'] })).status).toBe(403);
    const added = await owner.api('POST', `/api/finance/categories/${cat.id}/subcategories`, { name: 'labels' });
    expect(added.body.find((c: any) => c.id === cat.id).subcategories.map((s: any) => s.name)).toContain('labels');
  });

  it('deactivates instead of deleting; deactivated categories leave the expense form', async () => {
    const cat = await newCategory();
    await expense(owner, cat, 10_00);
    await owner.api('PATCH', `/api/finance/categories/${cat.id}`, { active: false });
    const active = (await staff.api('GET', '/api/finance/categories')).body;
    expect(active.some((c: any) => c.id === cat.id)).toBe(false);
    expect((await expense(owner, cat, 10_00)).status).toBe(400);
    await expect(prisma.expenseCategory.delete({ where: { id: cat.id } })).rejects.toThrow(); // referenced by entries
  });
});

describe('supplier bills and payments (§1.5)', () => {
  it('tracks paid and remaining; a payment is one expense linked to the bill', async () => {
    const cat = await newCategory();
    const supplier = await newSupplier();
    const bill = (await newBill(supplier.id, cat, 1_000_00, { reference: 'INV-77' })).body;
    expect(bill).toMatchObject({ amount: 1_000_00, paid: 0, remaining: 1_000_00, supplierName: supplier.name });

    const pay = await finance.api('POST', `/api/finance/bills/${bill.id}/payments`, { amount: 400_00, businessDate: `${MONTH}-20`, accountId, paidBy: 'Abebe', idempotencyKey: key() });
    expect(pay.status).toBe(201);
    expect(pay.body).toMatchObject({ kind: 'expense', status: 'posted', billId: bill.id, supplierId: supplier.id, categoryId: cat.id, amount: 400_00 });

    const after = (await owner.api('GET', `/api/finance/bills?supplierId=${supplier.id}`)).body[0];
    expect(after).toMatchObject({ paid: 400_00, remaining: 600_00 });
    // Counted once: the bill moves from committed to spent, the total doesn't grow
    expect(await budgetRow(cat.id)).toMatchObject({ spent: 400_00, committed: 600_00 });
  });

  it('refuses to overpay, even with two payments at once', async () => {
    const cat = await newCategory();
    const bill = (await newBill((await newSupplier()).id, cat, 100_00)).body;
    const pay = (who: typeof owner) => who.api('POST', `/api/finance/bills/${bill.id}/payments`, { amount: 70_00, businessDate: `${MONTH}-20`, accountId, paidBy: 'Abebe', idempotencyKey: key() });
    const results = await Promise.all([pay(finance), pay(owner)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
    expect((await pay(finance)).status).toBe(400);
  });

  it('voids only bills with nothing paid, and void bills cannot be paid', async () => {
    const cat = await newCategory();
    const sup = await newSupplier();
    const paidBill = (await newBill(sup.id, cat, 100_00)).body;
    await finance.api('POST', `/api/finance/bills/${paidBill.id}/payments`, { amount: 10_00, businessDate: `${MONTH}-20`, accountId, paidBy: 'Abebe', idempotencyKey: key() });
    expect((await finance.api('POST', `/api/finance/bills/${paidBill.id}/void`, { reason: 'Duplicate bill' })).status).toBe(400);
    const unpaid = (await newBill(sup.id, cat, 100_00)).body;
    expect((await finance.api('POST', `/api/finance/bills/${unpaid.id}/void`, { reason: 'Duplicate bill' })).body.status).toBe('voided');
    expect((await finance.api('POST', `/api/finance/bills/${unpaid.id}/payments`, { amount: 10_00, businessDate: `${MONTH}-20`, accountId, paidBy: 'Abebe', idempotencyKey: key() })).status).toBe(400);
    await expect(prisma.supplierBill.update({ where: { id: unpaid.id }, data: { amount: 1n } })).rejects.toThrow(/voided bill cannot change/);
  });

  it('marks unpaid bills past their due date as overdue', async () => {
    const cat = await newCategory();
    const bill = (await newBill((await newSupplier()).id, cat, 50_00, { billDate: '2026-01-01', dueDate: '2026-01-15' })).body;
    expect(bill.status).toBe('overdue');
  });

  it('is limited to owner and finance', async () => {
    const cat = await newCategory();
    expect((await staff.api('POST', '/api/finance/bills', { supplierId: (await newSupplier()).id, categoryId: cat.id, subcategoryId: cat.subId, amount: 1_00, billDate: '2026-03-01', dueDate: '2026-03-02', idempotencyKey: key() })).status).toBe(403);
    expect((await staff.api('GET', '/api/finance/bills')).status).toBe(403);
  });
});

describe('recurring bills: listed when due, never posted automatically', () => {
  it('lists expected bills until someone enters the actual amount', async () => {
    const cats = (await owner.api('GET', '/api/finance/categories')).body;
    const utilities = cats.find((c: any) => c.name === 'Utilities');
    const electricity = utilities.subcategories.find((s: any) => s.name === 'electricity');
    const supplier = await newSupplier();
    const today = businessDay();
    const twoMonthsAgo = addDays(today, -62).slice(0, 7);
    await finance.api('POST', '/api/finance/recurring-bills', { name: `Power ${uid()}`, supplierId: supplier.id, categoryId: utilities.id, subcategoryId: electricity.id, dueDay: 1, startMonth: twoMonthsAgo });
    const schedule = (await finance.api('GET', '/api/finance/recurring-bills')).body.find((r: any) => r.supplierId === supplier.id);

    const due = (await finance.api('GET', '/api/finance/bills/due')).body;
    const mine = (list: any[]) => list.filter((x) => x.kind === 'expected' && x.recurring.id === schedule.id);
    expect(mine(due.overdue).length).toBeGreaterThanOrEqual(1);
    expect(await prisma.financeEntry.count({ where: { supplierId: supplier.id } })).toBe(0); // nothing posted
    expect(await prisma.supplierBill.count({ where: { supplierId: supplier.id } })).toBe(0);

    // Entering the bill for the first period removes it from "expected"
    const period = mine(due.overdue)[0].recurring.periodMonth;
    const body = { supplierId: supplier.id, categoryId: utilities.id, subcategoryId: electricity.id, amount: 1_234_00, billDate: `${period}-28`, dueDate: nextMonthStart(`${period}-01`), recurringBillId: schedule.id, periodMonth: period };
    expect((await finance.api('POST', '/api/finance/bills', { ...body, idempotencyKey: key() })).status).toBe(201);
    const after = (await finance.api('GET', '/api/finance/bills/due')).body;
    expect([...mine(after.overdue), ...mine(after.dueSoon)].some((x: any) => x.recurring.periodMonth === period)).toBe(false);
    expect((await finance.api('POST', '/api/finance/bills', { ...body, idempotencyKey: key() })).status).toBe(409); // same period twice
  });
});

describe('what is owed (§1.5)', () => {
  it('computes customer balances as order price minus payments received', async () => {
    const fg = await createItem(owner.api, 'finished_good');
    const customer = (await owner.api('POST', '/api/orders/customers', { name: `Owing Co ${uid()}` })).body;
    const order = (await owner.api('POST', '/api/orders', { customerId: customer.id, requestedDeliveryDate: '2027-03-01', price: 1_000_00, lineItems: [{ finishedGoodId: fg.id, quantity: 1 }] })).body;
    expect(order.price).toBe(1_000_00);
    await finance.api('POST', '/api/finance/income', { amount: 300_00, businessDate: '2026-03-01', accountId, paymentMethod: 'cash', orderId: order.id, idempotencyKey: key() });

    const owed = (await finance.api('GET', '/api/finance/owed/customers')).body;
    const mine = owed.customers.find((c: any) => c.customerId === customer.id);
    expect(mine).toMatchObject({ outstanding: 700_00, orders: [expect.objectContaining({ orderId: order.id, price: 1_000_00, paid: 300_00, outstanding: 700_00 })] });

    // The owner can set or change the price later (versioned)
    const repriced = (await owner.api('PATCH', `/api/orders/${order.id}`, { price: 1_200_00, version: order.version })).body;
    expect(repriced).toMatchObject({ price: 1_200_00, version: order.version + 1 });
    expect((await finance.api('PATCH', `/api/orders/${order.id}`, { price: 1, version: repriced.version })).status).toBe(403);
  });

  it('treats a cancelled order as owing nothing, so its payments show as credit', async () => {
    const fg = await createItem(owner.api, 'finished_good');
    const customer = (await owner.api('POST', '/api/orders/customers', { name: `Cancel Co ${uid()}` })).body;
    const order = (await owner.api('POST', '/api/orders', { customerId: customer.id, requestedDeliveryDate: '2027-03-01', price: 500_00, lineItems: [{ finishedGoodId: fg.id, quantity: 1 }] })).body;
    await finance.api('POST', '/api/finance/income', { amount: 100_00, businessDate: '2026-03-01', accountId, paymentMethod: 'cash', orderId: order.id, idempotencyKey: key() });
    await owner.api('PATCH', `/api/orders/${order.id}`, { status: 'Cancelled', version: order.version });
    const mine = (await finance.api('GET', '/api/finance/owed/customers')).body.customers.find((c: any) => c.customerId === customer.id);
    expect(mine.outstanding).toBe(-100_00);
  });

  it('computes supplier balances from unpaid bills', async () => {
    const cat = await newCategory();
    const supplier = await newSupplier();
    await newBill(supplier.id, cat, 300_00);
    const second = (await newBill(supplier.id, cat, 200_00)).body;
    await finance.api('POST', `/api/finance/bills/${second.id}/payments`, { amount: 50_00, businessDate: `${MONTH}-20`, accountId, paidBy: 'Abebe', idempotencyKey: key() });
    const mine = (await finance.api('GET', '/api/finance/owed/suppliers')).body.suppliers.find((s: any) => s.supplierId === supplier.id);
    expect(mine).toMatchObject({ outstanding: 450_00, bills: 2 });
  });
});
