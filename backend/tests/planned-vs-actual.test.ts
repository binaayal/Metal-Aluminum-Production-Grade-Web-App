import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createItem, resetDatabase, signedIn, startApp, uid } from './helpers.js';

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof signedIn>>;
let staff: Awaited<ReturnType<typeof signedIn>>;

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  [owner, staff] = await Promise.all([signedIn(app, 'owner'), signedIn(app, 'staff')]);
});
afterAll(async () => {
  await app.close();
});

/** A product whose recipe is 2.5 kg sheet (+8% scrap → 2.7) and 12 screws per unit, and a job for 10. */
async function setup() {
  const sheet = await createItem(owner.api, 'raw_material', { name: `Sheet ${uid()}`, stock: 1000 });
  const screws = await createItem(owner.api, 'raw_material', { name: `Screws ${uid()}`, stock: 1000 });
  const paint = await createItem(owner.api, 'raw_material', { name: `Paint ${uid()}`, stock: 100 });
  const product = await createItem(owner.api, 'finished_good', { name: `Door ${uid()}` });
  await owner.api('POST', '/api/production/recipes', {
    finishedGoodId: product.id, replacesVersion: null,
    lines: [{ materialId: sheet.id, quantityPerUnit: 2.5, scrapBp: 800 }, { materialId: screws.id, quantityPerUnit: 12 }],
  });
  const job = (await owner.api('POST', '/api/production/jobs', { description: 'Ten doors', targetQuantity: 10, finishedGoodId: product.id, targetCompletionDate: '2027-02-01' })).body;
  return { sheet, screws, paint, product, job };
}
const logRun = (jobId: string, body: object, who = staff) => who.api('POST', `/api/production/jobs/${jobId}/runs`, body);
const job = async (id: string) => (await owner.api('GET', `/api/production/jobs/${id}`)).body;

describe('planned against actual use (Phase 2 priority 4)', () => {
  it('records good and rejected units; only good units go into stock', async () => {
    const { sheet, screws, product, job: j } = await setup();
    const res = await logRun(j.id, { quantityProduced: 4, quantityRejected: 1, materialsConsumed: [{ itemId: sheet.id, quantity: 13.5 }, { itemId: screws.id, quantity: 60 }] });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ quantityProduced: 4, quantityRejected: 1 });
    // Planned for this run's 4 good units: 2.7 × 4 and 12 × 4
    expect(res.body.materialsConsumed.map((m: any) => [m.quantityConsumed, m.plannedQuantity]).sort()).toEqual([[13.5, 10.8], [60, 48]].sort());
    expect((await owner.api('GET', `/api/inventory/items/${product.id}`)).body.currentStock).toBe(4);
    const d = await job(j.id);
    expect(d).toMatchObject({ producedQuantity: 4, rejectedQuantity: 1, scrapRate: 0.2 });
  });

  it('compares the plan for what was made with what was used, flagging more than 10% off', async () => {
    const { sheet, screws, paint, job: j } = await setup();
    await logRun(j.id, { quantityProduced: 4, materialsConsumed: [{ itemId: sheet.id, quantity: 11 }, { itemId: screws.id, quantity: 60 }] });
    await logRun(j.id, { quantityProduced: 1, materialsConsumed: [{ itemId: sheet.id, quantity: 2.5 }, { itemId: paint.id, quantity: 0.75 }] });
    const plan = (await job(j.id)).materialPlan;
    const bySheet = plan.find((p: any) => p.materialId === sheet.id);
    expect(bySheet).toMatchObject({ plannedPerUnit: 2.7, plannedForTarget: 27, plannedForMade: 13.5, actual: 13.5, variance: 0, variancePercent: 0, flagged: false });
    const byScrews = plan.find((p: any) => p.materialId === screws.id);
    expect(byScrews).toMatchObject({ plannedForMade: 60, actual: 60, flagged: false });
    // Paint isn't in the recipe: shown, flagged, no percentage
    expect(plan.find((p: any) => p.materialId === paint.id)).toMatchObject({ plannedPerUnit: 0, plannedForMade: 0, actual: 0.75, variancePercent: null, flagged: true });
    // Over-use beyond 10% is flagged
    await logRun(j.id, { quantityProduced: 1, materialsConsumed: [{ itemId: screws.id, quantity: 30 }] });
    const after = (await job(j.id)).materialPlan.find((p: any) => p.materialId === screws.id);
    expect(after).toMatchObject({ plannedForMade: 72, actual: 90, variance: 18, variancePercent: 25, flagged: true });
  });

  it('keeps comparing against the job\'s own recipe version after the recipe changes', async () => {
    const { sheet, product, job: j } = await setup();
    await owner.api('POST', '/api/production/recipes', { finishedGoodId: product.id, replacesVersion: 1, lines: [{ materialId: sheet.id, quantityPerUnit: 1 }] });
    await logRun(j.id, { quantityProduced: 2, materialsConsumed: [{ itemId: sheet.id, quantity: 5.4 }] });
    const d = await job(j.id);
    expect(d.recipeVersion).toBe(1);
    expect(d.materialPlan.find((p: any) => p.materialId === sheet.id)).toMatchObject({ plannedPerUnit: 2.7, plannedForMade: 5.4, actual: 5.4 });
    expect(d.recipeLines).toHaveLength(2);
  });

  it('works as before for jobs without a recipe', async () => {
    const sheet = await createItem(owner.api, 'raw_material', { stock: 10 });
    const plain = (await owner.api('POST', '/api/production/jobs', { description: 'Repair', targetQuantity: 1, targetCompletionDate: '2027-02-01' })).body;
    const res = await logRun(plain.id, { quantityProduced: 0, materialsConsumed: [{ itemId: sheet.id, quantity: 1 }] });
    expect(res.status).toBe(201);
    expect(res.body.materialsConsumed[0].plannedQuantity).toBeNull();
    const d = await job(plain.id);
    expect(d.materialPlan).toBeNull();
    expect(d.scrapRate).toBeNull();
  });

  it('refuses the same material twice in one run, and bad quantities', async () => {
    const { sheet, job: j } = await setup();
    expect((await logRun(j.id, { quantityProduced: 1, materialsConsumed: [{ itemId: sheet.id, quantity: 1 }, { itemId: sheet.id, quantity: 2 }] })).status).toBe(400);
    expect((await logRun(j.id, { quantityProduced: 1, quantityRejected: -1, materialsConsumed: [] })).status).toBe(400);
    expect((await logRun(j.id, { quantityProduced: 1, materialsConsumed: [{ itemId: sheet.id, quantity: 1.23456 }] })).status).toBe(400);
  });
});
