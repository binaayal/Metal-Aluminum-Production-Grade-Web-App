// Inventory module — public barrel export
// This file's exports are the module's entire public surface area.
export {
  recordMovement,
  getCurrentStock,
  getItemsBelowThreshold,
  listItems,
  getItem,
  createItem,
  getMovements,
  recordManualMovement,
  getStandardCosts,
  setStandardCost,
  stockAvailability,
  reserveStock,
  releaseReservations,
  stockHeldFor,
  movementsFor,
  listItemReservations,
  releaseReservation,
} from './service.js';

export type { InventoryItemResponse, StockMovementResponse } from './types.js';
export type { ReservationTarget } from './reservations.js';
