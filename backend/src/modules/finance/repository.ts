import prisma, { Prisma } from '../../lib/prisma.js';
import { fromDb, fromDbDate } from '../../lib/money.js';
import type { AccountResponse, EntryResponse } from './types.js';

type TxClient = Prisma.TransactionClient;

// ── Accounts ────────────────────────────────────────────

/** Opening balance + every posted entry touching the account. Never stored. */
const balanceSql = Prisma.sql`
  SELECT a.id,
         a.opening_balance + COALESCE(SUM(
           CASE
             WHEN e.kind = 'income'   AND e.account_id    = a.id THEN  e.amount
             WHEN e.kind = 'expense'  AND e.account_id    = a.id THEN -e.amount
             WHEN e.kind = 'transfer' AND e.account_id    = a.id THEN -e.amount
             WHEN e.kind = 'transfer' AND e.to_account_id = a.id THEN  e.amount
           END), 0) AS balance
  FROM finance.accounts a
  LEFT JOIN finance.entries e
    ON e.status = 'posted' AND (e.account_id = a.id OR e.to_account_id = a.id)
`;

async function balances(client: TxClient | typeof prisma = prisma): Promise<Map<string, number>> {
  const rows = await client.$queryRaw<Array<{ id: string; balance: bigint }>>`${balanceSql} GROUP BY a.id`;
  return new Map(rows.map((r) => [r.id, fromDb(r.balance)]));
}

const accountInclude = { holder: { select: { name: true } } } as const;

function toAccountResponse(
  a: { id: string; name: string; type: string; openingBalance: bigint; openingDate: Date; active: boolean; createdAt: Date; holderId: string | null; holder?: { name: string } | null },
  balance: number
): AccountResponse {
  return {
    id: a.id,
    name: a.name,
    type: a.type as AccountResponse['type'],
    openingBalance: fromDb(a.openingBalance),
    openingDate: fromDbDate(a.openingDate),
    balance,
    active: a.active,
    holderId: a.holderId,
    holderName: a.holder?.name ?? null,
    createdAt: a.createdAt.toISOString(),
  };
}

export async function findAccounts(): Promise<AccountResponse[]> {
  const [accounts, bal] = await Promise.all([
    prisma.financeAccount.findMany({ include: accountInclude, orderBy: [{ active: 'desc' }, { name: 'asc' }] }),
    balances(),
  ]);
  return accounts.map((a) => toAccountResponse(a, bal.get(a.id) ?? fromDb(a.openingBalance)));
}

export async function findAccount(id: string): Promise<AccountResponse | null> {
  const a = await prisma.financeAccount.findUnique({ where: { id }, include: accountInclude });
  if (!a) return null;
  return toAccountResponse(a, (await balances()).get(a.id) ?? fromDb(a.openingBalance));
}

export async function findAccountRaw(id: string, tx: TxClient | typeof prisma = prisma) {
  return tx.financeAccount.findUnique({ where: { id } });
}

export async function createAccount(data: {
  name: string;
  type: AccountResponse['type'];
  openingBalance: number;
  openingDate: Date;
  holderId?: string | null;
  createdBy: string;
}): Promise<AccountResponse> {
  const a = await prisma.financeAccount.create({ data: { ...data, openingBalance: BigInt(data.openingBalance) }, include: accountInclude });
  return toAccountResponse(a, data.openingBalance);
}

export async function updateAccount(id: string, data: { name?: string; active?: boolean; holderId?: string | null }): Promise<AccountResponse> {
  await prisma.financeAccount.update({ where: { id }, data });
  return (await findAccount(id))!;
}

// ── Entries ─────────────────────────────────────────────

const entryInclude = {
  account: { select: { name: true } },
  toAccount: { select: { name: true } },
  customer: { select: { name: true } },
  category: { select: { name: true } },
  subcategory: { select: { name: true } },
  supplier: { select: { name: true } },
  creator: { select: { name: true } },
  approver: { select: { name: true } },
  rejecter: { select: { name: true } },
  reimburser: { select: { name: true } },
  reversedBy: { select: { id: true } },
  receipts: { select: { receiptId: true }, orderBy: { attachedAt: 'asc' } },
} satisfies Prisma.FinanceEntryInclude;

type EntryRow = Prisma.FinanceEntryGetPayload<{ include: typeof entryInclude }>;

