import prisma, { Prisma } from '../../lib/prisma.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { can, type Role } from '../../lib/permissions.js';
import { toDbDate } from '../../lib/money.js';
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
