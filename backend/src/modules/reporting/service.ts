import prisma from '../../lib/prisma.js';
import { Prisma } from '@prisma/client';
import { getItemsBelowThreshold } from '../inventory/index.js'; // Cross-module call through barrel
import * as orders from '../orders/index.js';
import * as production from '../production/index.js';
import * as finance from '../finance/index.js';
import * as purchasing from '../purchasing/index.js';
import { can, type Role } from '../../lib/permissions.js';
import { etb, toCsv } from '../../lib/csv.js';
import { businessDay, monthStart } from '../../lib/dates.js';
import { statusLabel, t } from '../../i18n/index.js';
import { ValidationError } from '../../lib/errors.js';

/**
 * Reporting module — read-only aggregator.
 * Pre-aggregates time-series data using date_trunc() GROUP BY queries.
 * No materialized views — per full-stack-design §3.2, direct queries
 * are sufficient at this data volume.
 */

type GroupBy = 'day' | 'week' | 'month';

function getDateTrunc(groupBy: GroupBy): string {
  switch (groupBy) {
    case 'day': return 'day';
    case 'week': return 'week';
    case 'month': return 'month';
    default: return 'day';
  }
}

function formatPeriod(date: Date, groupBy: GroupBy): string {
  const iso = date.toISOString();
  switch (groupBy) {
    case 'day': return iso.split('T')[0]; // YYYY-MM-DD
    case 'week': {
      // ISO week format: YYYY-WNN
      const d = new Date(date);
      const dayOfYear = Math.floor((d.getTime() - new Date(d.getFullYear(), 0, 0).getTime()) / 86400000);
      const week = Math.ceil(dayOfYear / 7);
      return `${d.getFullYear()}-W${String(week).padStart(2, '0')}`;
    }
    case 'month': return iso.substring(0, 7); // YYYY-MM
    default: return iso.split('T')[0];
  }
}

// ── Production Report ───────────────────────────────────

export async function getProductionReport(params: {
  from?: string;
  to?: string;
  groupBy?: string;
  filterBy?: string; // finishedGoodId
}): Promise<{ series: Array<{ period: string; unitsProduced: number; jobsCompleted: number; avgCompletionDays: number; onHoldCount: number }> }> {
  const groupBy = (params.groupBy || 'day') as GroupBy;
  const trunc = getDateTrunc(groupBy);

  // Build date range filter
  const fromDate = params.from ? new Date(params.from) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const toDate = params.to ? new Date(params.to) : new Date();

  // Use raw query for date_trunc aggregation
  const runsResult = await prisma.$queryRaw<Array<{ period: Date; units_produced: bigint }>>`
    SELECT date_trunc(${trunc}, pr.run_date) as period,
           COALESCE(SUM(pr.quantity_produced), 0) as units_produced
    FROM production.production_runs pr
    JOIN production.jobs j ON pr.job_id = j.id
    WHERE pr.run_date >= ${fromDate}
      AND pr.run_date <= ${toDate}
      ${params.filterBy ? Prisma.sql`AND j.finished_good_id = ${params.filterBy}::uuid` : Prisma.empty}
    GROUP BY period
    ORDER BY period ASC
  `;

  // Completion uses completed_at, recorded at the moment a job is completed. Jobs
  // completed before it existed have no known date and are left out (no guessing).
  const jobsResult = await prisma.$queryRaw<Array<{ period: Date; jobs_completed: bigint; avg_days: number | null }>>`
    SELECT date_trunc(${trunc}, j.completed_at) as period,
           COUNT(*) as jobs_completed,
           AVG(EXTRACT(EPOCH FROM (j.completed_at - j.created_at)) / 86400) as avg_days
    FROM production.jobs j
    WHERE j.status = 'Completed'
      AND j.completed_at IS NOT NULL
      AND j.completed_at >= ${fromDate}
      AND j.completed_at <= ${toDate}
      ${params.filterBy ? Prisma.sql`AND j.finished_good_id = ${params.filterBy}::uuid` : Prisma.empty}
    GROUP BY period
    ORDER BY period ASC
  `;

  // On Hold frequency (FR-6.1): how often jobs were put on hold in each period
  const onHoldResult = await prisma.$queryRaw<Array<{ period: Date; on_hold_count: bigint }>>`
    SELECT date_trunc(${trunc}, e.changed_at) as period,
           COUNT(*) as on_hold_count
    FROM production.job_status_events e
    JOIN production.jobs j ON j.id = e.job_id
    WHERE e.to_status = 'On Hold'
      AND e.changed_at >= ${fromDate}
      AND e.changed_at <= ${toDate}
      ${params.filterBy ? Prisma.sql`AND j.finished_good_id = ${params.filterBy}::uuid` : Prisma.empty}
    GROUP BY period
    ORDER BY period ASC
  `;

  // Merge results by period
  const periodMap = new Map<string, { unitsProduced: number; jobsCompleted: number; avgCompletionDays: number; onHoldCount: number }>();
  const entry = (period: Date) => {
    const p = formatPeriod(period, groupBy);
    let existing = periodMap.get(p);
    if (!existing) {
      existing = { unitsProduced: 0, jobsCompleted: 0, avgCompletionDays: 0, onHoldCount: 0 };
      periodMap.set(p, existing);
    }
    return existing;
  };

  for (const row of runsResult) {
    entry(row.period).unitsProduced = Number(row.units_produced);
  }

  for (const row of jobsResult) {
    const existing = entry(row.period);
    existing.jobsCompleted = Number(row.jobs_completed);
    existing.avgCompletionDays = Math.round((row.avg_days || 0) * 10) / 10;
  }

  for (const row of onHoldResult) {
    entry(row.period).onHoldCount = Number(row.on_hold_count);
  }

  const series = Array.from(periodMap.entries())
    .map(([period, data]) => ({ period, ...data }))
    .sort((a, b) => a.period.localeCompare(b.period));

  return { series };
}