function toEntryResponse(e: EntryRow): EntryResponse {
  return {
    id: e.id,
    kind: e.kind,
    status: e.status,
    amount: fromDb(e.amount),
    businessDate: fromDbDate(e.businessDate),
    accountId: e.accountId,
    accountName: e.account?.name ?? null,
    toAccountId: e.toAccountId,
    toAccountName: e.toAccount?.name ?? null,
    paymentMethod: e.paymentMethod,
    customerId: e.customerId,
    customerName: e.customer?.name ?? null,
    orderId: e.orderId,
    paymentPurpose: e.paymentPurpose,
    categoryId: e.categoryId,
    categoryName: e.category?.name ?? null,
    subcategoryId: e.subcategoryId,
    subcategoryName: e.subcategory?.name ?? null,
    supplierId: e.supplierId,
    supplierName: e.supplier?.name ?? null,
    billId: e.billId,
    paidBy: e.paidBy,
    description: e.description,
    receiptIds: e.receipts.map((r) => r.receiptId),
    reversalOfId: e.reversalOfId,
    reversedById: e.reversedBy?.id ?? null,
    overBudgetReason: e.overBudgetReason,
    createdBy: e.createdBy,
    createdByName: e.creator.name,
    createdAt: e.createdAt.toISOString(),
    approvedBy: e.approvedBy,
    approvedByName: e.approver?.name ?? null,
    approvedAt: e.approvedAt?.toISOString() ?? null,
    reimburse: e.reimburse,
    spentOn: e.spentOn ? fromDbDate(e.spentOn) : null,
    reimbursedByName: e.reimburser?.name ?? null,
    reimbursedAt: e.reimbursedAt?.toISOString() ?? null,
    rejectedBy: e.rejectedBy,
    rejectedByName: e.rejecter?.name ?? null,
    rejectedAt: e.rejectedAt?.toISOString() ?? null,
    rejectionReason: e.rejectionReason,
  };
}

export async function findEntry(id: string, tx: TxClient | typeof prisma = prisma): Promise<EntryResponse | null> {
  const e = await tx.financeEntry.findUnique({ where: { id }, include: entryInclude });
  return e ? toEntryResponse(e) : null;
}

export async function findEntryByKey(idempotencyKey: string): Promise<EntryResponse | null> {
  const e = await prisma.financeEntry.findUnique({ where: { idempotencyKey }, include: entryInclude });
  return e ? toEntryResponse(e) : null;
}

export async function findEntries(params: {
  kind?: string;
  status?: string;
  accountId?: string;
  createdBy?: string;
  from?: Date;
  to?: Date;
  limit: number;
  offset: number;
}): Promise<{ items: EntryResponse[]; total: number }> {
  const where: Prisma.FinanceEntryWhereInput = {};
  if (params.kind) where.kind = params.kind as EntryResponse['kind'];
  if (params.status) where.status = params.status as EntryResponse['status'];
  if (params.accountId) where.OR = [{ accountId: params.accountId }, { toAccountId: params.accountId }];
  if (params.createdBy) where.createdBy = params.createdBy;
  if (params.from || params.to) {
    where.businessDate = {};
    if (params.from) where.businessDate.gte = params.from;
    if (params.to) where.businessDate.lte = params.to;
  }
  const [rows, total] = await Promise.all([
    prisma.financeEntry.findMany({
      where,
      include: entryInclude,
      orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }],
      take: params.limit,
      skip: params.offset,
    }),
    prisma.financeEntry.count({ where }),
  ]);
  return { items: rows.map(toEntryResponse), total };
}

export async function insertEntry(tx: TxClient, data: Prisma.FinanceEntryUncheckedCreateInput): Promise<EntryResponse> {
  const e = await tx.financeEntry.create({ data, include: entryInclude });
  return toEntryResponse(e);
}

export async function findEntryRaw(id: string, tx: TxClient | typeof prisma = prisma) {
  return tx.financeEntry.findUnique({ where: { id }, include: { reversedBy: { select: { id: true } } } });
}

/** Lock a pending/posted entry for a decision, so two approvers can't both decide it. */
export async function lockEntry(tx: TxClient, id: string) {
  await tx.$queryRaw`SELECT id FROM finance.entries WHERE id = ${id}::uuid FOR UPDATE`;
  return tx.financeEntry.findUnique({ where: { id } });
}

