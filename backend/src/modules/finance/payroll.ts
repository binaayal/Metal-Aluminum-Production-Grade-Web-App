// Payroll and advances (S.3). Workers are paid a weekly or monthly rate. An advance is money
// given before pay day; the next pay deducts it. The money that leaves (an advance, or the net
// pay) is an ordinary expense under "Salaries and wages" from the account it was paid from, so
// it counts in balances, reports, budgets and the Saturday settlement, and a settled week locks
// it. A record whose expense is reversed or rejected no longer counts; a pay that moved no money
// (advances covered it all) is cancelled with a void record. Records are never edited.
import prisma, { Prisma } from '../../lib/prisma.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { businessDay } from '../../lib/dates.js';
import { formatETB, fromDb, fromDbDate, toDbDate } from '../../lib/money.js';
import { formatDate, t } from '../../i18n/index.js';
import { createExpense, type Actor } from './service.js';

type TxClient = Prisma.TransactionClient;
type Client = TxClient | typeof prisma;

export type PayPeriod = 'weekly' | 'monthly';

const isUniqueViolation = (err: unknown, field: string) =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002' && String(err.meta?.target ?? '').includes(field);

// A record stops counting when its expense was rejected or reversed, or it was voided.
// A pay covered by advances has no expense (e is NULL): COALESCE keeps it counting.
const VOID_SQL = Prisma.sql`(
  COALESCE(e.status = 'rejected', false)
  OR EXISTS (SELECT 1 FROM finance.entries x WHERE x.reversal_of_id = e.id)
  OR EXISTS (SELECT 1 FROM finance.payroll_records v WHERE v.voids_id = r.id)
)`;

/** Advances given and not yet deducted, per worker. */
async function outstandingByWorker(client: Client, workerIds?: string[]): Promise<Map<string, number>> {
  const rows = await client.$queryRaw<Array<{ worker_id: string; outstanding: bigint }>>`
    SELECT r.worker_id,
           COALESCE(SUM(CASE WHEN r.kind = 'advance' THEN r.amount WHEN r.kind = 'pay' THEN -r.deducted ELSE 0 END), 0) AS outstanding
    FROM finance.payroll_records r
    LEFT JOIN finance.entries e ON e.id = r.entry_id
    WHERE r.kind <> 'void' AND NOT ${VOID_SQL}
      ${workerIds ? Prisma.sql`AND r.worker_id = ANY(${workerIds}::uuid[])` : Prisma.empty}
    GROUP BY r.worker_id`;
  return new Map(rows.map((r) => [r.worker_id, fromDb(r.outstanding)]));
}

export async function listWorkers() {
  const [workers, outstanding, lastPays] = await Promise.all([
    prisma.worker.findMany({ orderBy: [{ active: 'desc' }, { name: 'asc' }] }),
    outstandingByWorker(prisma),
    prisma.$queryRaw<Array<{ worker_id: string; period_start: Date; period_end: Date; paid_on: Date }>>`
      SELECT DISTINCT ON (r.worker_id) r.worker_id, r.period_start, r.period_end, r.paid_on
      FROM finance.payroll_records r
      LEFT JOIN finance.entries e ON e.id = r.entry_id
      WHERE r.kind = 'pay' AND NOT ${VOID_SQL}
      ORDER BY r.worker_id, r.period_end DESC, r.created_at DESC`,
  ]);
  const last = new Map(lastPays.map((p) => [p.worker_id, { periodStart: fromDbDate(p.period_start), periodEnd: fromDbDate(p.period_end), paidOn: fromDbDate(p.paid_on) }]));
  return workers.map((w) => ({
    id: w.id,
    name: w.name,
    phone: w.phone,
    payPeriod: w.payPeriod as PayPeriod,
    rate: fromDb(w.rate),
    active: w.active,
    outstandingAdvances: outstanding.get(w.id) ?? 0,
    lastPay: last.get(w.id) ?? null,
  }));
}

export async function createWorker(data: { name: string; phone?: string | null; payPeriod: PayPeriod; rate: number }, actor: Actor) {
  try {
    const w = await prisma.worker.create({ data: { name: data.name.trim(), phone: data.phone?.trim() || null, payPeriod: data.payPeriod, rate: BigInt(data.rate), createdBy: actor.id } });
    return (await listWorkers()).find((x) => x.id === w.id)!;
  } catch (err) {
    if (isUniqueViolation(err, 'name')) throw new ValidationError(t('payroll.nameUsed'), { name: t('field.alreadyUsed') });
    throw err;
  }
}

