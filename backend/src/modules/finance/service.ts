import prisma, { Prisma } from '../../lib/prisma.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { can, type Role } from '../../lib/permissions.js';
import { toDbDate } from '../../lib/money.js';
import { createHash } from 'node:crypto';
import * as orders from '../orders/index.js'; // cross-module reads through the barrel
import * as repo from './repository.js';
import type { AccountResponse, Created, EntryResponse } from './types.js';

type TxClient = Prisma.TransactionClient;

export interface Actor {
  id: string;
  role: Role;
}

const isUniqueViolation = (err: unknown, field: string) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002' && String(err.meta?.target ?? '').includes(field);

/**
 * Run a create so that retrying it (double click, dropped connection) returns the
 * original record instead of a duplicate. The unique idempotency_key column makes
 * this race-free: a concurrent duplicate fails the insert and gets the winner back.
 */
async function idempotentEntry(
  idempotencyKey: string,
  actor: Actor,
  create: (tx: TxClient) => Promise<EntryResponse>
): Promise<Created<EntryResponse>> {
  const existing = await repo.findEntryByKey(idempotencyKey);
  if (existing) return replay(existing, actor);
  try {
    return { record: await prisma.$transaction(create), replayed: false };
  } catch (err) {
    if (isUniqueViolation(err, 'idempotency_key')) {
      const winner = await repo.findEntryByKey(idempotencyKey);
      if (winner) return replay(winner, actor);
    }
    throw err;
  }
}

function replay(existing: EntryResponse, actor: Actor): Created<EntryResponse> {
  if (existing.createdBy !== actor.id) {
    throw new ConflictError('This submission key was already used by someone else. Reload the form and try again.');
  }
  return { record: existing, replayed: true };
}

/** An account a new entry may use: exists, active, and opened on or before the business date. */
async function usableAccount(tx: TxClient, id: string, businessDate: string, field: string) {
  const account = await repo.findAccountRaw(id, tx);
  if (!account) throw new ValidationError('Account not found.', { [field]: 'Unknown account' });
  if (!account.active) throw new ValidationError('That account is deactivated.', { [field]: 'Account is deactivated' });
  if (toDbDate(businessDate) < account.openingDate) {
    // Its opening balance already covers everything before that date
    throw new ValidationError(`${account.name} opened on ${account.openingDate.toISOString().slice(0, 10)}; the date can't be earlier.`, {
      businessDate: 'Before the account was opened',
    });
  }
  return account;
}

// ── Accounts ────────────────────────────────────────────

export const listAccounts = () => repo.findAccounts();

export async function createAccount(data: {
  name: string;
  type: AccountResponse['type'];
  openingBalance: number;
  openingDate: string;
  createdBy: string;
}): Promise<AccountResponse> {
  try {
    return await repo.createAccount({ ...data, name: data.name.trim(), openingDate: toDbDate(data.openingDate) });
  } catch (err) {
    if (isUniqueViolation(err, 'name')) throw new ValidationError('An account with that name already exists.', { name: 'Already used' });
    throw err;
  }
}

export async function updateAccount(id: string, data: { name?: string; active?: boolean }): Promise<AccountResponse> {
  if (!(await repo.findAccountRaw(id))) throw new NotFoundError('Account', id);
  try {
    return await repo.updateAccount(id, { ...data, name: data.name?.trim() });
  } catch (err) {
    if (isUniqueViolation(err, 'name')) throw new ValidationError('An account with that name already exists.', { name: 'Already used' });
    throw err;
  }
}

// ── Transfers (§1.2): neither income nor expense ─────────

export async function createTransfer(
  data: { fromAccountId: string; toAccountId: string; amount: number; businessDate: string; description?: string; idempotencyKey: string },
  actor: Actor
): Promise<Created<EntryResponse>> {
  if (data.fromAccountId === data.toAccountId) {
    throw new ValidationError('Choose two different accounts.', { toAccountId: 'Same as the source account' });
  }
  return idempotentEntry(data.idempotencyKey, actor, async (tx) => {
    await usableAccount(tx, data.fromAccountId, data.businessDate, 'fromAccountId');
    await usableAccount(tx, data.toAccountId, data.businessDate, 'toAccountId');
    return repo.insertEntry(tx, {
      kind: 'transfer',
      status: 'posted',
      amount: BigInt(data.amount),
      businessDate: toDbDate(data.businessDate),
      accountId: data.fromAccountId,
      toAccountId: data.toAccountId,
      description: data.description?.trim() || null,
      idempotencyKey: data.idempotencyKey,
      createdBy: actor.id,
    });
  });
}