export async function decideEntry(
  tx: TxClient,
  id: string,
  data: Pick<Prisma.FinanceEntryUncheckedUpdateInput, 'status' | 'approvedBy' | 'approvedAt' | 'rejectedBy' | 'rejectedAt' | 'rejectionReason' | 'overBudgetReason'>
): Promise<EntryResponse> {
  const e = await tx.financeEntry.update({ where: { id }, data, include: entryInclude });
  return toEntryResponse(e);
}

/** Expenses in one approval stage: oldest first while waiting, newest decisions first when rejected. */
export async function approvalStage(status: 'pending' | 'approved' | 'rejected', filters: { createdBy?: string; categoryId?: string }, cap: number) {
  const where: Prisma.FinanceEntryWhereInput = { kind: 'expense', status, ...(filters.createdBy && { createdBy: filters.createdBy }), ...(filters.categoryId && { categoryId: filters.categoryId }) };
  const rows = await prisma.financeEntry.findMany({
    where,
    include: entryInclude,
    orderBy: status === 'rejected' ? { rejectedAt: 'desc' } : [{ createdAt: 'asc' }, { id: 'asc' }],
    take: cap,
  });
  return rows.map(toEntryResponse);
}

/** Pay back an approved claim: it is posted on the payment date against the paying account. */
export async function payClaim(
  tx: TxClient,
  id: string,
  data: { accountId: string; paidOn: Date; paymentMethod: Prisma.FinanceEntryUncheckedUpdateInput['paymentMethod']; reimbursedBy: string }
): Promise<EntryResponse> {
  const e = await tx.financeEntry.update({
    where: { id },
    data: { status: 'posted', accountId: data.accountId, businessDate: data.paidOn, paymentMethod: data.paymentMethod, reimbursedBy: data.reimbursedBy, reimbursedAt: new Date() },
    include: entryInclude,
  });
  return toEntryResponse(e);
}

// ── Categories and suppliers (lookups) ──────────────────

export async function findCategories(includeInactive: boolean) {
  return prisma.expenseCategory.findMany({
    where: includeInactive ? {} : { active: true },
    include: { subcategories: { where: includeInactive ? {} : { active: true }, orderBy: { name: 'asc' } } },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
  });
}

export async function findSubcategory(tx: TxClient | typeof prisma, id: string) {
  return tx.expenseSubcategory.findUnique({ where: { id }, include: { category: true } });
}

export async function findSupplier(tx: TxClient | typeof prisma, id: string) {
  return tx.supplier.findUnique({ where: { id } });
}

// ── Receipts ────────────────────────────────────────────

export async function createReceipt(data: { contentType: string; sizeBytes: number; sha256: string; data: Buffer; uploadedBy: string }) {
  // Prisma's Bytes type wants a plain ArrayBuffer-backed view
  const bytes = new Uint8Array(data.data.byteLength);
  bytes.set(data.data);
  const r = await prisma.receipt.create({
    data: { ...data, data: bytes },
    select: { id: true, contentType: true, sizeBytes: true, createdAt: true },
  });
  return { ...r, createdAt: r.createdAt.toISOString() };
}

export async function findReceipt(id: string) {
  return prisma.receipt.findUnique({
    where: { id },
    include: { attachment: { include: { entry: { select: { createdBy: true } } } } },
  });
}

export async function findReceiptsMeta(tx: TxClient, ids: string[]) {
  return tx.receipt.findMany({ where: { id: { in: ids } }, select: { id: true, uploadedBy: true, attachment: { select: { id: true } } } });
}

export async function attachReceipts(tx: TxClient, entryId: string, receiptIds: string[], attachedBy: string) {
  if (receiptIds.length === 0) return;
  await tx.entryReceipt.createMany({ data: receiptIds.map((receiptId) => ({ entryId, receiptId, attachedBy })) });
}

// ── Budgets (§1.4a) ─────────────────────────────────────

/** [first day of month, first day of next month) for a YYYY-MM-DD date. */
export function monthRange(date: Date): { start: Date; next: Date } {
  const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
  const next = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
  return { start, next };
}

/**
 * Per category for one month: spent = posted expenses (reversals net them out),
 * committed = unpaid remainder of open (non-voided) bills dated that month, plus approved
 * claims not yet paid back (by spend month), plus purchase orders not yet billed (by order month).
 */