export async function updateWorker(id: string, data: { name?: string; phone?: string | null; payPeriod?: PayPeriod; rate?: number; active?: boolean }) {
  if (!(await prisma.worker.findUnique({ where: { id } }))) throw new NotFoundError('Worker', id);
  try {
    await prisma.worker.update({
      where: { id },
      data: {
        name: data.name?.trim(),
        phone: data.phone === undefined ? undefined : data.phone?.trim() || null,
        payPeriod: data.payPeriod,
        rate: data.rate === undefined ? undefined : BigInt(data.rate),
        active: data.active,
      },
    });
  } catch (err) {
    if (isUniqueViolation(err, 'name')) throw new ValidationError(t('payroll.nameUsed'), { name: t('field.alreadyUsed') });
    throw err;
  }
  return (await listWorkers()).find((x) => x.id === id)!;
}

/** A worker's advances and pays, newest first, with whether each still counts. */
export async function workerRecords(workerId: string) {
  if (!(await prisma.worker.findUnique({ where: { id: workerId } }))) throw new NotFoundError('Worker', workerId);
  const rows = await prisma.payrollRecord.findMany({
    where: { workerId },
    include: {
      entry: { select: { status: true, reversedBy: { select: { id: true } }, account: { select: { name: true } } } },
      voidedBy: { select: { id: true, note: true } },
      creator: { select: { name: true } },
    },
    orderBy: [{ paidOn: 'desc' }, { createdAt: 'desc' }],
  });
  return rows.map((r) => {
    const voidReason = r.kind === 'void' ? null : r.voidedBy ? 'voided' : r.entry?.reversedBy ? 'reversed' : r.entry?.status === 'rejected' ? 'rejected' : null;
    return {
      id: r.id,
      kind: r.kind as 'advance' | 'pay' | 'void',
      amount: fromDb(r.amount),
      deducted: fromDb(r.deducted),
      net: fromDb(r.amount) - fromDb(r.deducted),
      periodStart: r.periodStart ? fromDbDate(r.periodStart) : null,
      periodEnd: r.periodEnd ? fromDbDate(r.periodEnd) : null,
      paidOn: fromDbDate(r.paidOn),
      note: r.note,
      entryId: r.entryId,
      entryStatus: r.entry?.status ?? null,
      accountName: r.entry?.account?.name ?? null,
      voidsId: r.voidsId,
      voided: voidReason !== null,
      voidReason: voidReason as 'voided' | 'reversed' | 'rejected' | null,
      createdByName: r.creator.name,
      createdAt: r.createdAt.toISOString(),
    };
  });
}

/** The expense category payroll posts to: "Salaries and wages", its "salaries" subcategory. */
async function payrollCategory(client: Client) {
  const category = await client.expenseCategory.findFirst({
    where: { name: { equals: 'Salaries and wages', mode: 'insensitive' }, active: true },
    include: { subcategories: { where: { active: true }, orderBy: { name: 'asc' } } },
  });
  const sub = category?.subcategories.find((s) => s.name.toLowerCase() === 'salaries') ?? category?.subcategories[0];
  if (!category || !sub) throw new ValidationError(t('payroll.noCategory'));
  return { categoryId: category.id, subcategoryId: sub.id };
}

async function replayed(idempotencyKey: string, actor: Actor) {
  const existing = await prisma.payrollRecord.findUnique({ where: { idempotencyKey } });
  if (!existing) return null;
  if (existing.createdBy !== actor.id) throw new ConflictError(t('error.keyUsedOther'));
  return existing;
}

const lockWorker = (tx: TxClient, workerId: string) => tx.$queryRaw`SELECT id FROM finance.workers WHERE id = ${workerId}::uuid FOR UPDATE`;

async function activeWorker(workerId: string, forAdvance: boolean) {
  const worker = await prisma.worker.findUnique({ where: { id: workerId } });
  if (!worker) throw new NotFoundError('Worker', workerId);
  if (forAdvance && !worker.active) throw new ValidationError(t('payroll.inactive'));
  return worker;
}

async function payerName(actor: Actor) {
  return (await prisma.user.findUnique({ where: { id: actor.id }, select: { name: true } }))?.name ?? '—';
}

/** Give a worker an advance: an expense from the account it came from. */
export async function giveAdvance(
  workerId: string,
  data: { amount: number; givenOn: string; accountId: string; note?: string; overBudgetReason?: string; idempotencyKey: string },
  actor: Actor
) {
  const again = await replayed(data.idempotencyKey, actor);
  if (again) return { recordId: again.id, replayed: true };
  const worker = await activeWorker(workerId, true);
  if (data.givenOn > businessDay()) throw new ValidationError(t('fin.paymentInFuture'), { givenOn: t('field.inTheFuture') });
  const category = await payrollCategory(prisma);
  let recordId = '';
  await createExpense(
    {
      amount: data.amount,
      businessDate: data.givenOn,
      accountId: data.accountId,
      ...category,
      paidBy: await payerName(actor),
      description: t('payroll.advanceDescription', { worker: worker.name }) + (data.note?.trim() ? ` · ${data.note.trim()}` : ''),
      overBudgetReason: data.overBudgetReason,
      idempotencyKey: data.idempotencyKey,
    },
    actor,
    async (tx, entryId) => {
      const r = await tx.payrollRecord.create({
        data: { workerId, kind: 'advance', entryId, amount: BigInt(data.amount), paidOn: toDbDate(data.givenOn), note: data.note?.trim() || null, idempotencyKey: data.idempotencyKey, createdBy: actor.id },
      });
      recordId = r.id;
    }
  );
  return { recordId, replayed: false };
}