// ── Reading entries ─────────────────────────────────────

export async function listEntries(
  params: { kind?: string; status?: string; accountId?: string; from?: string; to?: string; limit: number; offset: number },
  actor: Actor
): Promise<{ items: EntryResponse[]; total: number }> {
  return repo.findEntries({
    ...params,
    from: params.from ? toDbDate(params.from) : undefined,
    to: params.to ? toDbDate(params.to) : undefined,
    // Staff see only their own submissions (§1.1)
    createdBy: can(actor.role, 'viewFinance') ? undefined : actor.id,
  });
}

export async function getEntry(id: string, actor: Actor): Promise<EntryResponse> {
  const entry = await repo.findEntry(id);
  if (!entry || (!can(actor.role, 'viewFinance') && entry.createdBy !== actor.id)) {
    throw new NotFoundError('Entry', id); // don't reveal other people's entries exist
  }
  return entry;
}

// ── Reversals: the only way to correct a posted entry ────

export async function reverseEntry(
  id: string,
  data: { reason: string; idempotencyKey: string },
  actor: Actor
): Promise<Created<EntryResponse>> {
  return idempotentEntry(data.idempotencyKey, actor, async (tx) => {
    // Lock the original so concurrent reversals serialize; the unique reversal_of_id is the backstop
    await tx.$queryRaw`SELECT id FROM finance.entries WHERE id = ${id}::uuid FOR UPDATE`;
    const original = await repo.findEntryRaw(id, tx);
    if (!original) throw new NotFoundError('Entry', id);
    if (original.status !== 'posted') throw new ValidationError('Only posted entries can be reversed.');
    if (original.reversalOfId) throw new ValidationError('A reversal cannot itself be reversed; post a new entry instead.');
    if (original.reversedBy) throw new ConflictError('This entry has already been reversed.');
    if (actor.role !== 'owner' && original.createdBy === actor.id) {
      throw new ForbiddenError('You cannot reverse your own entry; ask the owner or another finance user.');
    }

    // Same kind, accounts and classification, amount negated, on the ORIGINAL business
    // date, so the original period's totals are corrected (and that period shows as revised)
    return repo.insertEntry(tx, {
      kind: original.kind,
      status: 'posted',
      amount: -original.amount,
      businessDate: original.businessDate,
      accountId: original.accountId,
      toAccountId: original.toAccountId,
      paymentMethod: original.paymentMethod,
      customerId: original.customerId,
      orderId: original.orderId,
      categoryId: original.categoryId,
      subcategoryId: original.subcategoryId,
      supplierId: original.supplierId,
      billId: original.billId,
      description: data.reason.trim(),
      reversalOfId: original.id,
      idempotencyKey: data.idempotencyKey,
      createdBy: actor.id,
      approvedBy: actor.id,
      approvedAt: new Date(),
    });
  });
}

// ── Shared checks for income and expenses ───────────────

const MAX_RECEIPTS_PER_ENTRY = 5;

/** Receipts the actor uploaded and that aren't attached anywhere yet. */
async function attachableReceipts(tx: TxClient, receiptIds: string[], actor: Actor): Promise<string[]> {
  const ids = [...new Set(receiptIds)];
  if (ids.length > MAX_RECEIPTS_PER_ENTRY) throw new ValidationError(`Attach at most ${MAX_RECEIPTS_PER_ENTRY} receipts.`);
  const found = await repo.findReceiptsMeta(tx, ids);
  for (const id of ids) {
    const r = found.find((f) => f.id === id);
    if (!r || r.uploadedBy !== actor.id) throw new ValidationError('Receipt not found.', { receiptIds: 'Upload the receipt again' });
    if (r.attachment) throw new ValidationError('That receipt is already attached to another entry.', { receiptIds: 'Already attached' });
  }
  return ids;
}

