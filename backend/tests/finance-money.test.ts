import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createItem, key, prisma, resetDatabase, signedIn, startApp, uid } from './helpers.js';

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof signedIn>>;
let finance: Awaited<ReturnType<typeof signedIn>>;
let staff: Awaited<ReturnType<typeof signedIn>>;
let staff2: Awaited<ReturnType<typeof signedIn>>;
let viewer: Awaited<ReturnType<typeof signedIn>>;
let accountId: string;
let cat: { id: string; subId: string }; // Raw materials / metal
let other: { id: string; subId: string }; // Other / other (description required)

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  [owner, finance, staff, staff2, viewer] = await Promise.all([
    signedIn(app, 'owner'),
    signedIn(app, 'finance'),
    signedIn(app, 'staff'),
    signedIn(app, 'staff'),
    signedIn(app, 'viewer'),
  ]);
  accountId = (await owner.api('POST', '/api/finance/accounts', { name: `Cash ${uid()}`, type: 'cash', openingBalance: 10_000_00, openingDate: '2026-01-01' })).body.id;
  const cats = (await owner.api('GET', '/api/finance/categories')).body;
  const raw = cats.find((c: any) => c.name === 'Raw materials');
  const oth = cats.find((c: any) => c.name === 'Other');
  cat = { id: raw.id, subId: raw.subcategories.find((s: any) => s.name === 'metal').id };
  other = { id: oth.id, subId: oth.subcategories[0].id };
});
afterAll(async () => {
  await app.close();
});

const balance = async () => (await owner.api('GET', '/api/finance/accounts')).body.find((a: any) => a.id === accountId).balance;
const expense = (who: typeof owner, extra: object = {}) =>
  who.api('POST', '/api/finance/expenses', {
    amount: 100_00, businessDate: '2026-02-10', accountId, categoryId: cat.id, subcategoryId: cat.subId, paidBy: 'Abebe', idempotencyKey: key(), ...extra,
  });