// ── Inventory Report ────────────────────────────────────

export async function getInventoryReport(params: {
  from?: string;
  to?: string;
  groupBy?: string;
  itemId?: string;
}): Promise<{ series: Array<{ period: string; consumed: number; received: number; netChange: number }> }> {
  const groupBy = (params.groupBy || 'day') as GroupBy;
  const trunc = getDateTrunc(groupBy);

  const fromDate = params.from ? new Date(params.from) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const toDate = params.to ? new Date(params.to) : new Date();

  const result = await prisma.$queryRaw<Array<{
    period: Date;
    consumed: any;
    received: any;
    net_change: any;
  }>>`
    SELECT date_trunc(${trunc}, sm.recorded_at) as period,
           COALESCE(SUM(CASE WHEN sm.movement_type = 'consumption' THEN ABS(sm.quantity) ELSE 0 END), 0) as consumed,
           COALESCE(SUM(CASE WHEN sm.movement_type = 'receipt' THEN sm.quantity ELSE 0 END), 0) as received,
           COALESCE(SUM(sm.quantity), 0) as net_change
    FROM inventory.stock_movements sm
    WHERE sm.recorded_at >= ${fromDate}
      AND sm.recorded_at <= ${toDate}
      ${params.itemId ? Prisma.sql`AND sm.item_id = ${params.itemId}::uuid` : Prisma.empty}
    GROUP BY period
    ORDER BY period ASC
  `;

  const series = result.map((row) => ({
    period: formatPeriod(row.period, groupBy),
    consumed: Number(row.consumed),
    received: Number(row.received),
    netChange: Number(row.net_change),
  }));

  return { series };
}

// ── Orders Report ───────────────────────────────────────