/** An expense must have exactly one active category and subcategory (§1.4a). */
async function expenseClassification(tx: TxClient, subcategoryId: string, categoryId: string, description: string | undefined) {
  const sub = await repo.findSubcategory(tx, subcategoryId);
  if (!sub || sub.categoryId !== categoryId) {
    throw new ValidationError('Choose a subcategory of the selected category.', { subcategoryId: 'Not in that category' });
  }
  if (!sub.active || !sub.category.active) {
    throw new ValidationError('That category is no longer in use.', { categoryId: 'Deactivated' });
  }
  if (sub.category.requiresDescription && !description?.trim()) {
    throw new ValidationError(`A description is required for "${sub.category.name}" expenses.`, { description: 'Required' });
  }
  return sub;
}

// ── Income (§1.3) ───────────────────────────────────────

export async function createIncome(
  data: {
    amount: number;
    businessDate: string;
    accountId: string;
    paymentMethod: EntryResponse['paymentMethod'] & string;
    customerId?: string;
    orderId?: string;
    description?: string;
    receiptIds?: string[];
    idempotencyKey: string;
  },
  actor: Actor
): Promise<Created<EntryResponse>> {
  // Customer and order belong to the Orders module: validate through its interface
  let customerId = data.customerId ?? null;
  if (data.orderId) {
    const order = await orders.getOrder(data.orderId).catch(() => null);
    if (!order) throw new ValidationError('Order not found.', { orderId: 'Unknown order' });
    if (customerId && customerId !== order.customerId) {
      throw new ValidationError('That order belongs to a different customer.', { orderId: 'Different customer' });
    }
    customerId = order.customerId;
  } else if (customerId && !(await orders.getCustomer(customerId).catch(() => null))) {
    throw new ValidationError('Customer not found.', { customerId: 'Unknown customer' });
  }

  return idempotentEntry(data.idempotencyKey, actor, async (tx) => {
    await usableAccount(tx, data.accountId, data.businessDate, 'accountId');
    const receiptIds = await attachableReceipts(tx, data.receiptIds ?? [], actor);
    const entry = await repo.insertEntry(tx, {
      kind: 'income',
      status: 'posted',
      amount: BigInt(data.amount),
      businessDate: toDbDate(data.businessDate),
      accountId: data.accountId,
      paymentMethod: data.paymentMethod,
      customerId,
      orderId: data.orderId ?? null,
      description: data.description?.trim() || null,
      idempotencyKey: data.idempotencyKey,
      createdBy: actor.id,
    });
    await repo.attachReceipts(tx, entry.id, receiptIds, actor.id);
    return (await repo.findEntry(entry.id, tx))!;
  });
}

// ── Expenses (§1.4) ─────────────────────────────────────

export async function createExpense(
  data: {
    amount: number;
    businessDate: string;
    accountId: string;
    categoryId: string;
    subcategoryId: string;
    supplierId?: string;
    paidBy: string;
    description?: string;
    receiptIds?: string[];
    idempotencyKey: string;
  },
  actor: Actor
): Promise<Created<EntryResponse>> {
  return idempotentEntry(data.idempotencyKey, actor, async (tx) => {
    await usableAccount(tx, data.accountId, data.businessDate, 'accountId');
    await expenseClassification(tx, data.subcategoryId, data.categoryId, data.description);
    if (data.supplierId) {
      const supplier = await repo.findSupplier(tx, data.supplierId);
      if (!supplier || !supplier.active) throw new ValidationError('Supplier not found.', { supplierId: 'Unknown supplier' });
    }
    const receiptIds = await attachableReceipts(tx, data.receiptIds ?? [], actor);

    // Staff submissions wait for approval and don't affect balances until then (§1.1, §1.4)
    const status = actor.role === 'staff' ? 'pending' : 'posted';
    const entry = await repo.insertEntry(tx, {
      kind: 'expense',
      status,
      amount: BigInt(data.amount),
      businessDate: toDbDate(data.businessDate),
      accountId: data.accountId,
      categoryId: data.categoryId,
      subcategoryId: data.subcategoryId,
      supplierId: data.supplierId ?? null,
      paidBy: data.paidBy.trim(),
      description: data.description?.trim() || null,
      idempotencyKey: data.idempotencyKey,
      createdBy: actor.id,
    });
    await repo.attachReceipts(tx, entry.id, receiptIds, actor.id);
    return (await repo.findEntry(entry.id, tx))!;
  });
}

// ── Approval (§1.1: finance never decides their own entry) ─

