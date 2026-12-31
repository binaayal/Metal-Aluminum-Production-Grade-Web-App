export interface InventoryItemResponse {
  id: string;
  name: string;
  itemType: string;
  unitOfMeasure: string;
  lowStockThreshold: number;
  currentStock: number; // on hand
  reservedStock: number; // held for orders and jobs
  availableStock: number; // on hand − reserved
  createdAt: string;
  updatedAt: string;
}

export interface StockMovementResponse {
  id: string;
  itemId: string;
  itemName?: string;
  recordedBy: string;
  recordedByName?: string;
  movementType: string;
  quantity: number;
  referenceType: string | null;
  referenceId: string | null;
  notes: string | null;
  recordedAt: string;
}