export async function getOrdersReport(params: {
  from?: string;
  to?: string;
  groupBy?: string;
  customerId?: string;
}): Promise<{ series: Array<{ period: string; orderCount: number; onTimeRate: number | null; cancelledCount: number }> }> {
  const groupBy = (params.groupBy || 'day') as GroupBy;
  const trunc = getDateTrunc(groupBy);

  const fromDate = params.from ? new Date(params.from) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const toDate = params.to ? new Date(params.to) : new Date();

  const result = await prisma.$queryRaw<Array<{
    period: Date;
    order_count: bigint;
    on_time_count: bigint;
    fulfilled_count: bigint;
    cancelled_count: bigint;
  }>>`
    SELECT date_trunc(${trunc}, o.created_at) as period,
           COUNT(*) as order_count,
           COUNT(CASE WHEN o.status = 'Fulfilled' AND o.fulfilled_at::date <= o.requested_delivery_date THEN 1 END) as on_time_count,
           -- FR-6.3: the rate covers only orders whose fulfillment time was recorded;
           -- orders fulfilled before fulfilled_at existed are excluded, not guessed
           COUNT(CASE WHEN o.status = 'Fulfilled' AND o.fulfilled_at IS NOT NULL THEN 1 END) as fulfilled_count,
           COUNT(CASE WHEN o.status = 'Cancelled' THEN 1 END) as cancelled_count
    FROM orders.orders o
    WHERE o.created_at >= ${fromDate}
      AND o.created_at <= ${toDate}
      ${params.customerId ? Prisma.sql`AND o.customer_id = ${params.customerId}::uuid` : Prisma.empty}
    GROUP BY period
    ORDER BY period ASC
  `;

  const series = result.map((row) => {
    const fulfilled = Number(row.fulfilled_count);
    const onTime = Number(row.on_time_count);
    return {
      period: formatPeriod(row.period, groupBy),
      orderCount: Number(row.order_count),
      // null, not 0, when nothing was fulfilled — "no data" is not a 0% on-time rate
      onTimeRate: fulfilled > 0 ? Math.round((onTime / fulfilled) * 100) : null,
      cancelledCount: Number(row.cancelled_count),
    };
  });

  return { series };
}

// ── Dashboard Summary ───────────────────────────────────

/** Active orders whose requested delivery date is within this many days count as due soon. */
const DUE_SOON_DAYS = 7;
const DUE_ORDERS_PREVIEW = 10;

/**
 * Point-in-time counts for the dashboard KPI cards (FR-5.1), computed over all
 * records rather than a single page of list results, plus the most urgent
 * active orders (overdue first, then soonest due).
 */
export async function getSummary(): Promise<{
  jobs: { pending: number; inProgress: number; onHold: number };
  orders: { active: number; fulfilled: number; nonCancelled: number; overdue: number; dueSoon: number };
  dueOrders: Array<{ id: string; customerName: string; status: string; requestedDeliveryDate: string; overdue: boolean }>;
  lowStockCount: number;
}> {
  const [jobGroups, orderGroups, lowStock, dueRows] = await Promise.all([
    prisma.job.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.order.groupBy({ by: ['status'], _count: { _all: true } }),
    getItemsBelowThreshold(),
    // Dates compare against the database's CURRENT_DATE so "today" is one clock for everyone
    prisma.$queryRaw<Array<{ id: string; customer_name: string; status: string; requested_delivery_date: Date; overdue: boolean }>>`
      SELECT o.id, c.name AS customer_name, o.status::text AS status, o.requested_delivery_date,
             (o.requested_delivery_date < CURRENT_DATE) AS overdue
      FROM orders.orders o
      JOIN orders.customers c ON c.id = o.customer_id
      WHERE o.status NOT IN ('Fulfilled', 'Cancelled')
        AND o.requested_delivery_date <= CURRENT_DATE + ${DUE_SOON_DAYS}::int
      ORDER BY o.requested_delivery_date ASC, o.created_at ASC
    `,
  ]);

  const jobCount = (status: string) => jobGroups.find((g) => g.status === status)?._count._all || 0;
  const orderCount = (status: string) => orderGroups.find((g) => g.status === status)?._count._all || 0;
  const totalOrders = orderGroups.reduce((sum, g) => sum + g._count._all, 0);
  const overdue = dueRows.filter((r) => r.overdue).length;

  return {
    jobs: {
      pending: jobCount('Pending'),
      inProgress: jobCount('InProgress'),
      onHold: jobCount('OnHold'),
    },
    orders: {
      active: totalOrders - orderCount('Fulfilled') - orderCount('Cancelled'),
      fulfilled: orderCount('Fulfilled'),
      nonCancelled: totalOrders - orderCount('Cancelled'),
      overdue,
      dueSoon: dueRows.length - overdue,
    },
    dueOrders: dueRows.slice(0, DUE_ORDERS_PREVIEW).map((r) => ({
      id: r.id,
      customerName: r.customer_name,
      status: r.status,
      requestedDeliveryDate: r.requested_delivery_date.toISOString().split('T')[0],
      overdue: r.overdue,
    })),
    lowStockCount: lowStock.length,
  };
}