/**
 * Pay a worker for a period, deducting advances (at most what is outstanding and the pay
 * itself). Only the net leaves an account; when advances cover everything, nothing does.
 * The worker is locked while the deduction is checked, so two pays can't deduct one advance twice.
 */
export async function payWorker(
  workerId: string,
  data: { gross: number; deduct: number; periodStart: string; periodEnd: string; paidOn: string; accountId?: string; note?: string; overBudgetReason?: string; idempotencyKey: string },
  actor: Actor
) {
  const again = await replayed(data.idempotencyKey, actor);
  if (again) return { recordId: again.id, replayed: true };
  const worker = await activeWorker(workerId, false);
  if (data.periodEnd < data.periodStart) throw new ValidationError(t('fin.endBeforeStart'), { periodEnd: t('field.beforeStart') });
  if (data.paidOn > businessDay()) throw new ValidationError(t('fin.paymentInFuture'), { paidOn: t('field.inTheFuture') });
  if (data.deduct > data.gross) throw new ValidationError(t('payroll.deductOverPay'), { deduct: t('field.moreThanPay') });
  const net = data.gross - data.deduct;
  if (net > 0 && !data.accountId) throw new ValidationError(t('fin.chooseAccount'), { accountId: t('field.required') });

  const record = async (tx: TxClient, entryId: string | null) => {
    await lockWorker(tx, workerId);
    const outstanding = (await outstandingByWorker(tx, [workerId])).get(workerId) ?? 0;
    if (data.deduct > outstanding) {
      throw new ValidationError(t('payroll.deductOverAdvances', { amount: formatETB(Math.max(outstanding, 0)) }), { deduct: t('field.moreThanAdvances') });
    }
    const r = await tx.payrollRecord.create({
      data: {
        workerId,
        kind: 'pay',
        entryId,
        amount: BigInt(data.gross),
        deducted: BigInt(data.deduct),
        periodStart: toDbDate(data.periodStart),
        periodEnd: toDbDate(data.periodEnd),
        paidOn: toDbDate(data.paidOn),
        note: data.note?.trim() || null,
        idempotencyKey: data.idempotencyKey,
        createdBy: actor.id,
      },
    });
    return r.id;
  };

  try {
    if (net === 0) return { recordId: await prisma.$transaction((tx) => record(tx, null)), replayed: false };
    const category = await payrollCategory(prisma);
    let recordId = '';
    await createExpense(
      {
        amount: net,
        businessDate: data.paidOn,
        accountId: data.accountId,
        ...category,
        paidBy: await payerName(actor),
        description: t('payroll.payDescription', { worker: worker.name, from: formatDate(data.periodStart), to: formatDate(data.periodEnd) }) + (data.note?.trim() ? ` · ${data.note.trim()}` : ''),
        overBudgetReason: data.overBudgetReason,
        idempotencyKey: data.idempotencyKey,
      },
      actor,
      async (tx, entryId) => {
        recordId = await record(tx, entryId);
      }
    );
    return { recordId, replayed: false };
  } catch (err) {
    if (isUniqueViolation(err, 'idempotency_key')) {
      const winner = await replayed(data.idempotencyKey, actor);
      if (winner) return { recordId: winner.id, replayed: true };
    }
    throw err;
  }
}

/** Cancel a pay that moved no money. One that did is corrected by reversing its expense. */
export async function voidPay(recordId: string, reason: string, actor: Actor) {
  return prisma.$transaction(async (tx) => {
    const target = await tx.payrollRecord.findUnique({ where: { id: recordId }, include: { voidedBy: true } });
    if (!target || target.kind !== 'pay') throw new NotFoundError('Payroll record', recordId);
    if (target.entryId) throw new ValidationError(t('payroll.reverseInstead'));
    if (target.voidedBy) throw new ConflictError(t('payroll.alreadyVoided'));
    await lockWorker(tx, target.workerId);
    try {
      await tx.payrollRecord.create({
        data: { workerId: target.workerId, kind: 'void', voidsId: target.id, amount: target.amount, paidOn: toDbDate(businessDay()), note: reason.trim(), idempotencyKey: `void-${target.id}`, createdBy: actor.id },
      });
    } catch (err) {
      if (isUniqueViolation(err, 'voids_id') || isUniqueViolation(err, 'idempotency_key')) throw new ConflictError(t('payroll.alreadyVoided'));
      throw err;
    }
    return { workerId: target.workerId };
  });
}
