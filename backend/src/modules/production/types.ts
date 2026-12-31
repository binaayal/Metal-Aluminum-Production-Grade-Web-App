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
  quantityProduced: number;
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
}
