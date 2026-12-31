import type { QueryClient } from '@tanstack/react-query';

// Query-key prefixes affected by each kind of write. Invalidating by prefix keeps
// lists, detail pages, the dashboard, and reports consistent after a mutation.
const affectedKeys = {
  job: [['jobs'], ['job'], ['orders'], ['order'], ['reports']],
  productionRun: [['jobs'], ['job'], ['inventory'], ['inventory-item'], ['stock-movements'], ['orders'], ['order'], ['reports']], // output is held for orders
  inventoryItem: [['inventory'], ['reports']],
  stockMovement: [['inventory'], ['inventory-item'], ['stock-movements'], ['reports']],
  order: [['orders'], ['order'], ['customers'], ['quotes'], ['quote'], ['reports']],
  finance: [['finance'], ['reports']],
  // Purchasing changes stock (receipts) and finance (bills, budget commitments)
  purchasing: [['purchasing'], ['inventory'], ['inventory-item'], ['stock-movements'], ['finance'], ['reports']]
} as const;

export type ChangeKind = keyof typeof affectedKeys;

export function invalidateAfter(queryClient: QueryClient, change: ChangeKind): Promise<void[]> {
  return Promise.all(affectedKeys[change].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}
