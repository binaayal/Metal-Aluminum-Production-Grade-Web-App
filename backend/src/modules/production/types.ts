export interface JobResponse {
  id: string;
  description: string;
  targetQuantity: number;
  producedQuantity: number;
  status: string;
  version: number;
  targetCompletionDate: string;
  orderId: string | null;
  customerName: string | null;
  finishedGoodId: string | null;
  finishedGoodName: string | null;
  recipeId: string | null; // the recipe version the job follows (set when it was created)
  recipeVersion: number | null;
  createdBy: string;
  createdByName: string;
  completedAt: string | null; // null = not completed, or completed before this was recorded
  createdAt: string;
  updatedAt: string;
  productionRuns?: ProductionRunResponse[];
  statusHistory?: StatusEventResponse[];
  // Detail only
  rejectedQuantity?: number;
  scrapRate?: number | null; // rejected ÷ (good + rejected), null before anything is made
  recipeLines?: Array<{ materialId: string; materialName: string; unitOfMeasure: string; quantityWithScrap: number }>;
  materialPlan?: MaterialPlanRow[] | null; // null when the job has no recipe
}

/**
 * One lifecycle transition; fromStatus is null for the creation event. changedBy,
 * changedByName and changedAt are null only for events reconstructed for records
 * older than the log (actor and time unknown).
 */
export interface StatusEventResponse {
  fromStatus: string | null;
  toStatus: string;
  changedBy: string | null;
  changedByName: string | null;
  changedAt: string | null;
}

export interface ProductionRunResponse {
  id: string;
  jobId: string;
  loggedBy: string;
  loggedByName: string;
  quantityProduced: number; // good units, added to stock
  quantityRejected: number; // made but scrapped
  runDate: string;
  materialsConsumed: MaterialConsumedResponse[];
}

export interface MaterialConsumedResponse {
  id: string;
  productionRunId: string;
  itemId: string;
  itemName: string;
  unitOfMeasure: string;
  quantityConsumed: number;
  plannedQuantity: number | null; // recipe amount for this run's good units; null = job has no recipe
}

/** One material on a job: the recipe's plan against what was actually used. */
export interface MaterialPlanRow {
  materialId: string;
  materialName: string;
  unitOfMeasure: string;
  plannedPerUnit: number; // incl. scrap allowance; 0 = not in the recipe
  plannedForTarget: number;
  plannedForMade: number; // for the good units made so far
  actual: number;
  variance: number; // actual − plannedForMade
  variancePercent: number | null; // null when nothing was planned
  flagged: boolean; // more than 10% off, or used but not in the recipe
}