export async function spendingForMonth(client: TxClient | typeof prisma, start: Date, next: Date, categoryId?: string) {
  // Plain dates: comparing a DATE column with a timestamp would shift by the server's time zone
  const startDay = fromDbDate(start);
  const nextDay = fromDbDate(next);
  const byCategory = categoryId ? Prisma.sql`AND category_id = ${categoryId}::uuid` : Prisma.empty;
  const byBillCategory = categoryId ? Prisma.sql`AND b.category_id = ${categoryId}::uuid` : Prisma.empty;
  const [spent, committed, claims] = await Promise.all([
    client.$queryRaw<Array<{ category_id: string; total: bigint }>>`
      SELECT category_id, SUM(amount) AS total
      FROM finance.entries
      WHERE kind = 'expense' AND status = 'posted' AND business_date >= ${startDay}::date AND business_date < ${nextDay}::date ${byCategory}
      GROUP BY category_id`,
    client.$queryRaw<Array<{ category_id: string; total: bigint }>>`
      SELECT b.category_id, SUM(GREATEST(b.amount - COALESCE(p.paid, 0), 0)) AS total
      FROM finance.supplier_bills b
      LEFT JOIN (
        SELECT bill_id, SUM(amount) AS paid FROM finance.entries
        WHERE status = 'posted' AND bill_id IS NOT NULL GROUP BY bill_id
      ) p ON p.bill_id = b.id
      WHERE b.voided_at IS NULL AND b.bill_date >= ${startDay}::date AND b.bill_date < ${nextDay}::date ${byBillCategory}
      GROUP BY b.category_id`,
    // Approved claims not yet paid back, in the month the money was spent
    client.$queryRaw<Array<{ category_id: string; total: bigint }>>`
      SELECT category_id, SUM(amount) AS total
      FROM finance.entries
      WHERE kind = 'expense' AND status = 'approved' AND business_date >= ${startDay}::date AND business_date < ${nextDay}::date ${byCategory}
      GROUP BY category_id`,
  ]);
  const committedTotals = new Map<string, number>();
  for (const r of [...committed, ...claims]) committedTotals.set(r.category_id, (committedTotals.get(r.category_id) ?? 0) + fromDb(r.total));
  // Purchase orders not yet billed. Purchasing imports Finance, so it's loaded lazily here
  const purchasing = await import('../purchasing/index.js');
  for (const [id, total] of await purchasing.committedByCategory(start, next, categoryId)) {
    committedTotals.set(id, (committedTotals.get(id) ?? 0) + total);
  }
  return {
    spent: new Map(spent.map((r) => [r.category_id, fromDb(r.total)])),
    committed: committedTotals,
  };
}

export async function findBudgets(client: TxClient | typeof prisma, month: Date, categoryId?: string) {
  return client.budget.findMany({ where: { month, ...(categoryId && { categoryId }) } });
}

export async function upsertBudget(data: { categoryId: string; month: Date; amount: number; setBy: string }) {
  return prisma.budget.upsert({
    where: { categoryId_month: { categoryId: data.categoryId, month: data.month } },
    create: { ...data, amount: BigInt(data.amount) },
    update: { amount: BigInt(data.amount), setBy: data.setBy },
  });
}

/** Serialize concurrent postings against one category-month, so two can't both fit under the budget. */
export async function lockCategoryMonth(tx: TxClient, categoryId: string, monthStart: Date) {
  const lockKey = `${categoryId}:${monthStart.toISOString().slice(0, 7)}`;
  // $executeRaw: the lock function returns void, which $queryRaw can't deserialize
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
}

// ── Category management ─────────────────────────────────

export async function createCategory(data: { name: string; requiresDescription: boolean; subcategories: string[] }) {
  const max = await prisma.expenseCategory.aggregate({ _max: { sortOrder: true } });
  return prisma.expenseCategory.create({
    data: {
      name: data.name,
      requiresDescription: data.requiresDescription,
      sortOrder: (max._max.sortOrder ?? 0) + 1,
      subcategories: { create: data.subcategories.map((name) => ({ name })) },
    },
  });
}

export async function createSubcategory(categoryId: string, name: string) {
  return prisma.expenseSubcategory.create({ data: { categoryId, name } });
}

export async function setCategoryActive(id: string, active: boolean) {
  return prisma.expenseCategory.update({ where: { id }, data: { active } });
}

