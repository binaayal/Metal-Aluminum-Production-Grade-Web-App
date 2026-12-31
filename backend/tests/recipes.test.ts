import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createItem, prisma, resetDatabase, signedIn, startApp, uid } from './helpers.js';

let app: FastifyInstance;
let owner: Awaited<ReturnType<typeof signedIn>>;
let staff: Awaited<ReturnType<typeof signedIn>>;
let viewer: Awaited<ReturnType<typeof signedIn>>;
let sheet: { id: string };
let screws: { id: string };

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  [owner, staff, viewer] = await Promise.all([signedIn(app, 'owner'), signedIn(app, 'staff'), signedIn(app, 'viewer')]);
  sheet = await createItem(owner.api, 'raw_material', { name: `Sheet ${uid()}` });
  screws = await createItem(owner.api, 'raw_material', { name: `Screws ${uid()}` });
});
afterAll(async () => {
  await app.close();
});

const newProduct = () => createItem(owner.api, 'finished_good', { name: `Window ${uid()}` });
const save = (finishedGoodId: string, replacesVersion: number | null, lines: object[], who = owner) =>
  who.api('POST', '/api/production/recipes', { finishedGoodId, replacesVersion, lines });
const LINES = () => [
  { materialId: sheet.id, quantityPerUnit: 2.5, scrapBp: 800 }, // 2.5 kg + 8% → 2.7
  { materialId: screws.id, quantityPerUnit: 12 },
];

describe('recipes / bill of materials (Phase 2 priority 4)', () => {
  it('creates version 1 with per-unit quantities and scrap allowances', async () => {
    const product = await newProduct();
    const res = await save(product.id, null, LINES());
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ finishedGoodId: product.id, version: 1, current: true, jobsUsing: 0 });
    expect(res.body.lines.map((l: any) => [l.quantityPerUnit, l.scrapBp, l.quantityWithScrap])).toEqual([[2.5, 800, 2.7], [12, 0, 12]]);
  });

  it('saves edits as a new version and keeps the old one unchanged', async () => {
    const product = await newProduct();
    await save(product.id, null, LINES());
    const v2 = (await save(product.id, 1, [{ materialId: sheet.id, quantityPerUnit: 2.25, scrapBp: 500 }])).body;
    expect(v2).toMatchObject({ version: 2, current: true });
    const { current, history } = (await owner.api('GET', `/api/production/recipes/product/${product.id}`)).body;
    expect(current.version).toBe(2);
    expect(history.map((r: any) => [r.version, r.current])).toEqual([[2, true], [1, false]]);
    expect(history[1].lines).toHaveLength(2); // version 1 as it was
  });

  it('refuses a save based on an outdated version, including two saves racing', async () => {
    const product = await newProduct();
    await save(product.id, null, LINES());
    await save(product.id, 1, LINES());
    expect((await save(product.id, 1, LINES())).status).toBe(409); // someone else made version 2 first
    const racing = await Promise.all([save(product.id, 2, LINES()), save(product.id, 2, LINES())]);
    expect(racing.map((r) => r.status).sort()).toEqual([201, 409]);
    const fresh = await newProduct();
    const first = await Promise.all([save(fresh.id, null, LINES()), save(fresh.id, null, LINES())]);
    expect(first.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it('records the current recipe version on new jobs; later versions leave the job alone', async () => {
    const product = await newProduct();
    await save(product.id, null, LINES());
    const job = (await owner.api('POST', '/api/production/jobs', { description: 'Ten windows', targetQuantity: 10, finishedGoodId: product.id, targetCompletionDate: '2027-02-01' })).body;
    expect(job).toMatchObject({ recipeVersion: 1 });
    await save(product.id, 1, LINES());
    expect((await owner.api('GET', `/api/production/jobs/${job.id}`)).body.recipeVersion).toBe(1);
    const later = (await owner.api('POST', '/api/production/jobs', { description: 'More', targetQuantity: 5, finishedGoodId: product.id, targetCompletionDate: '2027-02-01' })).body;
    expect(later.recipeVersion).toBe(2);
    const v1 = (await owner.api('GET', `/api/production/recipes/product/${product.id}`)).body.history.find((r: any) => r.version === 1);
    expect(v1.jobsUsing).toBe(1);
    // Jobs without a product (or with no recipe) keep working as before
    const plain = (await owner.api('POST', '/api/production/jobs', { description: 'Repairs', targetQuantity: 1, targetCompletionDate: '2027-02-01' })).body;
    expect(plain.recipeVersion).toBeNull();
  });

  it('retires a recipe: new jobs get none, the history stays', async () => {
    const product = await newProduct();
    await save(product.id, null, LINES());
    expect((await owner.api('POST', `/api/production/recipes/product/${product.id}/retire`, { replacesVersion: 1 })).body.current).toBe(false);
    const job = (await owner.api('POST', '/api/production/jobs', { description: 'After retire', targetQuantity: 1, finishedGoodId: product.id, targetCompletionDate: '2027-02-01' })).body;
    expect(job.recipeVersion).toBeNull();
    const { current, history } = (await owner.api('GET', `/api/production/recipes/product/${product.id}`)).body;
    expect(current).toBeNull();
    expect(history).toHaveLength(1);
    expect((await save(product.id, null, LINES())).body.version).toBe(2); // a fresh recipe continues the numbering
  });

  it('validates the product and materials', async () => {
    const product = await newProduct();
    expect((await save(sheet.id, null, LINES())).status).toBe(400); // a raw material isn't a product
    expect((await save(product.id, null, [{ materialId: product.id, quantityPerUnit: 1 }])).status).toBe(400);
    expect((await save(product.id, null, [{ materialId: sheet.id, quantityPerUnit: 1 }, { materialId: sheet.id, quantityPerUnit: 2 }])).status).toBe(400);
    expect((await save(product.id, null, [{ materialId: sheet.id, quantityPerUnit: 1.23456 }])).status).toBe(400);
    expect((await save(product.id, null, [{ materialId: sheet.id, quantityPerUnit: 1, scrapBp: 10001 }])).status).toBe(400);
    expect((await save(product.id, null, [])).status).toBe(400);
    expect((await save(product.id, null, [{ materialId: '00000000-0000-0000-0000-000000000000', quantityPerUnit: 1 }])).status).toBe(400);
    expect((await owner.api('GET', '/api/production/recipes/product/nope')).status).toBe(404);
  });

  it('lets everyone read recipes but only the owner change them; versions are write-once', async () => {
    const product = await newProduct();
    const r = (await save(product.id, null, LINES())).body;
    expect((await viewer.api('GET', '/api/production/recipes')).body.map((x: any) => x.id)).toContain(r.id);
    expect((await save(product.id, 1, LINES(), staff)).status).toBe(403);
    expect((await staff.api('POST', `/api/production/recipes/product/${product.id}/retire`, { replacesVersion: 1 })).status).toBe(403);
    await expect(prisma.recipeLine.updateMany({ where: { recipeId: r.id }, data: { scrapBp: 0 } })).rejects.toThrow();
    await expect(prisma.recipe.update({ where: { id: r.id }, data: { notes: 'edited' } })).rejects.toThrow();
    await expect(prisma.recipe.delete({ where: { id: r.id } })).rejects.toThrow();
  });
});
