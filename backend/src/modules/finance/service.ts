import prisma, { Prisma } from '../../lib/prisma.js';
import { AppError, ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { can, type Role } from '../../lib/permissions.js';
import { fromDb, fromDbDate, toDbDate } from '../../lib/money.js';
import { addDays, businessDay, monthStart, nextMonthStart, weekStart, withDay } from '../../lib/dates.js';
import { vatOf } from '../../lib/pricing.js';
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
): Promise<{ items: Array<EntryResponse & { budgetImpact?: BudgetImpact }>; total: number }> {
  const result = await repo.findEntries({
    ...params,
    from: params.from ? toDbDate(params.from) : undefined,
    to: params.to ? toDbDate(params.to) : undefined,
    // Staff see only their own submissions (§1.1)
    createdBy: can(actor.role, 'viewFinance') ? undefined : actor.id,
  });
  if (!can(actor.role, 'approveFinance')) return result;
  // Approvers see what approving each pending expense would do to its budget
  const items = await Promise.all(
    result.items.map(async (e) =>
      e.status === 'pending' && e.kind === 'expense' && e.categoryId
        ? { ...e, budgetImpact: await budgetImpact(prisma, e.categoryId, toDbDate(e.businessDate), e.amount) }
        : e
    )
  );
  return { ...result, items };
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
      paymentPurpose: original.paymentPurpose,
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
    paymentPurpose?: 'deposit' | 'balance' | 'other';
    description?: string;
    receiptIds?: string[];
    idempotencyKey: string;
  },
  actor: Actor
): Promise<Created<EntryResponse>> {
  // Customer and order belong to the Orders module: validate through its interface
  let customerId = data.customerId ?? null;
  let paymentPurpose = data.paymentPurpose ?? null;
  if (data.orderId) {
    const order = await orders.getOrder(data.orderId).catch(() => null);
    if (!order) throw new ValidationError('Order not found.', { orderId: 'Unknown order' });
    if (customerId && customerId !== order.customerId) {
      throw new ValidationError('That order belongs to a different customer.', { orderId: 'Different customer' });
    }
    customerId = order.customerId;
    // Descriptive label only (balances never depend on it): a deposit until the
    // required deposit is covered, the balance after that
    if (!paymentPurpose) {
      const required = order.pricing.depositRequired ?? 0;
      paymentPurpose = required > 0 && (await repo.orderPaidTotal(order.id)) < required ? 'deposit' : 'balance';
    }
  } else if (paymentPurpose) {
    throw new ValidationError('Only a payment against an order can be a deposit or balance.', { paymentPurpose: 'Choose an order' });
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
      paymentPurpose,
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
    accountId?: string; // required unless reimburse
    reimburse?: boolean; // paid from someone's own pocket: no account until paid back
    categoryId: string;
    subcategoryId: string;
    supplierId?: string;
    paidBy: string;
    description?: string;
    receiptIds?: string[];
    overBudgetReason?: string;
    idempotencyKey: string;
  },
  actor: Actor
): Promise<Created<EntryResponse>> {
  const reimburse = data.reimburse ?? false;
  if (reimburse && data.accountId) {
    throw new ValidationError("A claim to be paid back has no paying account yet; it's chosen when it's paid.", { accountId: 'Leave empty for a claim' });
  }
  if (!reimburse && !data.accountId) throw new ValidationError('Choose the account the money came from.', { accountId: 'Required' });
  return idempotentEntry(data.idempotencyKey, actor, async (tx) => {
    if (data.accountId) await usableAccount(tx, data.accountId, data.businessDate, 'accountId');
    await expenseClassification(tx, data.subcategoryId, data.categoryId, data.description);
    if (data.supplierId) {
      const supplier = await repo.findSupplier(tx, data.supplierId);
      if (!supplier || !supplier.active) throw new ValidationError('Supplier not found.', { supplierId: 'Unknown supplier' });
    }
    const receiptIds = await attachableReceipts(tx, data.receiptIds ?? [], actor);

    // Staff submissions wait for approval and don't affect balances until then (§1.1, §1.4).
    // A claim recorded by owner/finance is approved at once but affects nothing until paid.
    const accepted = reimburse ? 'approved' : 'posted';
    let status: 'pending' | 'approved' | 'posted' = actor.role === 'staff' ? 'pending' : accepted;
    const reason = data.overBudgetReason?.trim() || null;
    if (status !== 'pending') {
      // Over-budget spending needs the owner and a written reason (§1.4a)
      const businessDay = toDbDate(data.businessDate);
      await repo.lockCategoryMonth(tx, data.categoryId, repo.monthRange(businessDay).start);
      const impact = await budgetImpact(tx, data.categoryId, businessDay, data.amount);
      if (impact.exceeds) {
        if (actor.role !== 'owner') status = 'pending'; // finance: goes to the owner
        else if (!reason) throw overBudgetError(impact);
      }
    }
    const entry = await repo.insertEntry(tx, {
      kind: 'expense',
      status,
      amount: BigInt(data.amount),
      businessDate: toDbDate(data.businessDate),
      accountId: data.accountId ?? null,
      reimburse,
      spentOn: reimburse ? toDbDate(data.businessDate) : null,
      ...(status === 'approved' && { approvedBy: actor.id, approvedAt: new Date() }),
      categoryId: data.categoryId,
      subcategoryId: data.subcategoryId,
      supplierId: data.supplierId ?? null,
      paidBy: data.paidBy.trim(),
      description: data.description?.trim() || null,
      overBudgetReason: reason,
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

export async function approveEntry(id: string, actor: Actor, overBudgetReason?: string): Promise<EntryResponse> {
  return decide(id, actor, async (tx, entry) => {
    if (entry.accountId) {
      const account = await repo.findAccountRaw(entry.accountId, tx);
      if (!account?.active) throw new ValidationError('The paying account has been deactivated; reject this entry instead.');
    }
    let reason = entry.overBudgetReason;
    if (entry.kind === 'expense' && entry.categoryId) {
      await repo.lockCategoryMonth(tx, entry.categoryId, repo.monthRange(entry.businessDate).start);
      const impact = await budgetImpact(tx, entry.categoryId, entry.businessDate, Number(entry.amount));
      if (impact.exceeds) {
        if (actor.role !== 'owner') throw new ForbiddenError('This expense is over budget: only the owner can approve it.');
        reason = overBudgetReason?.trim() || reason;
        if (!reason) throw overBudgetError(impact);
      }
    }
    // A claim is approved now and posted when it's paid back
    const status = entry.reimburse ? 'approved' : 'posted';
    return repo.decideEntry(tx, id, { status, approvedBy: actor.id, approvedAt: new Date(), overBudgetReason: reason });
  });
}

export async function rejectEntry(id: string, reason: string, actor: Actor): Promise<EntryResponse> {
  return decide(id, actor, (tx) =>
    repo.decideEntry(tx, id, { status: 'rejected', rejectedBy: actor.id, rejectedAt: new Date(), rejectionReason: reason.trim() })
  );
}

// ── Approval queue (record → approve → pay) ─────────────

const QUEUE_CAP = 500; // a small business's queue; the response says if it was cut

const daysWaiting = (createdAt: string) => Math.max(0, Math.floor((Date.now() - Date.parse(createdAt)) / 86_400_000));

/**
 * The approvals screen in one call: what's waiting for a decision (oldest first, with
 * budget impact), approved claims to pay back grouped by person, or recent rejections.
 */
export async function approvalQueue(params: { tab: 'pending' | 'to-pay' | 'rejected'; submittedBy?: string; categoryId?: string; overBudget?: boolean }) {
  const status = params.tab === 'pending' ? 'pending' : params.tab === 'to-pay' ? 'approved' : 'rejected';
  const rows = await repo.approvalStage(status, { createdBy: params.submittedBy, categoryId: params.categoryId }, params.tab === 'rejected' ? 100 : QUEUE_CAP + 1);
  const truncated = rows.length > QUEUE_CAP;
  let items: Array<EntryResponse & { budgetImpact?: BudgetImpact; daysWaiting: number }> = rows.slice(0, QUEUE_CAP).map((e) => ({ ...e, daysWaiting: daysWaiting(e.createdAt) }));
  if (params.tab === 'pending') {
    items = await Promise.all(items.map(async (e) => ({ ...e, budgetImpact: await budgetImpact(prisma, e.categoryId!, toDbDate(e.businessDate), e.amount) })));
    if (params.overBudget) items = items.filter((e) => e.budgetImpact?.exceeds);
  }
  const totalAmount = items.reduce((sum, e) => sum + e.amount, 0);

  // To pay back: one group per person who spent their own money
  const byPerson = new Map<string, typeof items>();
  for (const e of items) byPerson.set(e.paidBy ?? '', [...(byPerson.get(e.paidBy ?? '') ?? []), e]);
  const groups =
    params.tab === 'to-pay'
      ? [...byPerson.entries()]
          .map(([paidBy, claims]) => ({ paidBy, count: claims.length, total: claims.reduce((s, c) => s + c.amount, 0), oldestSpentOn: claims.map((c) => c.spentOn!).sort()[0], claims }))
          .sort((a, b) => a.oldestSpentOn.localeCompare(b.oldestSpentOn))
      : undefined;

  // Filter choices come from the unfiltered stage, so picking one doesn't hide the others
  const all = params.submittedBy || params.categoryId ? await repo.approvalStage(status, {}, QUEUE_CAP) : rows;
  const people = [...new Map(all.map((e) => [e.createdBy, e.createdByName])).entries()].map(([id, name]) => ({ id, name }));
  const categories = [...new Map(all.filter((e) => e.categoryId).map((e) => [e.categoryId!, e.categoryName ?? ''])).entries()].map(([id, name]) => ({ id, name }));

  return { tab: params.tab, items, count: items.length, totalAmount, truncated, groups, filters: { people, categories } };
}

/** Approved claims not yet paid back, for the weekly report. */
export async function claimsToPay() {
  const items = await repo.approvalStage('approved', {}, QUEUE_CAP);
  return { items, total: items.reduce((sum, e) => sum + e.amount, 0) };
}

// ── Paying claims back (record → approve → pay) ─────────

/**
 * Pay back one or more approved claims from one account, in one transaction. Each is
 * posted on the payment date (cash basis). Finance can't pay back their own claim.
 * Repeating the same request returns the already-paid claims instead of failing.
 */
export async function payClaims(
  data: { entryIds: string[]; accountId: string; paidOn: string; paymentMethod?: EntryResponse['paymentMethod'] & string },
  actor: Actor
): Promise<{ paid: EntryResponse[]; replayed: boolean }> {
  if (data.paidOn > businessDay()) throw new ValidationError("A payment can't be dated in the future.", { paidOn: 'In the future' });
  const ids = [...new Set(data.entryIds)].sort(); // fixed lock order: no deadlocks between batches
  return prisma.$transaction(async (tx) => {
    await usableAccount(tx, data.accountId, data.paidOn, 'accountId');
    const paidOn = toDbDate(data.paidOn);
    const paid: EntryResponse[] = [];
    let replays = 0;
    for (const id of ids) {
      const entry = await repo.lockEntry(tx, id);
      if (!entry || entry.kind !== 'expense' || !entry.reimburse) throw new NotFoundError('Claim', id);
      const sameRequest =
        entry.status === 'posted' && entry.reimbursedBy === actor.id && entry.accountId === data.accountId && entry.businessDate.getTime() === paidOn.getTime();
      if (sameRequest) {
        replays++;
        paid.push((await repo.findEntry(id, tx))!);
        continue;
      }
      if (entry.status === 'pending') throw new ConflictError('A claim must be approved before it is paid.');
      if (entry.status !== 'approved') throw new ConflictError(`This claim was already ${entry.status === 'posted' ? 'paid' : entry.status}.`);
      if (actor.role !== 'owner' && entry.createdBy === actor.id) throw new ForbiddenError('You cannot pay back your own claim; ask the owner or another finance user.');
      if (paidOn < entry.spentOn!) {
        throw new ValidationError(`The money was spent on ${fromDbDate(entry.spentOn!)}; it can't be paid back before that.`, { paidOn: 'Before the spend date' });
      }
      paid.push(await repo.payClaim(tx, id, { accountId: data.accountId, paidOn, paymentMethod: data.paymentMethod ?? null, reimbursedBy: actor.id }));
    }
    return { paid, replayed: replays === ids.length };
  });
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

// ── Budgets and the over-budget rule (§1.4a) ────────────

export const BUDGET_WARNING_RATIO = 0.8;

export interface BudgetImpact {
  budget: number | null; // null: no budget set, so no limit
  spent: number;
  committed: number;
  amount: number;
  projected: number; // spent + committed + amount
  exceeds: boolean;
}

/** What posting `amount` would do to the category's budget for the business date's month. */
export async function budgetImpact(client: TxClient | typeof prisma, categoryId: string, businessDate: Date, amount: number): Promise<BudgetImpact> {
  const { start, next } = repo.monthRange(businessDate);
  const [budgets, spending] = await Promise.all([repo.findBudgets(client, start, categoryId), repo.spendingForMonth(client, start, next, categoryId)]);
  const budget = budgets[0] ? Number(budgets[0].amount) : null;
  const spent = spending.spent.get(categoryId) ?? 0;
  const committed = spending.committed.get(categoryId) ?? 0;
  const projected = spent + committed + amount;
  return { budget, spent, committed, amount, projected, exceeds: budget !== null && projected > budget };
}

function overBudgetError(impact: BudgetImpact): AppError {
  const fmt = (n: number) => (n / 100).toFixed(2);
  return new AppError(
    'OVER_BUDGET',
    `This takes the category over its monthly budget (ETB ${fmt(impact.projected)} of ETB ${fmt(impact.budget!)}). ` +
      'The owner must approve it with a written reason.',
    400,
    { overBudgetReason: 'A written reason is required for over-budget spending' }
  );
}

export async function listBudgets(month: string) {
  const start = toDbDate(`${month}-01`);
  const { next } = repo.monthRange(start);
  const [categories, budgets, spending] = await Promise.all([
    repo.findCategories(true),
    repo.findBudgets(prisma, start),
    repo.spendingForMonth(prisma, start, next),
  ]);
  return categories
    .map((c) => {
      const b = budgets.find((x) => x.categoryId === c.id);
      const budget = b ? Number(b.amount) : null;
      const spent = spending.spent.get(c.id) ?? 0;
      const committed = spending.committed.get(c.id) ?? 0;
      const used = spent + committed;
      return {
        categoryId: c.id,
        categoryName: c.name,
        active: c.active,
        month,
        budget,
        spent,
        committed,
        remaining: budget === null ? null : budget - used,
        usedRatio: budget ? used / budget : null,
        warning: budget !== null && budget > 0 && used >= BUDGET_WARNING_RATIO * budget && used <= budget,
        over: budget !== null && used > budget,
      };
    })
    // Show active categories, plus inactive ones that still have money or a budget this month
    .filter((r) => r.active || r.budget !== null || r.spent !== 0 || r.committed !== 0);
}

export async function setBudget(data: { categoryId: string; month: string; amount: number }, actor: Actor) {
  const category = await prisma.expenseCategory.findUnique({ where: { id: data.categoryId } });
  if (!category) throw new ValidationError('Category not found.', { categoryId: 'Unknown category' });
  await repo.upsertBudget({ categoryId: data.categoryId, month: toDbDate(`${data.month}-01`), amount: data.amount, setBy: actor.id });
  return (await listBudgets(data.month)).find((b) => b.categoryId === data.categoryId)!;
}

// ── Category management (owner; used categories are never deleted) ──

export async function createCategory(data: { name: string; requiresDescription: boolean; subcategories: string[] }) {
  if (data.subcategories.length === 0) throw new ValidationError('Add at least one subcategory.', { subcategories: 'Required' });
  try {
    await repo.createCategory({ ...data, name: data.name.trim(), subcategories: [...new Set(data.subcategories.map((s) => s.trim()))] });
  } catch (err) {
    if (isUniqueViolation(err, 'name')) throw new ValidationError('A category with that name already exists.', { name: 'Already used' });
    throw err;
  }
  return listCategories(true);
}

export async function addSubcategory(categoryId: string, name: string) {
  try {
    await repo.createSubcategory(categoryId, name.trim());
  } catch (err) {
    if (isUniqueViolation(err, 'name')) throw new ValidationError('That subcategory already exists.', { name: 'Already used' });
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') throw new NotFoundError('Category', categoryId);
    throw err;
  }
  return listCategories(true);
}

export async function setCategoryActive(id: string, active: boolean) {
  await repo.setCategoryActive(id, active).catch(() => {
    throw new NotFoundError('Category', id);
  });
  return listCategories(true);
}

export async function setSubcategoryActive(id: string, active: boolean) {
  await repo.setSubcategoryActive(id, active).catch(() => {
    throw new NotFoundError('Subcategory', id);
  });
  return listCategories(true);
}

// ── Suppliers ───────────────────────────────────────────

const toSupplier = (s: { id: string; name: string; contactInfo: string | null; active: boolean }) => ({
  id: s.id,
  name: s.name,
  contactInfo: s.contactInfo,
  active: s.active,
});

/** For other modules: has a bill already been submitted with this key? (a replay, not a new bill) */
export const billKeyUsed = async (idempotencyKey: string) => !!(await repo.findBillByKey(idempotencyKey));

/** For other modules (Purchasing): billed and paid per purchase order (voided bills excluded). */
export const billTotalsByPurchaseOrder = (orderIds: string[]) => repo.billTotalsByPurchaseOrder(orderIds);

/** For other modules (Purchasing): an active supplier, or a validation error. */
export async function activeSupplier(id: string) {
  const supplier = await repo.findSupplier(prisma, id);
  if (!supplier?.active) throw new ValidationError('Supplier not found.', { supplierId: 'Unknown or inactive supplier' });
  return toSupplier(supplier);
}

/** For other modules: the subcategory belongs to the category and both are in use. */
export async function checkExpenseClassification(categoryId: string, subcategoryId: string) {
  await expenseClassification(prisma, subcategoryId, categoryId, 'purchase order');
}

export const listSuppliers = async (includeInactive: boolean) => (await repo.findSuppliers(includeInactive)).map(toSupplier);

export async function createSupplier(data: { name: string; contactInfo?: string }) {
  try {
    return toSupplier(await repo.createSupplier({ name: data.name.trim(), contactInfo: data.contactInfo?.trim() || null }));
  } catch (err) {
    if (isUniqueViolation(err, 'name')) throw new ValidationError('A supplier with that name already exists.', { name: 'Already used' });
    throw err;
  }
}

export async function updateSupplier(id: string, data: { active?: boolean; contactInfo?: string }) {
  try {
    return toSupplier(await repo.updateSupplier(id, { active: data.active, contactInfo: data.contactInfo?.trim() }));
  } catch {
    throw new NotFoundError('Supplier', id);
  }
}

// ── Supplier bills (§1.5): what we owe, not a money record ─

export type BillResponse = ReturnType<typeof repo.toBillResponse>;

export async function listBills(params: { status?: 'open' | 'overdue' | 'paid' | 'voided' | 'unpaid'; supplierId?: string; purchaseOrderId?: string }) {
  const today = businessDay();
  const bills = await repo.findBills(
    { ...(params.supplierId && { supplierId: params.supplierId }), ...(params.purchaseOrderId && { purchaseOrderId: params.purchaseOrderId }) },
    today
  );
  if (!params.status) return bills;
  if (params.status === 'unpaid') return bills.filter((b) => b.status === 'open' || b.status === 'overdue');
  return bills.filter((b) => b.status === params.status);
}

export async function createBill(
  data: {
    supplierId: string;
    categoryId: string;
    subcategoryId: string;
    amount: number;
    billDate: string;
    dueDate: string;
    reference?: string;
    description?: string;
    recurringBillId?: string;
    periodMonth?: string; // YYYY-MM, for recurring bills
    purchaseOrderId?: string; // set by Purchasing, which checks the order and the amount
    idempotencyKey: string;
  },
  actor: Actor
): Promise<Created<BillResponse>> {
  const today = businessDay();
  const replayBill = async () => {
    const existing = await repo.findBillByKey(data.idempotencyKey);
    if (!existing) return null;
    if (existing.createdBy !== actor.id) throw new ConflictError('This submission key was already used by someone else.');
    return { record: (await repo.findBill(prisma, existing.id, today))!, replayed: true };
  };
  const replayed = await replayBill();
  if (replayed) return replayed;
  if (data.dueDate < data.billDate) throw new ValidationError('The due date is before the bill date.', { dueDate: 'Before the bill date' });
  if (!!data.recurringBillId !== !!data.periodMonth) {
    throw new ValidationError('A recurring bill needs both the schedule and the billing period.', { periodMonth: 'Required with a schedule' });
  }
  try {
    const record = await prisma.$transaction(async (tx) => {
      const supplier = await repo.findSupplier(tx, data.supplierId);
      if (!supplier?.active) throw new ValidationError('Supplier not found.', { supplierId: 'Unknown supplier' });
      await expenseClassification(tx, data.subcategoryId, data.categoryId, data.description);
      if (data.recurringBillId && !(await repo.findRecurringBill(tx, data.recurringBillId))) {
        throw new ValidationError('Recurring bill not found.', { recurringBillId: 'Unknown schedule' });
      }
      const bill = await repo.insertBill(tx, {
        supplierId: data.supplierId,
        categoryId: data.categoryId,
        subcategoryId: data.subcategoryId,
        amount: BigInt(data.amount),
        billDate: toDbDate(data.billDate),
        dueDate: toDbDate(data.dueDate),
        reference: data.reference?.trim() || null,
        description: data.description?.trim() || null,
        recurringBillId: data.recurringBillId ?? null,
        purchaseOrderId: data.purchaseOrderId ?? null,
        periodMonth: data.periodMonth ? toDbDate(`${data.periodMonth}-01`) : null,
        idempotencyKey: data.idempotencyKey,
        createdBy: actor.id,
      });
      return (await repo.findBill(tx, bill.id, today))!;
    });
    return { record, replayed: false };
  } catch (err) {
    if (isUniqueViolation(err, 'idempotency_key')) {
      const winner = await replayBill();
      if (winner) return winner;
    }
    if (isUniqueViolation(err, 'recurring_bill_id') || isUniqueViolation(err, 'period_month')) {
      throw new ConflictError('The bill for that period has already been entered.');
    }
    throw err;
  }
}

export async function voidBill(id: string, reason: string, actor: Actor): Promise<BillResponse> {
  const today = businessDay();
  return prisma.$transaction(async (tx) => {
    await repo.lockBill(tx, id);
    const bill = await repo.findBill(tx, id, today);
    if (!bill) throw new NotFoundError('Bill', id);
    if (bill.status === 'voided') throw new ConflictError('This bill is already void.');
    if (bill.paid !== 0) throw new ValidationError('A bill with payments cannot be voided; reverse the payments first.');
    await repo.voidBill(tx, id, { voidedBy: actor.id, voidReason: reason.trim() });
    return (await repo.findBill(tx, id, today))!;
  });
}

/**
 * Paying a bill creates exactly one expense entry linked to it (§1.5), so the
 * purchase is counted once. The bill row is locked so two payments can't overpay.
 * Exempt from the over-budget rule: the bill was already counted as committed.
 */
export async function payBill(
  billId: string,
  data: { amount: number; businessDate: string; accountId: string; paidBy: string; description?: string; receiptIds?: string[]; idempotencyKey: string },
  actor: Actor
): Promise<Created<EntryResponse>> {
  return idempotentEntry(data.idempotencyKey, actor, async (tx) => {
    await repo.lockBill(tx, billId);
    const bill = await repo.findBill(tx, billId, businessDay());
    if (!bill) throw new NotFoundError('Bill', billId);
    if (bill.status === 'voided') throw new ValidationError('This bill is void.');
    if (data.amount > bill.remaining) {
      throw new ValidationError(`Only ETB ${(bill.remaining / 100).toFixed(2)} is left to pay on this bill.`, { amount: 'More than the amount due' });
    }
    await usableAccount(tx, data.accountId, data.businessDate, 'accountId');
    const receiptIds = await attachableReceipts(tx, data.receiptIds ?? [], actor);
    const entry = await repo.insertEntry(tx, {
      kind: 'expense',
      status: 'posted',
      amount: BigInt(data.amount),
      businessDate: toDbDate(data.businessDate),
      accountId: data.accountId,
      categoryId: bill.categoryId,
      subcategoryId: bill.subcategoryId,
      supplierId: bill.supplierId,
      billId,
      paidBy: data.paidBy.trim(),
      description: data.description?.trim() || `Payment of bill${bill.reference ? ` ${bill.reference}` : ''}`,
      idempotencyKey: data.idempotencyKey,
      createdBy: actor.id,
    });
    await repo.attachReceipts(tx, entry.id, receiptIds, actor.id);
    return (await repo.findEntry(entry.id, tx))!;
  });
}

// ── Recurring bills: schedules, never auto-posted ───────

export async function listRecurringBills(includeInactive: boolean) {
  return (await repo.findRecurringBills(includeInactive)).map((r) => ({
    id: r.id,
    name: r.name,
    supplierId: r.supplierId,
    supplierName: r.supplier.name,
    categoryId: r.categoryId,
    categoryName: r.category.name,
    subcategoryId: r.subcategoryId,
    subcategoryName: r.subcategory.name,
    dueDay: r.dueDay,
    startMonth: r.startMonth.toISOString().slice(0, 7),
    active: r.active,
  }));
}

export async function createRecurringBill(
  data: { name: string; supplierId: string; categoryId: string; subcategoryId: string; dueDay: number; startMonth: string },
  actor: Actor
) {
  await prisma.$transaction(async (tx) => {
    const supplier = await repo.findSupplier(tx, data.supplierId);
    if (!supplier?.active) throw new ValidationError('Supplier not found.', { supplierId: 'Unknown supplier' });
    await expenseClassification(tx, data.subcategoryId, data.categoryId, 'recurring');
  });
  await repo.createRecurringBill({ ...data, name: data.name.trim(), startMonth: toDbDate(`${data.startMonth}-01`), createdBy: actor.id });
  return listRecurringBills(true);
}

export async function setRecurringActive(id: string, active: boolean) {
  await repo.setRecurringActive(id, active).catch(() => {
    throw new NotFoundError('Recurring bill', id);
  });
  return listRecurringBills(true);
}

/** The bill for period P is due on `dueDay` of the month after P (e.g. December's power, due 10 January). */
const occurrenceDueDate = (periodMonth: string, dueDay: number) => withDay(nextMonthStart(`${periodMonth}-01`), dueDay);

/**
 * Bills overdue and due in the next `days` days (§1.4a recurring, §1.7): entered bills
 * still unpaid, plus scheduled bills that haven't been entered yet ("expected").
 */
export async function dueBills(days = 7, asOf = businessDay()) {
  const today = asOf;
  const horizon = addDays(today, days);
  const [unpaid, schedules] = await Promise.all([listBills({ status: 'unpaid' }), repo.findRecurringBills(false)]);
  const entered = unpaid
    .filter((b) => b.dueDate <= horizon)
    .map((b) => ({ kind: 'bill' as const, overdue: b.dueDate < today, dueDate: b.dueDate, bill: b }));

  const expected = schedules.flatMap((s) => {
    const enteredPeriods = new Set(s.bills.map((b) => b.periodMonth?.toISOString().slice(0, 7)));
    const out = [];
    for (let period = s.startMonth.toISOString().slice(0, 7); ; period = nextMonthStart(`${period}-01`).slice(0, 7)) {
      const dueDate = occurrenceDueDate(period, s.dueDay);
      if (dueDate > horizon) break;
      if (!enteredPeriods.has(period)) {
        out.push({
          kind: 'expected' as const,
          overdue: dueDate < today,
          dueDate,
          recurring: { id: s.id, name: s.name, supplierId: s.supplierId, supplierName: s.supplier.name, categoryId: s.categoryId, subcategoryId: s.subcategoryId, periodMonth: period },
        });
      }
    }
    return out;
  });

  const all = [...entered, ...expected].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  return { today, overdue: all.filter((x) => x.overdue), dueSoon: all.filter((x) => !x.overdue) };
}

// ── What is owed (§1.5) ─────────────────────────────────

/** An order's VAT-inclusive total from its lines (or its Phase 1 single price), via lib/pricing. */
function orderTotal(r: { price: bigint | null; vat_rate_bp: number; deposit_percent: number; line_count: bigint; unpriced_lines: bigint; line_subtotal: bigint | null }): number | null {
  if (Number(r.line_count) > 0 && Number(r.unpriced_lines) === 0 && r.line_subtotal !== null) {
    const subtotal = Number(r.line_subtotal);
    return subtotal + vatOf(subtotal, r.vat_rate_bp);
  }
  return r.price === null ? null : Number(r.price);
}

/** Customers: order total (incl. VAT) minus payments received. Cancelled orders owe nothing (payments on them show as credit). */
export async function customerBalances() {
  const rows = await repo.customerBalances();
  const byCustomer = new Map<string, { customerId: string; customerName: string; outstanding: number; orders: any[] }>();
  for (const r of rows) {
    const total = orderTotal(r);
    const price = r.status === 'Cancelled' || total === null ? 0 : total;
    const paid = Number(r.paid);
    const outstanding = price - paid;
    if (total === null && paid === 0) continue; // nothing agreed, nothing paid
    if (outstanding === 0) continue;
    const c = byCustomer.get(r.customer_id) ?? { customerId: r.customer_id, customerName: r.customer_name, outstanding: 0, orders: [] };
    c.outstanding += outstanding;
    c.orders.push({
      orderId: r.order_id,
      status: r.status,
      requestedDeliveryDate: r.requested_delivery_date.toISOString().slice(0, 10),
      price: total,
      paid,
      outstanding,
    });
    byCustomer.set(r.customer_id, c);
  }
  const customers = [...byCustomer.values()].sort((a, b) => b.outstanding - a.outstanding);
  return { totalOutstanding: customers.reduce((s, c) => s + c.outstanding, 0), customers };
}

/** Suppliers: open bills minus payments. */
export async function supplierBalances() {
  const unpaid = await listBills({ status: 'unpaid' });
  const bySupplier = new Map<string, { supplierId: string; supplierName: string; outstanding: number; overdue: number; bills: number }>();
  for (const b of unpaid) {
    const s = bySupplier.get(b.supplierId) ?? { supplierId: b.supplierId, supplierName: b.supplierName, outstanding: 0, overdue: 0, bills: 0 };
    s.outstanding += b.remaining;
    if (b.status === 'overdue') s.overdue += b.remaining;
    s.bills += 1;
    bySupplier.set(b.supplierId, s);
  }
  const suppliers = [...bySupplier.values()].sort((a, b) => b.outstanding - a.outstanding);
  return { totalOutstanding: suppliers.reduce((s, x) => s + x.outstanding, 0), suppliers };
}

// ── Reports (§1.6 monthly cash basis, §1.7 weekly) ──────

/** Accounts with their flows in [from, to]; closing always equals opening + opened + in − out ± transfers. */
async function accountStatement(from: string, to: string) {
  const [accounts, opening, closing, flows] = await Promise.all([
    prisma.financeAccount.findMany({ orderBy: { name: 'asc' } }),
    repo.balancesAsOf(addDays(from, -1)),
    repo.balancesAsOf(to),
    repo.flowsBetween(from, to),
  ]);
  return accounts
    .map((a) => {
      const f = flows.get(a.id) ?? { moneyIn: 0, moneyOut: 0, transfersIn: 0, transfersOut: 0 };
      const openingDate = a.openingDate.toISOString().slice(0, 10);
      // An account opened during the period brings its opening balance in as its own line
      const openedInPeriod = openingDate >= from && openingDate <= to ? Number(a.openingBalance) : 0;
      const open = opening.get(a.id) ?? 0;
      const close = closing.get(a.id) ?? 0;
      return {
        accountId: a.id,
        name: a.name,
        type: a.type,
        active: a.active,
        opening: open,
        openedInPeriod,
        ...f,
        closing: close,
        balanced: open + openedInPeriod + f.moneyIn - f.moneyOut + f.transfersIn - f.transfersOut === close,
      };
    })
    .filter((r) => r.active || r.opening !== 0 || r.closing !== 0 || r.moneyIn || r.moneyOut || r.transfersIn || r.transfersOut);
}

export async function weeklyReport(anyDay?: string) {
  const today = businessDay();
  const from = weekStart(anyDay ?? today);
  const to = addDays(from, 6);
  const nextDay = addDays(from, 7);
  const prevFrom = addDays(from, -7);
  const asOf = to < today ? to : today; // bills and balances "as of" for past weeks
  // Month to date as of that day (a week spanning two months uses the month it is "as of")
  const month = monthStart(asOf);
  const monthEnd = addDays(nextMonthStart(asOf), -1);

  const [accounts, transfers, spendingNow, spendingPrev, budgets, overBudget, due, owed, pending, missingReceipts, lateEntries, changedEarlier, toPay] =
    await Promise.all([
      accountStatement(from, to),
      repo.transfersBetween(from, to),
      repo.spendingBySubcategory(from, to),
      repo.spendingBySubcategory(prevFrom, addDays(from, -1)),
      listBudgets(month.slice(0, 7)),
      repo.overBudgetExpenses(month, monthEnd),
      dueBills(7, asOf),
      customerBalances(),
      repo.findEntries({ status: 'pending', limit: 200, offset: 0 }),
      repo.expensesWithoutReceipt(from, to),
      repo.lateEntries(from, to, nextDay),
      repo.entriesChangingEarlierPeriods(from, nextDay),
      claimsToPay(),
    ]);

  // Spending by subcategory, this week against last week
  const keys = new Map<string, { category: string; subcategory: string; thisWeek: number; previousWeek: number }>();
  for (const r of spendingNow) keys.set(r.subcategoryId, { category: r.category, subcategory: r.subcategory, thisWeek: r.total, previousWeek: 0 });
  for (const r of spendingPrev) {
    const k = keys.get(r.subcategoryId) ?? { category: r.category, subcategory: r.subcategory, thisWeek: 0, previousWeek: 0 };
    k.previousWeek = r.total;
    keys.set(r.subcategoryId, k);
  }
  const spending = [...keys.values()]
    .map((k) => ({ ...k, change: k.thisWeek - k.previousWeek }))
    .sort((a, b) => a.category.localeCompare(b.category) || a.subcategory.localeCompare(b.subcategory));

  return {
    weekStart: from,
    weekEnd: to,
    asOf,
    timezone: 'Africa/Addis_Ababa',
    revised: lateEntries.length > 0, // something dated this week was entered after it ended
    accounts,
    transfers,
    spending,
    spendingTotals: { thisWeek: spending.reduce((s, r) => s + r.thisWeek, 0), previousWeek: spending.reduce((s, r) => s + r.previousWeek, 0) },
    budgets: { month: month.slice(0, 7), rows: budgets, overBudgetItems: overBudget },
    bills: due,
    customerBalances: owed,
    pendingApprovals: pending.items,
    claimsToPay: toPay,
    missingReceipts,
    revisions: { lateEntries, changedEarlier },
  };
}

export async function monthlyReport(year: number, selectedMonth?: string) {
  const today = businessDay();
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const month = selectedMonth ?? (today.startsWith(String(year)) ? today.slice(0, 7) : `${year}-12`);
  const mFrom = `${month}-01`;
  const mTo = addDays(nextMonthStart(mFrom), -1);
  const [totals, revised, spending, accounts] = await Promise.all([
    repo.monthlyTotals(from, to),
    repo.revisedMonths(from, to),
    repo.spendingBySubcategory(mFrom, mTo),
    accountStatement(mFrom, mTo < today ? mTo : today),
  ]);
  const months = Array.from({ length: 12 }, (_, i) => {
    const m = `${year}-${String(i + 1).padStart(2, '0')}`;
    const t = totals.find((x) => x.month === m) ?? { moneyIn: 0, moneyOut: 0 };
    return { month: m, moneyIn: t.moneyIn, moneyOut: t.moneyOut, profit: t.moneyIn - t.moneyOut, revised: revised.has(m) };
  });
  const byCategory = new Map<string, { category: string; total: number; subcategories: Array<{ subcategory: string; total: number }> }>();
  for (const r of spending) {
    const c = byCategory.get(r.categoryId) ?? { category: r.category, total: 0, subcategories: [] };
    c.total += r.total;
    c.subcategories.push({ subcategory: r.subcategory, total: r.total });
    byCategory.set(r.categoryId, c);
  }
  return {
    basis: 'cash' as const, // money received minus money paid; transfers excluded
    year,
    months,
    yearTotals: months.reduce((t, m) => ({ moneyIn: t.moneyIn + m.moneyIn, moneyOut: t.moneyOut + m.moneyOut, profit: t.profit + m.profit }), { moneyIn: 0, moneyOut: 0, profit: 0 }),
    selectedMonth: month,
    spendingByCategory: [...byCategory.values()],
    accounts,
  };
}

// ── Account statement ───────────────────────────────────

const MAX_STATEMENT_DAYS = 400;

/** What a statement line says, in words, from this account's point of view. */
function statementText(e: EntryResponse, accountId: string): { type: string; detail: string } {
  const prefix = e.reversalOfId ? 'Reversal: ' : '';
  if (e.kind === 'transfer') {
    return e.accountId === accountId
      ? { type: `${prefix}Transfer out`, detail: `to ${e.toAccountName}` }
      : { type: `${prefix}Transfer in`, detail: `from ${e.accountName}` };
  }
  if (e.kind === 'income') {
    const purpose = e.paymentPurpose ? ` (${e.paymentPurpose})` : '';
    return { type: `${prefix}Money in`, detail: `${e.customerName ?? 'No customer'}${e.orderId ? ` · order${purpose}` : ''}` };
  }
  const parts = [`${e.categoryName} / ${e.subcategoryName}`, e.supplierName, e.paidBy && (e.reimburse ? `paid back to ${e.paidBy}` : `paid by ${e.paidBy}`)];
  return { type: `${prefix}Money out`, detail: parts.filter(Boolean).join(' · ') };
}

/**
 * Opening balance, every posted movement with a running balance, closing balance.
 * The closing balance is checked against the balance computed independently, so a
 * statement that doesn't add up says so instead of looking right.
 */
export async function accountStatementFor(accountId: string, range: { from?: string; to?: string }) {
  const account = await repo.findAccountRaw(accountId);
  if (!account) throw new NotFoundError('Account', accountId);
  const today = businessDay();
  const from = range.from ?? monthStart(today);
  const to = range.to ?? today;
  if (to < from) throw new ValidationError('The end date is before the start date.', { to: 'Before start' });
  if (Date.parse(to) - Date.parse(from) > MAX_STATEMENT_DAYS * 86_400_000) {
    throw new ValidationError(`A statement can cover at most ${MAX_STATEMENT_DAYS} days.`, { from: 'Range too long' });
  }

  const [openingAll, closingAll, entries, live] = await Promise.all([
    repo.balancesAsOf(addDays(from, -1)),
    repo.balancesAsOf(to),
    repo.accountLines(accountId, from, to),
    repo.findAccounts(),
  ]);
  const opening = openingAll.get(accountId) ?? 0;
  const openingDate = fromDbDate(account.openingDate);
  // An account opened inside the range brings its opening balance in as a line of its own
  const openedInPeriod = openingDate >= from && openingDate <= to ? fromDb(account.openingBalance) : 0;

  let running = opening;
  const lines: Array<{ date: string; type: string; detail: string; note: string | null; moneyIn: number; moneyOut: number; balance: number; entryId: string | null; recordedBy: string | null }> = [];
  const pushOpening = () => {
    running += openedInPeriod;
    lines.push({ date: openingDate, type: 'Opening balance', detail: 'Account opened', note: null, moneyIn: Math.max(openedInPeriod, 0), moneyOut: Math.max(-openedInPeriod, 0), balance: running, entryId: null, recordedBy: null });
  };
  let openingShown = !openedInPeriod;
  for (const e of entries) {
    if (!openingShown && e.businessDate >= openingDate) {
      pushOpening();
      openingShown = true;
    }
    const incoming = e.kind === 'income' || (e.kind === 'transfer' && e.toAccountId === accountId);
    const signed = incoming ? e.amount : -e.amount; // reversals carry negative amounts
    running += signed;
    lines.push({
      date: e.businessDate,
      ...statementText(e, accountId),
      note: e.description,
      moneyIn: Math.max(signed, 0),
      moneyOut: Math.max(-signed, 0),
      balance: running,
      entryId: e.id,
      recordedBy: e.createdByName,
    });
  }
  if (!openingShown) pushOpening();

  const moneyIn = lines.reduce((s, l) => s + l.moneyIn, 0);
  const moneyOut = lines.reduce((s, l) => s + l.moneyOut, 0);
  const closing = closingAll.get(accountId) ?? 0;
  return {
    account: { id: account.id, name: account.name, type: account.type, openingDate, active: account.active },
    from,
    to,
    opening,
    moneyIn,
    moneyOut,
    closing,
    balanced: running === closing,
    currentBalance: live.find((a) => a.id === accountId)?.balance ?? null,
    lines,
  };
}

export function accountStatementCsv(s: Awaited<ReturnType<typeof accountStatementFor>>): string {
  return toCsv([
    [`Account statement: ${s.account.name}`],
    ['Period', s.from, s.to],
    ['Opening balance', etb(s.opening)],
    [],
    ['Date', 'Type', 'Details', 'Note', 'Money in', 'Money out', 'Balance', 'Recorded by'],
    ...s.lines.map((l) => [l.date, l.type, l.detail, l.note, l.moneyIn ? etb(l.moneyIn) : '', l.moneyOut ? etb(l.moneyOut) : '', etb(l.balance), l.recordedBy]),
    [],
    ['Total money in', etb(s.moneyIn)],
    ['Total money out', etb(s.moneyOut)],
    ['Closing balance', etb(s.closing)],
    ...(s.balanced ? [] : [['WARNING: the lines do not add up to the closing balance']]),
  ]);
}

// ── CSV export ──────────────────────────────────────────

/** santim → "1234.56" (plain decimal, no grouping), by integer arithmetic. */
const etb = (santim: number) => `${santim < 0 ? '-' : ''}${Math.floor(Math.abs(santim) / 100)}.${String(Math.abs(santim) % 100).padStart(2, '0')}`;

function toCsv(rows: Array<Array<string | number | null | undefined>>): string {
  const cell = (v: string | number | null | undefined) => {
    const text = v === null || v === undefined ? '' : String(v);
    // Quote when needed; prefix formula-looking text so spreadsheets don't execute it
    const safe = /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text) ? `'${text}` : text;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

export function weeklyReportCsv(r: Awaited<ReturnType<typeof weeklyReport>>): string {
  const rows: Array<Array<string | number | null>> = [
    [`Weekly finance report ${r.weekStart} to ${r.weekEnd} (Monday-Sunday, ${r.timezone})${r.revised ? ' - REVISED' : ''}`],
    ['Amounts in ETB'],
    [],
    ['Accounts'],
    ['Account', 'Opening', 'Opened this week', 'Money in', 'Money out', 'Transfers in', 'Transfers out', 'Closing'],
    ...r.accounts.map((a) => [a.name, etb(a.opening), etb(a.openedInPeriod), etb(a.moneyIn), etb(a.moneyOut), etb(a.transfersIn), etb(a.transfersOut), etb(a.closing)]),
    [],
    ['Transfers'],
    ['Date', 'From', 'To', 'Amount', 'Note'],
    ...r.transfers.map((t) => [t.businessDate, t.accountName, t.toAccountName, etb(t.amount), t.description]),
    [],
    ['Spending by category'],
    ['Category', 'Subcategory', 'This week', 'Previous week', 'Change'],
    ...r.spending.map((s) => [s.category, s.subcategory, etb(s.thisWeek), etb(s.previousWeek), etb(s.change)]),
    ['Total', '', etb(r.spendingTotals.thisWeek), etb(r.spendingTotals.previousWeek), etb(r.spendingTotals.thisWeek - r.spendingTotals.previousWeek)],
    [],
    [`Budgets, month to date (${r.budgets.month})`],
    ['Category', 'Budget', 'Spent', 'Committed', 'Remaining', 'Status'],
    ...r.budgets.rows.map((b) => [b.categoryName, b.budget === null ? '' : etb(b.budget), etb(b.spent), etb(b.committed), b.remaining === null ? '' : etb(b.remaining), b.over ? 'OVER' : b.warning ? '80%+' : '']),
    [],
    ['Over-budget expenses'],
    ['Date', 'Category', 'Amount', 'Reason'],
    ...r.budgets.overBudgetItems.map((e) => [e.businessDate, `${e.categoryName} / ${e.subcategoryName}`, etb(e.amount), e.overBudgetReason]),
    [],
    [`Bills overdue and due in the next 7 days (as of ${r.asOf})`],
    ['Due', 'Supplier', 'What', 'Amount left', 'Status'],
    ...[...r.bills.overdue, ...r.bills.dueSoon].map((d) =>
      d.kind === 'bill'
        ? [d.dueDate, d.bill.supplierName, `${d.bill.categoryName} / ${d.bill.subcategoryName}`, etb(d.bill.remaining), d.overdue ? 'OVERDUE' : 'due soon']
        : [d.dueDate, d.recurring.supplierName, `${d.recurring.name} (${d.recurring.periodMonth})`, '', d.overdue ? 'OVERDUE - not entered' : 'due soon - not entered']
    ),
    [],
    ['Customer balances outstanding'],
    ['Customer', 'Outstanding'],
    ...r.customerBalances.customers.map((c) => [c.customerName, etb(c.outstanding)]),
    ['Total', etb(r.customerBalances.totalOutstanding)],
    [],
    ['Expenses pending approval'],
    ['Date', 'Category', 'Amount', 'Submitted by'],
    ...r.pendingApprovals.map((e) => [e.businessDate, `${e.categoryName} / ${e.subcategoryName}`, etb(e.amount), e.createdByName]),
    [],
    ['Approved claims to pay back'],
    ['Spent', 'Category', 'Amount', 'Paid by (own money)'],
    ...r.claimsToPay.items.map((e) => [e.spentOn, `${e.categoryName} / ${e.subcategoryName}`, etb(e.amount), e.paidBy]),
    ['Total', '', etb(r.claimsToPay.total)],
    [],
    ['Approved expenses with no receipt'],
    ['Date', 'Category', 'Amount', 'Recorded by'],
    ...r.missingReceipts.map((e) => [e.businessDate, `${e.categoryName} / ${e.subcategoryName}`, etb(e.amount), e.createdByName]),
    [],
    ['Revisions: entered after this week ended (this week is revised)'],
    ['Dated', 'Entered', 'Kind', 'Amount', 'Note'],
    ...r.revisions.lateEntries.map((e) => [e.businessDate, e.createdAt, e.reversalOfId ? 'reversal' : `late ${e.kind}`, etb(e.amount), e.description]),
    [],
    ['Entered this week but dated in an earlier week (those weeks are revised)'],
    ['Dated', 'Entered', 'Kind', 'Amount', 'Note'],
    ...r.revisions.changedEarlier.map((e) => [e.businessDate, e.createdAt, e.reversalOfId ? 'reversal' : `late ${e.kind}`, etb(e.amount), e.description]),
  ];
  return toCsv(rows);
}

export function monthlyReportCsv(r: Awaited<ReturnType<typeof monthlyReport>>): string {
  return toCsv([
    [`Monthly profit ${r.year} - CASH BASIS (money received minus money paid; transfers excluded)`],
    ['Amounts in ETB'],
    [],
    ['Month', 'Money in', 'Money out', 'Profit (cash basis)', 'Revised'],
    ...r.months.map((m) => [m.month, etb(m.moneyIn), etb(m.moneyOut), etb(m.profit), m.revised ? 'yes' : '']),
    ['Year', etb(r.yearTotals.moneyIn), etb(r.yearTotals.moneyOut), etb(r.yearTotals.profit), ''],
    [],
    [`Spending by category, ${r.selectedMonth}`],
    ['Category', 'Subcategory', 'Spent'],
    ...r.spendingByCategory.flatMap((c) => [[c.category, '', etb(c.total)], ...c.subcategories.map((s) => ['', s.subcategory, etb(s.total)])]),
    [],
    [`Account balances, ${r.selectedMonth}`],
    ['Account', 'Opening', 'Money in', 'Money out', 'Transfers in', 'Transfers out', 'Closing'],
    ...r.accounts.map((a) => [a.name, etb(a.opening + a.openedInPeriod), etb(a.moneyIn), etb(a.moneyOut), etb(a.transfersIn), etb(a.transfersOut), etb(a.closing)]),
  ]);
}

// ── Order payments (Phase 2: deposit → balance) ─────────

/** Net money received against an order. Used by Orders for the deposit gate. */
export const orderPaidTotal = (orderId: string) => repo.orderPaidTotal(orderId);

/** What an order costs, what's been paid, and whether the deposit is covered. */
export async function orderPayments(orderId: string) {
  const order = await orders.getOrder(orderId);
  const [paid, payments] = await Promise.all([repo.orderPaidTotal(orderId), repo.orderPaymentEntries(orderId)]);
  const { total, depositRequired } = order.pricing;
  const owed = order.status === 'Cancelled' ? 0 : total;
  return {
    orderId,
    status: order.status,
    pricing: order.pricing,
    paid,
    outstanding: owed === null ? null : owed - paid, // negative = customer is in credit
    depositRequired,
    depositOutstanding: depositRequired === null ? null : Math.max(0, depositRequired - paid),
    depositCovered: depositRequired !== null && paid >= depositRequired,
    payments,
  };
}
