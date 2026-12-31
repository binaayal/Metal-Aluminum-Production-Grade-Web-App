import { apiGet } from './client';
import { endOfDay, startOfDay } from './dates';
import type { ProductionReportSeries, InventoryReportSeries, OrderReportSeries, DashboardSummary } from '../types/domain';

export type GroupBy = 'day' | 'week' | 'month';

export interface ReportRange {
  from: string; // YYYY-MM-DD, inclusive (local time)
  to: string; // YYYY-MM-DD, inclusive (local time)
  groupBy: GroupBy;
}

// Local calendar dates → the instants that bound them, so "to" includes that whole day
function rangeParams(range: ReportRange): Record<string, string | undefined> {
  return { from: startOfDay(range.from), to: endOfDay(range.to), groupBy: range.groupBy };
}

export async function getProductionReport(range: ReportRange, finishedGoodId?: string): Promise<{ series: ProductionReportSeries[] }> {
  return apiGet<{ series: ProductionReportSeries[] }>('/api/reports/production', { ...rangeParams(range), filterBy: finishedGoodId });
}

export async function getInventoryReport(range: ReportRange, itemId?: string): Promise<{ series: InventoryReportSeries[] }> {
  return apiGet<{ series: InventoryReportSeries[] }>('/api/reports/inventory', { ...rangeParams(range), itemId });
}

export async function getOrderReport(range: ReportRange, customerId?: string): Promise<{ series: OrderReportSeries[] }> {
  return apiGet<{ series: OrderReportSeries[] }>('/api/reports/orders', { ...rangeParams(range), customerId });
}

export async function getSummary(): Promise<DashboardSummary> {
  return apiGet<DashboardSummary>('/api/reports/summary');
}

export interface TodayList {
  today: string;
  readyToDeliver: Array<{ orderId: string; customerName: string; status: string; requestedDeliveryDate: string }>;
  toReceive: Array<{ id: string; ref: string; supplierName: string; expectedDate: string | null; overdue: boolean; partlyReceived: boolean }>;
  shortOfMaterials: Array<{ jobId: string; description: string; targetCompletionDate: string | null; short: Array<{ materialId: string; materialName: string; unitOfMeasure: string; short: number }> }>;
  // Only for roles that may see money
  billsDue?: { overdue: number; overdueAmount: number; dueSoon: number; dueSoonAmount: number };
  approvalsWaiting?: { count: number; amount: number };
  claimsToPay?: { count: number; amount: number };
}

export async function getToday(): Promise<TodayList> {
  return apiGet<TodayList>('/api/reports/today');
}
