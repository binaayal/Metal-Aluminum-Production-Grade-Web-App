import { describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { invalidateAfter } from './invalidation';

// Query keys as used by the feature components
const keys = {
  jobList: ['jobs', 'all', '', 0],
  jobDetail: ['job', 'j1'],
  orderList: ['orders', 'all', '', 0],
  orderDetail: ['order', 'o1'],
  inventoryList: ['inventory', 'all', false, '', 0],
  itemDetail: ['inventory-item', 'i1'],
  movements: ['stock-movements', 'i1'],
  summary: ['reports', 'summary'],
  users: ['users']
};

async function invalidatedBy(change: Parameters<typeof invalidateAfter>[1]) {
  const queryClient = new QueryClient();
  for (const key of Object.values(keys)) queryClient.setQueryData(key, {});
  await invalidateAfter(queryClient, change);
  return Object.entries(keys)
    .filter(([, key]) => queryClient.getQueryState(key)?.isInvalidated)
    .map(([name]) => name)
    .sort();
}

describe('invalidateAfter', () => {
  it('refreshes inventory, order views (output is held for orders) and the dashboard after a production run', async () => {
    expect(await invalidatedBy('productionRun')).toEqual(
      ['inventoryList', 'itemDetail', 'jobDetail', 'jobList', 'movements', 'orderDetail', 'orderList', 'summary'].sort()
    );
  });

  it('refreshes the item detail page after a stock movement', async () => {
    expect(await invalidatedBy('stockMovement')).toEqual(['inventoryList', 'itemDetail', 'movements', 'summary'].sort());
  });

  it('refreshes order views and the dashboard after an order change', async () => {
    expect(await invalidatedBy('order')).toEqual(['orderDetail', 'orderList', 'summary'].sort());
  });

  it('never touches unrelated queries', async () => {
    for (const change of ['job', 'productionRun', 'inventoryItem', 'stockMovement', 'order'] as const) {
      expect(await invalidatedBy(change)).not.toContain('users');
    }
  });
});