export async function setSubcategoryActive(id: string, active: boolean) {
  return prisma.expenseSubcategory.update({ where: { id }, data: { active } });
}

// ── Suppliers ───────────────────────────────────────────

export const findSuppliers = (includeInactive: boolean) =>
  prisma.supplier.findMany({ where: includeInactive ? {} : { active: true }, orderBy: { name: 'asc' } });

export const createSupplier = (data: { name: string; contactInfo?: string | null }) => prisma.supplier.create({ data });

export const updateSupplier = (id: string, data: { active?: boolean; contactInfo?: string | null }) => prisma.supplier.update({ where: { id }, data });

// ── Supplier bills (§1.5) ───────────────────────────────

const billInclude = {
  supplier: { select: { name: true } },
  category: { select: { name: true } },
  subcategory: { select: { name: true } },
  creator: { select: { name: true } },
} satisfies Prisma.SupplierBillInclude;

type BillRow = Prisma.SupplierBillGetPayload<{ include: typeof billInclude }>;

/** Paid so far per bill: posted payment entries, with reversals netting out. */
export async function paidByBill(client: TxClient | typeof prisma, billIds?: string[]): Promise<Map<string, number>> {
  const rows = await client.financeEntry.groupBy({
    by: ['billId'],
    where: { status: 'posted', billId: billIds ? { in: billIds } : { not: null } },
    _sum: { amount: true },
  });
  return new Map(rows.map((r) => [r.billId!, fromDb(r._sum.amount)]));
}

export function toBillResponse(b: BillRow, paid: number, today: string) {
  const amount = fromDb(b.amount);
  const remaining = Math.max(amount - paid, 0);
  const dueDate = fromDbDate(b.dueDate);
  const status = b.voidedAt ? 'voided' : remaining === 0 ? 'paid' : dueDate < today ? 'overdue' : 'open';
  return {
    id: b.id,
    supplierId: b.supplierId,
    supplierName: b.supplier.name,
    categoryId: b.categoryId,
    categoryName: b.category.name,
    subcategoryId: b.subcategoryId,
    subcategoryName: b.subcategory.name,
    amount,
    paid,
    remaining,
    billDate: fromDbDate(b.billDate),
    dueDate,
    reference: b.reference,
    description: b.description,
    recurringBillId: b.recurringBillId,
    purchaseOrderId: b.purchaseOrderId,
    periodMonth: b.periodMonth ? fromDbDate(b.periodMonth).slice(0, 7) : null,
    status: status as 'open' | 'paid' | 'overdue' | 'voided',
    voidedAt: b.voidedAt?.toISOString() ?? null,
    voidReason: b.voidReason,
    createdBy: b.createdBy,
    createdByName: b.creator.name,
    createdAt: b.createdAt.toISOString(),
  };
}

export async function findBills(where: Prisma.SupplierBillWhereInput, today: string) {
  const bills = await prisma.supplierBill.findMany({ where, include: billInclude, orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }] });
  const paid = await paidByBill(prisma, bills.map((b) => b.id));
  return bills.map((b) => toBillResponse(b, paid.get(b.id) ?? 0, today));
}

export async function findBill(client: TxClient | typeof prisma, id: string, today: string) {
  const b = await client.supplierBill.findUnique({ where: { id }, include: billInclude });
  if (!b) return null;
  return toBillResponse(b, (await paidByBill(client, [id])).get(id) ?? 0, today);
}

/** Per purchase order: total of its non-voided bills and what has been paid on them. */
export async function billTotalsByPurchaseOrder(orderIds: string[], client: TxClient | typeof prisma = prisma) {
  if (orderIds.length === 0) return new Map<string, { billed: number; paid: number }>();
  const rows = await client.$queryRaw<Array<{ purchase_order_id: string; billed: bigint; paid: bigint }>>`
    SELECT b.purchase_order_id,
           SUM(b.amount) AS billed,
           COALESCE(SUM((SELECT SUM(e.amount) FROM finance.entries e WHERE e.bill_id = b.id AND e.status = 'posted')), 0) AS paid
    FROM finance.supplier_bills b
    WHERE b.voided_at IS NULL AND b.purchase_order_id = ANY(${orderIds}::uuid[])
    GROUP BY b.purchase_order_id`;
  return new Map(rows.map((r) => [r.purchase_order_id, { billed: fromDb(r.billed), paid: fromDb(r.paid) }]));
}

