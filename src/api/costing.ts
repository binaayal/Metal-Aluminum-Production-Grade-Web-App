import { apiGet, apiPut } from './client';
import { t } from '../i18n';

export type CostSource = 'purchases' | 'standard';

export interface JobCosts {
  jobId: string;
  materialCost: number; // santim
  uncostedLines: number;
  fullyCosted: boolean;
  goodUnits: number;
  rejectedUnits: number;
  costPerGoodUnit: number | null;
  rejectedCost: number;
  materials: Array<{ materialId: string; materialName: string; unitOfMeasure: string; quantity: number; cost: number; uncostedLines: number; sources: CostSource[] }>;
}

export interface ItemCost {
  itemId: string;
  unitCost: number | null; // santim per unit (may have fractions of a santim)
  source: CostSource | null;
  averagePurchaseCost: number | null;
  purchasedQuantity: number;
  standardCost: number | null;
}

export interface OrderMargin {
  orderId: string;
  customerName: string;
  status: string;
  orderDate: string;
  revenue: number | null; // excl. VAT
  revenueSource: 'lines' | 'legacy' | 'none';
  materialCost: number;
  margin: number | null;
  marginPercent: number | null;
  jobs: number;
  fullyCosted: boolean;
  uncostedLines: number;
}

export interface OrderMargins {
  from: string;
  to: string;
  basis: 'material cost only';
  rows: OrderMargin[];
  totals: { revenue: number; materialCost: number; margin: number; marginPercent: number | null };
  unpricedOrders: number;
}

export const getJobCosts = (jobId: string) => apiGet<JobCosts>(`/api/production/jobs/${jobId}/costs`);
export const getItemCost = (itemId: string) => apiGet<ItemCost>(`/api/production/costs/items/${itemId}`);
export const setStandardCost = (itemId: string, standardCost: number | null) => apiPut<ItemCost>(`/api/production/costs/items/${itemId}/standard`, { standardCost });
export const getOrderMargin = (orderId: string) => apiGet<OrderMargin>(`/api/reports/order-margins/${orderId}`);
export const getOrderMargins = (from: string, to: string) => apiGet<OrderMargins>('/api/reports/order-margins', { from, to });
export const orderMarginsCsvUrl = (from: string, to: string) => `/api/reports/order-margins?from=${from}&to=${to}&format=csv`;

/** Unit costs can carry fractions of a santim: show up to 4 decimals of a birr. */
export const formatUnitCost = (santim: number) => `${t('common.currency')} ${(santim / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