// ── Margin per order (owner, finance) ───────────────────

type OrderLike = Awaited<ReturnType<typeof orders.getOrder>>;

/**
 * Revenue excluding VAT: the priced lines' subtotal. A Phase 1 single price has no VAT
 * breakdown, so it is used as it is and labelled. Unpriced orders have no revenue yet.
 */
function revenueOf(o: OrderLike): { revenue: number | null; revenueSource: 'lines' | 'legacy' | 'none' } {
  if (o.pricing.source === 'lines') return { revenue: o.pricing.subtotal, revenueSource: 'lines' };
  if (o.pricing.source === 'legacy') return { revenue: o.pricing.total, revenueSource: 'legacy' };
  return { revenue: null, revenueSource: 'none' };
}

function marginRow(o: OrderLike, cost: { materialCost: number; uncostedLines: number; jobs: number } | undefined) {
  const { revenue, revenueSource } = revenueOf(o);
  const materialCost = cost?.materialCost ?? 0;
  const margin = revenue === null ? null : revenue - materialCost;
  return {
    orderId: o.id,
    customerName: o.customerName,
    status: o.status,
    orderDate: o.createdAt.slice(0, 10),
    revenue,
    revenueSource,
    materialCost,
    margin,
    marginPercent: margin === null || !revenue ? null : Math.round((margin / revenue) * 1000) / 10,
    jobs: cost?.jobs ?? 0,
    fullyCosted: (cost?.uncostedLines ?? 0) === 0,
    uncostedLines: cost?.uncostedLines ?? 0,
  };
}

/**
 * Orders one margin report covers at most. A longer period is refused with a message
 * rather than cut short, since totals over part of the orders would be wrong.
 */
export const MAX_MARGIN_ORDERS = 10_000;
const MARGIN_PAGE = 500;

/** Orders placed in [from, to] (Addis Ababa days), excluding cancelled ones. Material cost only. */
export async function getOrderMargins(params: { from?: string; to?: string }, maxOrders = MAX_MARGIN_ORDERS) {
  const to = params.to ?? businessDay();
  const from = params.from ?? monthStart(to);
  const range = { from: `${from}T00:00:00+03:00`, to: `${to}T23:59:59.999+03:00` };
  // Page by page, keeping only the small margin rows, so memory stays low on long periods
  let page = await orders.listOrders({ ...range, limit: MARGIN_PAGE, offset: 0 });
  if (page.total > maxOrders) {
    throw new ValidationError(t('reports.tooManyOrders', { count: page.total, max: maxOrders }), { from: t('field.rangeTooLong') });
  }
  const rows: Array<ReturnType<typeof marginRow>> = [];
  for (let offset = 0; ; ) {
    const active = page.items.filter((o) => o.status !== 'Cancelled');
    const costs = await production.materialCostByOrder(active.map((o) => o.id));
    rows.push(...active.map((o) => marginRow(o, costs.get(o.id))));
    offset += MARGIN_PAGE;
    if (page.items.length < MARGIN_PAGE || offset >= page.total) break;
    page = await orders.listOrders({ ...range, limit: MARGIN_PAGE, offset });
  }
  rows.sort((a, b) => a.orderDate.localeCompare(b.orderDate));
  const priced = rows.filter((r) => r.revenue !== null);
  const revenue = priced.reduce((s, r) => s + r.revenue!, 0);
  const materialCost = priced.reduce((s, r) => s + r.materialCost, 0);
  return {
    from,
    to,
    basis: 'material cost only' as const,
    rows,
    totals: { revenue, materialCost, margin: revenue - materialCost, marginPercent: revenue ? Math.round(((revenue - materialCost) / revenue) * 1000) / 10 : null },
    unpricedOrders: rows.length - priced.length,
  };
}