async function decide(id: string, actor: Actor, decision: (tx: TxClient, entry: NonNullable<Awaited<ReturnType<typeof repo.lockEntry>>>) => Promise<EntryResponse>) {
  return prisma.$transaction(async (tx) => {
    const entry = await repo.lockEntry(tx, id);
    if (!entry) throw new NotFoundError('Entry', id);
    if (entry.status !== 'pending') throw new ConflictError(`This entry was already ${entry.status}.`);
    if (actor.role !== 'owner' && entry.createdBy === actor.id) {
      throw new ForbiddenError('You cannot approve or reject your own entry.');
    }
    return decision(tx, entry);
  });
}

export async function approveEntry(id: string, actor: Actor): Promise<EntryResponse> {
  return decide(id, actor, async (tx, entry) => {
    const account = await repo.findAccountRaw(entry.accountId, tx);
    if (!account?.active) throw new ValidationError('The paying account has been deactivated; reject this entry instead.');
    return repo.decideEntry(tx, id, { status: 'posted', approvedBy: actor.id, approvedAt: new Date() });
  });
}

export async function rejectEntry(id: string, reason: string, actor: Actor): Promise<EntryResponse> {
  return decide(id, actor, (tx) =>
    repo.decideEntry(tx, id, { status: 'rejected', rejectedBy: actor.id, rejectedAt: new Date(), rejectionReason: reason.trim() })
  );
}

// ── Receipts ────────────────────────────────────────────

export const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;

/** Identify the file by its bytes, not its name or the browser's claimed type. */
export function sniffReceiptType(buf: Buffer): string | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.length >= 5 && buf.toString('latin1', 0, 5) === '%PDF-') return 'application/pdf';
  return null;
}

export async function uploadReceipt(file: Buffer, actor: Actor) {
  if (file.length === 0) throw new ValidationError('The file is empty.');
  if (file.length > MAX_RECEIPT_BYTES) throw new ValidationError('Receipts can be at most 5 MB.');
  const contentType = sniffReceiptType(file);
  if (!contentType) throw new ValidationError('Receipts must be a JPEG, PNG or WebP photo, or a PDF.');
  return repo.createReceipt({
    contentType,
    sizeBytes: file.length,
    sha256: createHash('sha256').update(file).digest('hex'),
    data: file,
    uploadedBy: actor.id,
  });
}

/** The file, if this person may see it: finance viewers, the uploader, or the entry's author. */
export async function getReceiptFile(id: string, actor: Actor) {
  const receipt = await repo.findReceipt(id);
  const allowed =
    receipt &&
    (can(actor.role, 'viewFinance') || receipt.uploadedBy === actor.id || receipt.attachment?.entry.createdBy === actor.id);
  if (!allowed) throw new NotFoundError('Receipt', id);
  return { contentType: receipt.contentType, data: Buffer.from(receipt.data) };
}

/** Attach receipts later (e.g. to an approved expense that had none). Never edits the entry. */
export async function attachReceiptsToEntry(entryId: string, receiptIds: string[], actor: Actor): Promise<EntryResponse> {
  return prisma.$transaction(async (tx) => {
    const entry = await repo.findEntryRaw(entryId, tx);
    if (!entry || (!can(actor.role, 'viewFinance') && entry.createdBy !== actor.id)) throw new NotFoundError('Entry', entryId);
    if (entry.status === 'rejected') throw new ValidationError('Receipts cannot be added to a rejected entry.');
    const existing = await tx.entryReceipt.count({ where: { entryId } });
    if (existing + receiptIds.length > MAX_RECEIPTS_PER_ENTRY) throw new ValidationError(`An entry can have at most ${MAX_RECEIPTS_PER_ENTRY} receipts.`);
    await repo.attachReceipts(tx, entryId, await attachableReceipts(tx, receiptIds, actor), actor.id);
    return (await repo.findEntry(entryId, tx))!;
  });
}

// ── Lookups ─────────────────────────────────────────────

export async function listCategories(includeInactive: boolean) {
  const cats = await repo.findCategories(includeInactive);
  return cats.map((c) => ({
    id: c.id,
    name: c.name,
    requiresDescription: c.requiresDescription,
    active: c.active,
    subcategories: c.subcategories.map((s) => ({ id: s.id, name: s.name, active: s.active })),
  }));
}
