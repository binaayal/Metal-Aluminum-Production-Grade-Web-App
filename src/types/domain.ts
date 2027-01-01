export type Role = 'owner' | 'finance' | 'staff' | 'viewer';

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  lastLoginAt?: string | null;
  locale?: 'en' | 'am'; // display language, kept on the account
  isPartner?: boolean; // shares the weekly profit (Saturday settlement)
}

export type JobStatus = 'Pending' | 'In Progress' | 'On Hold' | 'Completed' | 'Cancelled';

export interface MaterialConsumptionInput {
  itemId: string;
  quantity: number;
}

export interface MaterialConsumedRecord {
  id: string;
  productionRunId: string;
  itemId: string;
  itemName?: string;
  unitOfMeasure?: string;
  quantityConsumed: number;
  plannedQuantity?: number | null; // recipe amount for the run's good units; null = no recipe
}

/** One material on a job: the recipe's plan against what was actually used. */
export interface MaterialPlanRow {
  materialId: string;
  materialName: string;
  unitOfMeasure: string;
  plannedPerUnit: number;
  plannedForTarget: number;
  plannedForMade: number;
  actual: number;
  variance: number;
  variancePercent: number | null;
  flagged: boolean;
}

export interface ProductionRun {
  id: string;
  jobId: string;
  loggedBy: string;
  loggedByName?: string;
  quantityProduced: number; // good units
  quantityRejected?: number;
  runDate: string; // ISO String
  materialsConsumed: MaterialConsumedRecord[];
}

export interface Job {
  id: string;
  description: string;
  targetQuantity: number;
  producedQuantity: number;
  status: JobStatus;
  targetCompletionDate: string; // ISO date YYYY-MM-DD
  version: number;
  orderId?: string | null;
  customerName?: string | null;
  finishedGoodId?: string | null;
  finishedGoodName?: string | null;
  recipeId?: string | null; // the recipe version the job follows
  recipeVersion?: number | null;
  rejectedQuantity?: number;
  scrapRate?: number | null;
  recipeLines?: Array<{ materialId: string; materialName: string; unitOfMeasure: string; quantityWithScrap: number }>;
  materialPlan?: MaterialPlanRow[] | null;
  createdBy: string;
  createdByName?: string;
  completedAt?: string | null; // null = not completed, or completed before this was recorded
  createdAt: string;
  updatedAt: string;
  productionRuns?: ProductionRun[];
  statusHistory?: StatusEvent[];
}

/**
 * One lifecycle transition from the audit log; fromStatus is null on creation.
 * changedBy/changedByName/changedAt are null only for events reconstructed for
 * records older than the log (actor and time unknown).
 */
export interface StatusEvent {
  fromStatus: string | null;
  toStatus: string;
  changedBy: string | null;
  changedByName: string | null;
  changedAt: string | null;
}

export type ItemType = 'raw_material' | 'finished_good';

export interface InventoryItem {
  id: string;
  name: string;
  itemType: ItemType;
  unitOfMeasure: string;
  lowStockThreshold: number;
  currentStock: number; // Derived sum of movements
  reservedStock?: number; // held for orders and jobs
  availableStock?: number; // on hand − reserved
}

export type MovementType = 'receipt' | 'consumption' | 'adjustment' | 'shipment';

export interface StockMovement {
  id: string;
  itemId: string;
  itemName?: string;
  recordedBy: string;
  recordedByName?: string;
  movementType: MovementType;
  quantity: number; // Positive for receipt, negative for consumption/shipment, either for adjustment
  referenceType?: string | null; // 'production_run', 'manual', 'order_fulfillment'
  referenceId?: string | null;
  recordedAt: string; // ISO timestamp
  notes?: string;
}

export interface Customer {
  id: string;
  name: string;
  contactInfo: string;
  createdAt: string;
}

export type OrderStatus = 'Received' | 'In Production' | 'Ready for Delivery' | 'Fulfilled' | 'Cancelled';

export interface OrderLineItem {
  id: string;
  orderId: string;
  finishedGoodId: string;
  finishedGoodName?: string;
  quantity: number;
  unitPrice?: number | null; // santim, excluding VAT
  lineTotal?: number | null;
  specNotes?: string;
}

export const ORDER_SOURCES = ['tiktok', 'telegram', 'facebook', 'instagram', 'phone', 'walk_in', 'referral', 'other'] as const;
export type OrderSource = (typeof ORDER_SOURCES)[number];

export interface Order {
  id: string;
  customerId: string;
  customerName?: string;
  createdBy: string;
  createdByName?: string;
  status: OrderStatus;
  requestedDeliveryDate: string; // ISO date YYYY-MM-DD
  version: number;
  fulfilledAt?: string | null; // null = not fulfilled, or fulfilled before this was recorded
  price?: number | null; // Phase 1 single total in santim (legacy)
  quoteId?: string | null;
  source?: OrderSource | null; // where the order came from
  delivery?: {
    deliveredOn: string;
    deliveredBy: string;
    receivedBy: string | null;
    note: string | null;
    recordedByName: string | null;
    recordedAt: string;
  } | null;
  pricing?: import('../api/pricing').Totals;
  createdAt: string;
  updatedAt: string;
  lineItems: OrderLineItem[];
  linkedJobsCount?: number;
  statusHistory?: StatusEvent[];
}

// Analytics / Trend Reporting types
export interface TimeSeriesPoint {
  period: string; // YYYY-MM-DD or YYYY-WW or YYYY-MM
  [key: string]: string | number;
}

export interface ProductionReportSeries {
  period: string;
  unitsProduced: number;
  jobsCompleted: number;
  avgCompletionDays: number;
  onHoldCount: number;
}

export interface InventoryReportSeries {
  period: string;
  consumed: number;
  received: number;
  netChange: number;
}

export interface OrderReportSeries {
  period: string;
  orderCount: number;
  onTimeRate: number | null; // Percentage 0-100; null when nothing was fulfilled in the period
  cancelledCount: number;
}

export interface DueOrder {
  id: string;
  customerName: string;
  status: OrderStatus;
  requestedDeliveryDate: string;
  overdue: boolean;
}

export interface DashboardSummary {
  jobs: { pending: number; inProgress: number; onHold: number };
  orders: { active: number; fulfilled: number; nonCancelled: number; overdue: number; dueSoon: number };
  dueOrders: DueOrder[];
  lowStockCount: number;
}