export async function getOrderMargin(orderId: string) {
  const order = await orders.getOrder(orderId);
  const costs = await production.materialCostByOrder([orderId]);
  return marginRow(order, costs.get(orderId));
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function orderMarginsCsv(r: Awaited<ReturnType<typeof getOrderMargins>>): string {
  return toCsv([
    [t('csv.marginsTitle', { from: r.from, to: r.to })],
    [t('csv.orderDate'), t('csv.customer'), t('csv.status'), t('csv.revenue'), t('csv.materialCost'), t('csv.margin'), t('csv.marginPercent'), t('csv.jobs'), t('csv.notes')],
    ...r.rows.map((x) => [
      x.orderDate,
      x.customerName,
      capitalize(statusLabel(x.status)),
      x.revenue === null ? '' : etb(x.revenue),
      etb(x.materialCost),
      x.margin === null ? '' : etb(x.margin),
      x.marginPercent ?? '',
      x.jobs,
      [x.revenueSource === 'legacy' && t('csv.singlePrice'), x.revenueSource === 'none' && t('csv.notPriced'), !x.fullyCosted && t('csv.uncostedLines', { count: x.uncostedLines })].filter(Boolean).join('; '),
    ]),
    [],
    [t('csv.totalPriced'), '', '', etb(r.totals.revenue), etb(r.totals.materialCost), etb(r.totals.margin), r.totals.marginPercent ?? ''],
  ]);
}

// ── Today: what needs doing, for the dashboard ──────────

/**
 * The day's work on one screen. Operational items are for everyone signed in; money
 * items only for the roles that may see them (enforced here, not just in the UI).
 */
export async function getToday(role: Role) {
  const today = businessDay();
  const [ready, open, short] = await Promise.all([
    orders.ordersReadyToDeliver(),
    purchasing.listPurchaseOrders({ status: 'open', limit: 100, offset: 0 }),
    production.jobsShortOfMaterials(),
  ]);
  const result: Record<string, unknown> = {
    today,
    readyToDeliver: ready,
    toReceive: open.items
      .map((o) => ({ id: o.id, ref: o.ref, supplierName: o.supplierName, expectedDate: o.expectedDate, overdue: !!o.expectedDate && o.expectedDate < today, partlyReceived: o.status === 'partially_received' }))
      .sort((a, b) => (a.expectedDate ?? '9999').localeCompare(b.expectedDate ?? '9999')),
    shortOfMaterials: short,
  };
  if (can(role, 'viewFinance')) {
    const due = await finance.dueBills(7, today);
    const sum = (items: typeof due.overdue) => items.reduce((s, d) => s + (d.kind === 'bill' ? d.bill.remaining : 0), 0);
    result.billsDue = { overdue: due.overdue.length, overdueAmount: sum(due.overdue), dueSoon: due.dueSoon.length, dueSoonAmount: sum(due.dueSoon) };
  }
  if (can(role, 'approveFinance')) {
    const [pending, toPay] = await Promise.all([finance.approvalQueue({ tab: 'pending' }), finance.approvalQueue({ tab: 'to-pay' })]);
    result.approvalsWaiting = { count: pending.count, amount: pending.totalAmount };
    result.claimsToPay = { count: toPay.count, amount: toPay.totalAmount };
  }
  return result;
}