// A minimal multipart body, as a browser's FormData would send it
function multipart(content: Buffer, filename = 'receipt.jpg', type = 'image/jpeg') {
  const boundary = `----test${uid()}`;
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`),
    content,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return { payload, headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
const upload = async (who: typeof owner, content = JPEG, filename?: string, type?: string) => {
  const { payload, headers } = multipart(content, filename, type);
  const res = await app.inject({ method: 'POST', url: '/api/finance/receipts', payload, headers: { ...headers, cookie: who.cookie } });
  return { status: res.statusCode, body: res.json() };
};

describe('income (§1.3)', () => {
  it('posts income into the receiving account', async () => {
    const before = await balance();
    const res = await owner.api('POST', '/api/finance/income', { amount: 2_500_00, businessDate: '2026-02-05', accountId, paymentMethod: 'bank_transfer', idempotencyKey: key() });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ kind: 'income', status: 'posted', amount: 2_500_00, paymentMethod: 'bank_transfer' });
    expect(await balance()).toBe(before + 2_500_00);
  });

  it('links income to an order and takes the customer from it', async () => {
    const fg = await createItem(owner.api, 'finished_good');
    const customer = (await owner.api('POST', '/api/orders/customers', { name: `Income Co ${uid()}` })).body;
    const order = (await owner.api('POST', '/api/orders', { customerId: customer.id, requestedDeliveryDate: '2027-03-01', lineItems: [{ finishedGoodId: fg.id, quantity: 2 }] })).body;
    const res = await finance.api('POST', '/api/finance/income', { amount: 500_00, businessDate: '2026-02-06', accountId, paymentMethod: 'cash', orderId: order.id, idempotencyKey: key() });
    expect(res.body).toMatchObject({ orderId: order.id, customerId: customer.id, customerName: customer.name });

    const otherCustomer = (await owner.api('POST', '/api/orders/customers', { name: `Other Co ${uid()}` })).body;
    const mismatch = await finance.api('POST', '/api/finance/income', { amount: 1_00, businessDate: '2026-02-06', accountId, paymentMethod: 'cash', orderId: order.id, customerId: otherCustomer.id, idempotencyKey: key() });
    expect(mismatch.status).toBe(400);
  });

  it('is limited to owner and finance', async () => {
    for (const who of [staff, viewer]) {
      expect((await who.api('POST', '/api/finance/income', { amount: 1_00, businessDate: '2026-02-06', accountId, paymentMethod: 'cash', idempotencyKey: key() })).status).toBe(403);
    }
  });
});

describe('expenses (§1.4) and approval', () => {
  it('posts owner and finance expenses immediately', async () => {
    const before = await balance();
    const res = await finance.api('POST', '/api/finance/expenses', {
      amount: 300_00, businessDate: '2026-02-10', accountId, categoryId: cat.id, subcategoryId: cat.subId, paidBy: 'Abebe', idempotencyKey: key(),
    });
    expect(res.body).toMatchObject({ status: 'posted', categoryName: 'Raw materials', subcategoryName: 'metal', paidBy: 'Abebe' });
    expect(await balance()).toBe(before - 300_00);
  });

  it('holds staff expenses as pending: no effect until approved', async () => {
    const before = await balance();
    const pending = (await expense(staff, { amount: 75_00 })).body;
    expect(pending.status).toBe('pending');
    expect(await balance()).toBe(before);

    const approved = await finance.api('POST', `/api/finance/entries/${pending.id}/approve`);
    expect(approved.status).toBe(200);
    expect(approved.body).toMatchObject({ status: 'posted', approvedBy: finance.user.id });
    expect(await balance()).toBe(before - 75_00);
  });

  it('rejects with a reason and never affects balances', async () => {
    const before = await balance();
    const pending = (await expense(staff)).body;
    expect((await finance.api('POST', `/api/finance/entries/${pending.id}/reject`, { reason: 'No' })).status).toBe(400); // too short
    const rejected = await finance.api('POST', `/api/finance/entries/${pending.id}/reject`, { reason: 'Not a business expense' });
    expect(rejected.body).toMatchObject({ status: 'rejected', rejectionReason: 'Not a business expense', rejectedBy: finance.user.id });
    expect(await balance()).toBe(before);
    expect((await finance.api('POST', `/api/finance/entries/${pending.id}/approve`)).status).toBe(409);
    await expect(prisma.financeEntry.update({ where: { id: pending.id }, data: { status: 'posted' } })).rejects.toThrow(/immutable/);
  });

  it('lets exactly one approver decide when two act at once', async () => {
    const pending = (await expense(staff)).body;
    const results = await Promise.all([
      owner.api('POST', `/api/finance/entries/${pending.id}/approve`),
      finance.api('POST', `/api/finance/entries/${pending.id}/reject`, { reason: 'Duplicate of another' }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('does not let staff or viewers approve', async () => {
    const pending = (await expense(staff)).body;
    expect((await staff2.api('POST', `/api/finance/entries/${pending.id}/approve`)).status).toBe(403);
    expect((await viewer.api('POST', `/api/finance/entries/${pending.id}/approve`)).status).toBe(403);
  });

  it('shows staff only their own submissions', async () => {
    const mine = (await expense(staff)).body;
    const theirs = (await expense(staff2)).body;
    const list = (await staff.api('GET', '/api/finance/entries?limit=200')).body.items;
    expect(list.every((e: any) => e.createdBy === staff.user.id)).toBe(true);
    expect(list.some((e: any) => e.id === mine.id)).toBe(true);
    expect((await staff.api('GET', `/api/finance/entries/${theirs.id}`)).status).toBe(404);
    expect((await finance.api('GET', `/api/finance/entries/${theirs.id}`)).status).toBe(200);
  });

  it('requires a subcategory of the chosen category, and a description for "Other"', async () => {
    const cats = (await owner.api('GET', '/api/finance/categories')).body;
    const utilities = cats.find((c: any) => c.name === 'Utilities');
    expect((await expense(owner, { subcategoryId: utilities.subcategories[0].id })).status).toBe(400);
    expect((await expense(owner, { categoryId: other.id, subcategoryId: other.subId })).status).toBe(400);
    expect((await expense(owner, { categoryId: other.id, subcategoryId: other.subId, description: 'Office kettle' })).status).toBe(201);
  });

  it('refuses deactivated categories', async () => {
    const tmp = await prisma.expenseCategory.create({ data: { name: `Temp ${uid()}`, active: false, subcategories: { create: { name: 'x' } } }, include: { subcategories: true } });
    expect((await expense(owner, { categoryId: tmp.id, subcategoryId: tmp.subcategories[0].id })).status).toBe(400);
  });

  it('gives staff account names for the expense form, but no balances', async () => {
    const options = (await staff.api('GET', '/api/finance/accounts/options')).body;
    expect(options.find((o: any) => o.id === accountId)).toEqual({ id: accountId, name: expect.any(String), type: 'cash' });
    expect(JSON.stringify(options)).not.toMatch(/balance/i);
    expect((await viewer.api('GET', '/api/finance/accounts/options')).status).toBe(403);
  });

  it('makes expenses retry-safe too', async () => {
    const k = key();
    const [a, b] = await Promise.all([expense(staff, { idempotencyKey: k }), expense(staff, { idempotencyKey: k })]);
    expect(a.body.id).toBe(b.body.id);
    expect(await prisma.financeEntry.count({ where: { idempotencyKey: k } })).toBe(1);
  });
});

describe('receipt photos', () => {
  it('accepts real images and PDFs, judged by content not name', async () => {
    expect((await upload(staff)).status).toBe(201);
    const pdf = await upload(staff, Buffer.from('%PDF-1.4\n%fake but valid header\n'), 'r.pdf', 'application/pdf');
    expect(pdf).toMatchObject({ status: 201, body: { contentType: 'application/pdf' } });
    // A script renamed to .jpg and labelled image/jpeg is still refused
    expect((await upload(staff, Buffer.from('<script>alert(1)</script>'), 'evil.jpg', 'image/jpeg')).status).toBe(400);
  });

  it('refuses files over 5 MB', async () => {
    const big = Buffer.concat([JPEG, Buffer.alloc(5 * 1024 * 1024)]);
    expect((await upload(staff, big)).status).toBe(413);
  });

  it('attaches receipts to an expense and serves them only to authorized users', async () => {
    const receipt = (await upload(staff)).body;
    const entry = (await expense(staff, { receiptIds: [receipt.id] })).body;
    expect(entry.receiptIds).toEqual([receipt.id]);

    const fetchAs = (who: typeof owner) => app.inject({ method: 'GET', url: `/api/finance/receipts/${receipt.id}`, headers: { cookie: who.cookie } });
    const mine = await fetchAs(staff);
    expect(mine.statusCode).toBe(200);
    expect(mine.headers['content-type']).toBe('image/jpeg');
    expect(mine.headers['cache-control']).toBe('private, no-store');
    expect(Buffer.compare(mine.rawPayload, JPEG)).toBe(0);
    expect((await fetchAs(finance)).statusCode).toBe(200);
    expect((await fetchAs(staff2)).statusCode).toBe(404);
    expect((await fetchAs(viewer)).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: `/api/finance/receipts/${receipt.id}` })).statusCode).toBe(401);
  });

  it("refuses someone else's upload and an already-attached receipt", async () => {
    const theirs = (await upload(staff2)).body;
    expect((await expense(staff, { receiptIds: [theirs.id] })).status).toBe(400);
    const mine = (await upload(staff)).body;
    await expense(staff, { receiptIds: [mine.id] });
    expect((await expense(staff, { receiptIds: [mine.id] })).status).toBe(400);
  });

  it('adds a receipt to a posted expense later without editing the entry', async () => {
    const posted = (await expense(finance)).body;
    expect(posted.receiptIds).toEqual([]);
    const receipt = (await upload(finance)).body;
    const res = await finance.api('POST', `/api/finance/entries/${posted.id}/receipts`, { receiptIds: [receipt.id] });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: posted.id, amount: posted.amount, status: 'posted', receiptIds: [receipt.id] });
  });

  it('keeps receipts and attachments immutable in the database', async () => {
    const receipt = (await upload(owner)).body;
    await expect(prisma.receipt.delete({ where: { id: receipt.id } })).rejects.toThrow(/cannot be changed or deleted/);
    const entry = (await expense(owner, { receiptIds: [receipt.id] })).body;
    await expect(prisma.entryReceipt.deleteMany({ where: { entryId: entry.id } })).rejects.toThrow(/cannot be changed or removed/);
  });
});
