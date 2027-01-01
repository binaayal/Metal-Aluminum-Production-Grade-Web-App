// Saturday settlement (S.1): each Sunday–Saturday week, what every partner collected and
// spent, the profit split equally between them, and who sends whom how much so each ends
// the week with the same result. Money belongs to the partner who holds the account it went
// into or out of; accounts without a holder are shared (their result stays where it is).
// Cash basis, like the other reports: posted income and expenses dated in the week;
// transfers are neither (a settlement payment between the partners is a transfer).
import prisma, { Prisma } from '../../lib/prisma.js';
import { ConflictError, ValidationError } from '../../lib/errors.js';
import { addDays, businessDay, weekStart } from '../../lib/dates.js';
import { fromDb, toDbDate } from '../../lib/money.js';
import { formatDate, t } from '../../i18n/index.js';

type Client = Prisma.TransactionClient | typeof prisma;

export interface PartnerLine {
  userId: string;
  name: string;
  income: number; // santim collected into the accounts they hold
  expenses: number; // santim paid out of them
  net: number; // income − expenses: what the week left in their hands
  profitShare: number; // their equal share of the whole week's profit
  settlement: number; // > 0: sends this much; < 0: receives it
}

export interface SettlementSummary {
  weekStart: string;
  weekEnd: string;
  partners: PartnerLine[];
  shared: { income: number; expenses: number; net: number; accounts: string[] };
  totals: { income: number; expenses: number; profit: number };
  transfers: Array<{ fromUserId: string; fromName: string; toUserId: string; toName: string; amount: number }>;
  accounts: Array<{ accountId: string; name: string; holderId: string | null; holderName: string | null; income: number; expenses: number }>;
}

/** `total` santim in `n` whole-santim parts that add up exactly (the first parts get the spare santim). */
export function splitEvenly(total: number, n: number): number[] {
  const base = Math.floor(total / n);
  const spare = total - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < spare ? 1 : 0));
}

/** Who pays whom: those with most to send pay those with most to receive, fewest transfers first. */
export function transfersFor(lines: Array<{ userId: string; name: string; settlement: number }>): SettlementSummary['transfers'] {
  const payers = lines.filter((l) => l.settlement > 0).map((l) => ({ ...l, left: l.settlement })).sort((a, b) => b.left - a.left);
  const receivers = lines.filter((l) => l.settlement < 0).map((l) => ({ ...l, left: -l.settlement })).sort((a, b) => b.left - a.left);
  const out: SettlementSummary['transfers'] = [];
  for (const payer of payers) {
    for (const receiver of receivers) {
      const amount = Math.min(payer.left, receiver.left);
      if (amount <= 0) continue;
      out.push({ fromUserId: payer.userId, fromName: payer.name, toUserId: receiver.userId, toName: receiver.name, amount });
      payer.left -= amount;
      receiver.left -= amount;
    }
  }
  return out;
}

/** The week's figures, computed from the entries as they are now. */
export async function computeSettlement(from: string, client: Client = prisma): Promise<SettlementSummary> {
  const to = addDays(from, 6);
  const [accounts, partners, flows] = await Promise.all([
    client.financeAccount.findMany({ include: { holder: { select: { name: true, isPartner: true } } }, orderBy: { name: 'asc' } }),
    client.user.findMany({ where: { isPartner: true }, select: { id: true, name: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }] }),
    client.$queryRaw<Array<{ account_id: string; income: bigint; expenses: bigint }>>`
      SELECT e.account_id,
             COALESCE(SUM(CASE WHEN e.kind = 'income'  THEN e.amount END), 0) AS income,
             COALESCE(SUM(CASE WHEN e.kind = 'expense' THEN e.amount END), 0) AS expenses
      FROM finance.entries e
      WHERE e.status = 'posted' AND e.kind <> 'transfer' AND e.account_id IS NOT NULL
        AND e.business_date BETWEEN ${from}::date AND ${to}::date
      GROUP BY e.account_id`,
  ]);
  const byAccount = new Map(flows.map((f) => [f.account_id, { income: fromDb(f.income), expenses: fromDb(f.expenses) }]));
  const partnerIds = new Set(partners.map((p) => p.id));

  const accountLines = accounts
    .map((a) => {
      const f = byAccount.get(a.id) ?? { income: 0, expenses: 0 };
      const holderId = a.holderId && partnerIds.has(a.holderId) ? a.holderId : null;
      return { accountId: a.id, name: a.name, holderId, holderName: holderId ? a.holder!.name : null, active: a.active, ...f };
    })
    .filter((a) => a.active || a.income || a.expenses)
    .map(({ active: _active, ...a }) => a);

  const sum = (rows: typeof accountLines, key: 'income' | 'expenses') => rows.reduce((s, r) => s + r[key], 0);
  const sharedAccounts = accountLines.filter((a) => !a.holderId);
  const totals = { income: sum(accountLines, 'income'), expenses: sum(accountLines, 'expenses'), profit: 0 };
  totals.profit = totals.income - totals.expenses;

  const held = partners.map((p) => {
    const mine = accountLines.filter((a) => a.holderId === p.id);
    const income = sum(mine, 'income');
    const expenses = sum(mine, 'expenses');
    return { userId: p.id, name: p.name, income, expenses, net: income - expenses };
  });
  // Everyone ends with the same result from the money partners hold; shared money is
  // already equally theirs, so each one's profit share is that plus half of the shared net
  const shares = partners.length ? splitEvenly(totals.profit, partners.length) : [];
  const targets = partners.length ? splitEvenly(held.reduce((s, h) => s + h.net, 0), partners.length) : [];
  const lines: PartnerLine[] = held.map((h, i) => ({ ...h, profitShare: shares[i], settlement: h.net - targets[i] }));

  return {
    weekStart: from,
    weekEnd: to,
    partners: lines,
    shared: { income: sum(sharedAccounts, 'income'), expenses: sum(sharedAccounts, 'expenses'), net: sum(sharedAccounts, 'income') - sum(sharedAccounts, 'expenses'), accounts: sharedAccounts.map((a) => a.name) },
    totals,
    transfers: transfersFor(lines),
    accounts: accountLines,
  };
}