export const findBillByKey = (idempotencyKey: string, client: TxClient | typeof prisma = prisma) =>
  client.supplierBill.findUnique({ where: { idempotencyKey }, select: { id: true, createdBy: true } });

export async function lockBill(tx: TxClient, id: string) {
  await tx.$queryRaw`SELECT id FROM finance.supplier_bills WHERE id = ${id}::uuid FOR UPDATE`;
}

export const insertBill = (tx: TxClient, data: Prisma.SupplierBillUncheckedCreateInput) => tx.supplierBill.create({ data });

export const voidBill = (tx: TxClient, id: string, data: { voidedBy: string; voidReason: string }) =>
  tx.supplierBill.update({ where: { id }, data: { ...data, voidedAt: new Date() } });

// ── Recurring bills ─────────────────────────────────────

export const findRecurringBills = (includeInactive: boolean) =>
  prisma.recurringBill.findMany({
    where: includeInactive ? {} : { active: true },
    include: {
      supplier: { select: { name: true } },
      category: { select: { name: true } },
      subcategory: { select: { name: true } },
      bills: { select: { periodMonth: true } },
    },
    orderBy: { name: 'asc' },
  });

export const createRecurringBill = (data: Prisma.RecurringBillUncheckedCreateInput) => prisma.recurringBill.create({ data });
export const setRecurringActive = (id: string, active: boolean) => prisma.recurringBill.update({ where: { id }, data: { active } });
export const findRecurringBill = (client: TxClient | typeof prisma, id: string) => client.recurringBill.findUnique({ where: { id } });

// ── What is owed (§1.5) ─────────────────────────────────
// A read across the orders schema, like the reporting module: no writes, no joins
// from the orders side.

export async function customerBalances() {
  // Raw inputs only: totals are computed by lib/pricing so every screen agrees
  return prisma.$queryRaw<Array<{
    order_id: string; customer_id: string; customer_name: string; status: string;
    requested_delivery_date: Date; price: bigint | null; vat_rate_bp: number; deposit_percent: number;
    line_count: bigint; unpriced_lines: bigint; line_subtotal: bigint | null; paid: bigint;
  }>>`
    SELECT o.id AS order_id, c.id AS customer_id, c.name AS customer_name, o.status::text AS status,
           o.requested_delivery_date, o.price, o.vat_rate_bp, o.deposit_percent,
           (SELECT COUNT(*) FROM orders.order_line_items li WHERE li.order_id = o.id) AS line_count,
           (SELECT COUNT(*) FROM orders.order_line_items li WHERE li.order_id = o.id AND li.unit_price IS NULL) AS unpriced_lines,
           (SELECT SUM(li.quantity::bigint * li.unit_price) FROM orders.order_line_items li WHERE li.order_id = o.id) AS line_subtotal,
           COALESCE((SELECT SUM(e.amount) FROM finance.entries e
                     WHERE e.order_id = o.id AND e.kind = 'income' AND e.status = 'posted'), 0) AS paid
    FROM orders.orders o
    JOIN orders.customers c ON c.id = o.customer_id
    ORDER BY c.name, o.requested_delivery_date`;
}

// ── Reports (§1.6, §1.7) ────────────────────────────────
// Dates are business dates (YYYY-MM-DD). "Created after a period" compares created_at
// with midnight Africa/Addis_Ababa (UTC+3, no DST) at the start of the next day.

const addisMidnight = (day: string) => new Date(`${day}T00:00:00+03:00`);
const asDate = (day: string) => new Date(`${day}T00:00:00Z`);

/** Per account: opening balance (once opened) + effect of posted entries dated on or before `day`. */
export async function balancesAsOf(day: string): Promise<Map<string, number>> {
  const rows = await prisma.$queryRaw<Array<{ id: string; balance: bigint }>>`
    SELECT a.id,
           (CASE WHEN a.opening_date <= ${day}::date THEN a.opening_balance ELSE 0 END)
           + COALESCE(SUM(
               CASE
                 WHEN e.kind = 'income'   AND e.account_id    = a.id THEN  e.amount
                 WHEN e.kind = 'expense'  AND e.account_id    = a.id THEN -e.amount
                 WHEN e.kind = 'transfer' AND e.account_id    = a.id THEN -e.amount
                 WHEN e.kind = 'transfer' AND e.to_account_id = a.id THEN  e.amount
               END), 0) AS balance
    FROM finance.accounts a
    LEFT JOIN finance.entries e
      ON e.status = 'posted' AND e.business_date <= ${day}::date AND (e.account_id = a.id OR e.to_account_id = a.id)
    GROUP BY a.id`;
  return new Map(rows.map((r) => [r.id, fromDb(r.balance)]));
}

