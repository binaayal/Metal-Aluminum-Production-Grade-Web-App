import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createItem, prisma, resetDatabase, signedIn, startApp, uid } from './helpers.js';

let app: FastifyInstance;
let api: Awaited<ReturnType<typeof signedIn>>['api'];
beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  ({ api } = await signedIn(app, 'owner'));
});
afterAll(async () => {
  await app.close();
});

const stockOf = async (id: string) => (await api('GET', `/api/inventory/items/${id}`)).body.currentStock;
const move = (itemId: string, movementType: string, quantity: number) =>
  api('POST', '/api/inventory/movements', { itemId, movementType, quantity });

describe('negative-stock guard', () => {
  it('rejects consumption and adjustments beyond available stock', async () => {
    const item = await createItem(api, 'raw_material', { stock: 10 });
    const res = await move(item.id, 'consumption', -10.5);
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/Insufficient stock/);
    expect((await move(item.id, 'adjustment', -11)).status).toBe(400);
    expect(await stockOf(item.id)).toBe(10);
  });

  it('allows stock to reach exactly zero', async () => {
    const item = await createItem(api, 'raw_material', { stock: 10 });
    expect((await move(item.id, 'consumption', -10)).status).toBe(201);
    expect(await stockOf(item.id)).toBe(0);
  });

  it('never overdraws under concurrent withdrawals', async () => {
    const item = await createItem(api, 'raw_material', { stock: 10 });
    const results = await Promise.all(Array.from({ length: 12 }, () => move(item.id, 'consumption', -2.5)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(4);
    expect(results.every((r) => r.status === 201 || r.status === 400)).toBe(true);
    expect(await stockOf(item.id)).toBe(0);
  });

  it('enforces sign rules in the database, not just the API', async () => {
    const item = await createItem(api, 'raw_material');
    const user = await prisma.user.findFirstOrThrow();
    await expect(
      prisma.stockMovement.create({ data: { itemId: item.id, recordedBy: user.id, movementType: 'receipt', quantity: -5 } })
    ).rejects.toThrow(/stock_movements_quantity_sign_check/);
  });
});

describe('item listing', () => {
  let tag: string;
  beforeAll(async () => {
    tag = `LIST-${uid()}`;
    // 5 low (stock <= threshold, including the boundary), 3 healthy
    for (let i = 0; i < 5; i++) await createItem(api, 'raw_material', { name: `${tag} low ${i}`, stock: i === 0 ? 0 : 10, threshold: 10 });
    for (let i = 0; i < 3; i++) await createItem(api, 'raw_material', { name: `${tag} ok ${i}`, stock: 50, threshold: 10 });
  });

  it('treats stock equal to the threshold as low', async () => {
    const res = await api('GET', `/api/inventory/items?belowThreshold=true&search=${tag}&limit=200`);
    expect(res.body.total).toBe(5);
    expect(res.body.items.every((i: any) => i.name.includes('low'))).toBe(true);
  });

  it('treats a threshold of 0 as alerts off', async () => {
    const off = await createItem(api, 'raw_material', { name: `${tag} alerts-off`, stock: 0, threshold: 0 });
    const res = await api('GET', `/api/inventory/items?belowThreshold=true&search=${tag}&limit=200`);
    expect(res.body.items.map((i: any) => i.id)).not.toContain(off.id);
  });

  it('lists the most critical low-stock items first', async () => {
    const res = await api('GET', `/api/inventory/items?belowThreshold=true&search=${tag}&limit=200`);
    const ratios = res.body.items.map((i: any) => i.currentStock / i.lowStockThreshold);
    expect(ratios).toEqual([...ratios].sort((a, b) => a - b));
    expect(res.body.items[0].currentStock).toBe(0);
  });

  it('filters low stock before paginating', async () => {
    const page1 = (await api('GET', `/api/inventory/items?belowThreshold=true&search=${tag}&limit=2&offset=0`)).body;
    const page3 = (await api('GET', `/api/inventory/items?belowThreshold=true&search=${tag}&limit=2&offset=4`)).body;
    expect(page1.total).toBe(5);
    expect(page1.items).toHaveLength(2);
    expect(page3.items).toHaveLength(1);
  });

  it('searches names case-insensitively on the server', async () => {
    const res = await api('GET', `/api/inventory/items?search=${tag.toLowerCase()}%20OK`);
    expect(res.body.total).toBe(3);
  });

  it('paginates the full catalog with a stable total', async () => {
    const all = (await api('GET', '/api/inventory/items?limit=200')).body;
    const page = (await api('GET', '/api/inventory/items?limit=3&offset=3')).body;
    expect(page.total).toBe(all.total);
    expect(page.items.map((i: any) => i.id)).toEqual(all.items.slice(3, 6).map((i: any) => i.id));
    expect(page.items.map((i: any) => i.currentStock)).toEqual(all.items.slice(3, 6).map((i: any) => i.currentStock));
  });
});
