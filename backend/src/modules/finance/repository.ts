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

function toAccountResponse(
  a: { id: string; name: string; type: string; openingBalance: bigint; openingDate: Date; active: boolean; createdAt: Date },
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
    createdAt: a.createdAt.toISOString(),
  };
}

export async function findAccounts(): Promise<AccountResponse[]> {
  const [accounts, bal] = await Promise.all([
    prisma.financeAccount.findMany({ orderBy: [{ active: 'desc' }, { name: 'asc' }] }),
    balances(),
  ]);
  return accounts.map((a) => toAccountResponse(a, bal.get(a.id) ?? fromDb(a.openingBalance)));
}

export async function findAccount(id: string): Promise<AccountResponse | null> {
  const a = await prisma.financeAccount.findUnique({ where: { id } });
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
  createdBy: string;
}): Promise<AccountResponse> {
  const a = await prisma.financeAccount.create({ data: { ...data, openingBalance: BigInt(data.openingBalance) } });
  return toAccountResponse(a, data.openingBalance);
}

export async function updateAccount(id: string, data: { name?: string; active?: boolean }): Promise<AccountResponse> {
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
    accountName: e.account.name,
    toAccountId: e.toAccountId,
    toAccountName: e.toAccount?.name ?? null,
    paymentMethod: e.paymentMethod,
    customerId: e.customerId,
    customerName: e.customer?.name ?? null,
    orderId: e.orderId,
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