/** Posted entries touching one account and dated within [from, to], in posting order. */
export async function accountLines(accountId: string, from: string, to: string) {
  const rows = await prisma.financeEntry.findMany({
    where: { status: 'posted', businessDate: { gte: asDate(from), lte: asDate(to) }, OR: [{ accountId }, { toAccountId: accountId }] },
    include: entryInclude,
    orderBy: [{ businessDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  });
  return rows.map(toEntryResponse);
}

/** Per account, posted flows dated within [from, to]. Transfers are kept apart from in/out. */
export async function flowsBetween(from: string, to: string) {
  const rows = await prisma.$queryRaw<Array<{ id: string; money_in: bigint; money_out: bigint; transfers_in: bigint; transfers_out: bigint }>>`
    SELECT a.id,
           COALESCE(SUM(CASE WHEN e.kind = 'income'   AND e.account_id    = a.id THEN e.amount END), 0) AS money_in,
           COALESCE(SUM(CASE WHEN e.kind = 'expense'  AND e.account_id    = a.id THEN e.amount END), 0) AS money_out,
           COALESCE(SUM(CASE WHEN e.kind = 'transfer' AND e.to_account_id = a.id THEN e.amount END), 0) AS transfers_in,
           COALESCE(SUM(CASE WHEN e.kind = 'transfer' AND e.account_id    = a.id THEN e.amount END), 0) AS transfers_out
    FROM finance.accounts a
    LEFT JOIN finance.entries e
      ON e.status = 'posted' AND e.business_date BETWEEN ${from}::date AND ${to}::date
     AND (e.account_id = a.id OR e.to_account_id = a.id)
    GROUP BY a.id`;
  return new Map(
    rows.map((r) => [r.id, { moneyIn: fromDb(r.money_in), moneyOut: fromDb(r.money_out), transfersIn: fromDb(r.transfers_in), transfersOut: fromDb(r.transfers_out) }])
  );
}

/** Posted spending per category and subcategory within [from, to] (reversals net out). */
export async function spendingBySubcategory(from: string, to: string) {
  const rows = await prisma.$queryRaw<Array<{ category_id: string; category: string; subcategory_id: string; subcategory: string; total: bigint }>>`
    SELECT c.id AS category_id, c.name AS category, s.id AS subcategory_id, s.name AS subcategory, SUM(e.amount) AS total
    FROM finance.entries e
    JOIN finance.expense_categories c ON c.id = e.category_id
    JOIN finance.expense_subcategories s ON s.id = e.subcategory_id
    WHERE e.kind = 'expense' AND e.status = 'posted' AND e.business_date BETWEEN ${from}::date AND ${to}::date
    GROUP BY c.id, c.name, c.sort_order, s.id, s.name
    HAVING SUM(e.amount) <> 0 -- fully reversed spending isn't spending
    ORDER BY c.sort_order, c.name, s.name`;
  return rows.map((r) => ({ categoryId: r.category_id, category: r.category, subcategoryId: r.subcategory_id, subcategory: r.subcategory, total: fromDb(r.total) }));
}

/** Money in / money out per month within [from, to], cash basis. */
export async function monthlyTotals(from: string, to: string) {
  const rows = await prisma.$queryRaw<Array<{ month: Date; money_in: bigint; money_out: bigint }>>`
    SELECT date_trunc('month', e.business_date)::date AS month,
           COALESCE(SUM(CASE WHEN e.kind = 'income'  THEN e.amount END), 0) AS money_in,
           COALESCE(SUM(CASE WHEN e.kind = 'expense' THEN e.amount END), 0) AS money_out
    FROM finance.entries e
    WHERE e.status = 'posted' AND e.kind <> 'transfer' AND e.business_date BETWEEN ${from}::date AND ${to}::date
    GROUP BY 1 ORDER BY 1`;
  return rows.map((r) => ({ month: fromDbDate(r.month).slice(0, 7), moneyIn: fromDb(r.money_in), moneyOut: fromDb(r.money_out) }));
}

/** Posted entries dated within [from, to] but created after `to` ended: late entries and reversals. */
/**
 * When a posted entry took effect: paid back (claims), else approved (staff entries),
 * else created. A staff expense approved, or a claim paid, after its period has ended
 * changes that period just like a late entry.
 */
function postedWithin(gte: Date, lt?: Date): Prisma.FinanceEntryWhereInput {
  const range = { gte, ...(lt && { lt }) };
  return {
    OR: [
      { reimbursedAt: range },
      { reimbursedAt: null, approvedAt: range },
      { reimbursedAt: null, approvedAt: null, createdAt: range },
    ],
  };
}

export async function lateEntries(from: string, to: string, nextDay: string) {
  const rows = await prisma.financeEntry.findMany({
    where: { status: 'posted', businessDate: { gte: asDate(from), lte: asDate(to) }, ...postedWithin(addisMidnight(nextDay)) },
    include: entryInclude,
    orderBy: { createdAt: 'asc' },
  });
  return rows.map(toEntryResponse);
}

/** Posted entries created within [from, to] but dated before `from`: they revised an earlier period. */
export async function entriesChangingEarlierPeriods(from: string, nextDay: string) {
  const rows = await prisma.financeEntry.findMany({
    where: { status: 'posted', businessDate: { lt: asDate(from) }, ...postedWithin(addisMidnight(from), addisMidnight(nextDay)) },
    include: entryInclude,
    orderBy: { businessDate: 'asc' },
  });
  return rows.map(toEntryResponse);
}

/** Months within [from, to] that contain an entry created after that month ended. */
export async function revisedMonths(from: string, to: string): Promise<Set<string>> {
  const rows = await prisma.$queryRaw<Array<{ month: Date }>>`
    SELECT DISTINCT date_trunc('month', e.business_date)::date AS month
    FROM finance.entries e
    WHERE e.status = 'posted' AND e.business_date BETWEEN ${from}::date AND ${to}::date
      AND COALESCE(e.reimbursed_at, e.approved_at, e.created_at)
          >= ((date_trunc('month', e.business_date) + interval '1 month')::date::timestamp AT TIME ZONE 'Africa/Addis_Ababa')`;
  return new Set(rows.map((r) => fromDbDate(r.month).slice(0, 7)));
}

/** Posted original expenses dated within [from, to] that have no receipt attached. */
export async function expensesWithoutReceipt(from: string, to: string) {
  const rows = await prisma.financeEntry.findMany({
    where: {
      kind: 'expense',
      status: 'posted',
      reversalOfId: null,
      reversedBy: null,
      businessDate: { gte: asDate(from), lte: asDate(to) },
      receipts: { none: {} },
    },
    include: entryInclude,
    orderBy: { businessDate: 'asc' },
  });
  return rows.map(toEntryResponse);
}

export async function overBudgetExpenses(from: string, to: string) {
  const rows = await prisma.financeEntry.findMany({
    where: { kind: 'expense', status: 'posted', overBudgetReason: { not: null }, businessDate: { gte: asDate(from), lte: asDate(to) } },
    include: entryInclude,
    orderBy: { businessDate: 'asc' },
  });
  return rows.map(toEntryResponse);
}

export async function transfersBetween(from: string, to: string) {
  const rows = await prisma.financeEntry.findMany({
    where: { kind: 'transfer', status: 'posted', businessDate: { gte: asDate(from), lte: asDate(to) } },
    include: entryInclude,
    orderBy: { businessDate: 'asc' },
  });
  return rows.map(toEntryResponse);
}

/** Money received against an order: posted income, net of reversals. */
export async function orderPaidTotal(orderId: string, client: Prisma.TransactionClient | typeof prisma = prisma): Promise<number> {
  const r = await client.financeEntry.aggregate({ where: { orderId, kind: 'income', status: 'posted' }, _sum: { amount: true } });
  return fromDb(r._sum.amount ?? 0n);
}

export async function orderPaymentEntries(orderId: string): Promise<EntryResponse[]> {
  const rows = await prisma.financeEntry.findMany({
    where: { orderId, kind: 'income', status: 'posted' },
    include: entryInclude,
    orderBy: [{ businessDate: 'asc' }, { createdAt: 'asc' }],
  });
  return rows.map(toEntryResponse);
}