/** Ordinary expenses dated in the week still waiting for approval (they would post into it). */
const pendingInWeek = (from: string, client: Client = prisma) =>
  client.financeEntry.count({
    where: { status: 'pending', reimburse: false, businessDate: { gte: toDbDate(from), lte: toDbDate(addDays(from, 6)) } },
  });

const historyInclude = { closer: { select: { name: true } }, reopener: { select: { name: true } } } as const;

function toHistory(r: Prisma.WeekSettlementGetPayload<{ include: typeof historyInclude }>) {
  return {
    id: r.id,
    status: r.status as 'settled' | 'reopened',
    closedByName: r.closer.name,
    closedAt: r.closedAt.toISOString(),
    reopenedByName: r.reopener?.name ?? null,
    reopenedAt: r.reopenedAt?.toISOString() ?? null,
    reopenReason: r.reopenReason,
  };
}

/** A week's settlement: the saved figures if it's settled, else today's figures and whether it can be closed. */
export async function weekSettlement(anyDay?: string) {
  const today = businessDay();
  const from = weekStart(anyDay ?? today);
  const to = addDays(from, 6);
  const records = await prisma.weekSettlement.findMany({ where: { weekStart: toDbDate(from) }, include: historyInclude, orderBy: { closedAt: 'desc' } });
  const settled = records.find((r) => r.status === 'settled');
  const history = records.map(toHistory);
  if (settled) return { ...(settled.summary as unknown as SettlementSummary), status: 'settled' as const, today, pendingApprovals: 0, history };
  const [summary, pending] = await Promise.all([computeSettlement(from), pendingInWeek(from)]);
  return { ...summary, status: 'open' as const, today, pendingApprovals: pending, ended: today >= to, history };
}

/**
 * Close a week: save its figures and lock the money dated in it. Allowed from its Saturday,
 * once nothing dated in it waits for approval. Entries are locked against writes while the
 * figures are computed, so what is saved is exactly what is locked.
 */
export async function closeWeek(from: string, actorId: string) {
  if (weekStart(from) !== from) throw new ValidationError(t('settle.notSunday'), { weekStart: t('field.notSunday') });
  const to = addDays(from, 6);
  if (businessDay() < to) throw new ValidationError(t('settle.notEnded', { date: formatDate(to) }));
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`LOCK TABLE finance.entries IN SHARE MODE`; // no entry changes until this commits
      if (await tx.weekSettlement.findFirst({ where: { weekStart: toDbDate(from), status: 'settled' } })) throw new ConflictError(t('settle.alreadyClosed'));
      const pending = await pendingInWeek(from, tx);
      if (pending > 0) throw new ValidationError(t('settle.pending', { count: pending }));
      if ((await tx.user.count({ where: { isPartner: true } })) === 0) throw new ValidationError(t('settle.noPartners'));
      const summary = await computeSettlement(from, tx);
      await tx.weekSettlement.create({
        data: { weekStart: toDbDate(from), weekEnd: toDbDate(to), status: 'settled', summary: summary as unknown as Prisma.InputJsonValue, closedBy: actorId },
      });
    });
  } catch (err) {
    // Two people closing at once: the unique index lets only one through
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictError(t('settle.alreadyClosed'));
    throw err;
  }
  return weekSettlement(from);
}

/** Reopen a settled week (a mistake was found): its money can be corrected, then it is closed again. */
export async function reopenWeek(from: string, reason: string, actorId: string) {
  const updated = await prisma.weekSettlement.updateMany({
    where: { weekStart: toDbDate(from), status: 'settled' },
    data: { status: 'reopened', reopenedBy: actorId, reopenedAt: new Date(), reopenReason: reason.trim() },
  });
  if (updated.count === 0) throw new ConflictError(t('settle.notClosed'));
  return weekSettlement(from);
}

/** Settled weeks, newest first, with their headline figures. */
export async function listSettlements(limit = 52) {
  const rows = await prisma.weekSettlement.findMany({ where: { status: 'settled' }, include: historyInclude, orderBy: { weekStart: 'desc' }, take: limit });
  return rows.map((r) => {
    const s = r.summary as unknown as SettlementSummary;
    return { weekStart: s.weekStart, weekEnd: s.weekEnd, totals: s.totals, transfers: s.transfers, closedByName: r.closer.name, closedAt: r.closedAt.toISOString() };
  });
}

/** The week a date falls in, if that week is settled (for the "week is settled" message). */
export function settledWeekOf(date: string) {
  const from = weekStart(date);
  return { from, to: addDays(from, 6) };
}
