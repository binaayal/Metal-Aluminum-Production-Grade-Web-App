import prisma from '../../lib/prisma.js';
import { NotFoundError, ConflictError, ValidationError } from '../../lib/errors.js';
import * as repo from './repository.js';
import { recordMovement, getItem, reserveStock, stockHeldFor, releaseReservations } from '../inventory/index.js'; // Cross-module call through barrel
import * as orders from '../orders/index.js';
import * as recipes from './recipes.js';
import * as costing from './costs.js';
import { getStandardCosts, setStandardCost as setItemStandardCost } from '../inventory/index.js';
import { averagePurchaseCosts } from '../purchasing/index.js';
import { Prisma } from '../../lib/prisma.js';
import { scaledQuantity } from '../../lib/pricing.js';
import type { JobResponse, ProductionRunResponse } from './types.js';

// ── Public Interface (module-interfaces.md) ─────────────

export async function listJobs(params: {
  status?: string;
  orderId?: string;
  search?: string;
  from?: string;
  to?: string;
  limit: number;
  offset: number;
}): Promise<{ items: JobResponse[]; total: number }> {
  return repo.findAllJobs(params);
}

export async function getJob(id: string): Promise<JobResponse> {
  const job = await repo.findJobById(id);
  if (!job) {
    throw new NotFoundError('Job', id);
  }
  return withMaterialPlan(job);
}

/** Over or under the recipe by more than this share is flagged on the job. */
export const VARIANCE_FLAG = 0.1;

/** recipe quantity per unit (incl. scrap) × units, exact to 4 decimals */
const timesUnits = (perUnit: number, units: number) => Number(scaledQuantity(perUnit) * BigInt(units)) / 10000;

/**
 * Planned against actual for a job: what the recipe version it follows says for the
 * good units made so far, next to what the runs actually consumed. Rejected units
 * used material too, so they show up as over-use, which is the point.
 */
async function withMaterialPlan(job: JobResponse): Promise<JobResponse> {
  const runs = job.productionRuns ?? [];
  const rejected = runs.reduce((s, r) => s + r.quantityRejected, 0);
  const made = job.producedQuantity + rejected;
  const result: JobResponse = { ...job, rejectedQuantity: rejected, scrapRate: made > 0 ? rejected / made : null, materialPlan: null };
  if (!job.recipeId) return result;
  const recipe = await recipes.findRecipe(prisma, job.recipeId);
  if (!recipe) return result;
  result.recipeLines = recipe.lines.map((l) => ({ materialId: l.materialId, materialName: l.materialName, unitOfMeasure: l.unitOfMeasure, quantityWithScrap: l.quantityWithScrap }));

  // Actual use per material, exact
  const actual = new Map<string, { name: string; unit: string; scaled: bigint }>();
  for (const run of runs) {
    for (const m of run.materialsConsumed) {
      const a = actual.get(m.itemId) ?? { name: m.itemName, unit: m.unitOfMeasure, scaled: 0n };
      a.scaled += scaledQuantity(m.quantityConsumed);
      actual.set(m.itemId, a);
    }
  }
  const row = (materialId: string, name: string, unit: string, perUnit: number) => {
    const used = Number(actual.get(materialId)?.scaled ?? 0n) / 10000;
    const plannedForMade = timesUnits(perUnit, job.producedQuantity);
    const variance = Number(scaledQuantity(used) - scaledQuantity(plannedForMade)) / 10000;
    const variancePercent = plannedForMade > 0 ? Math.round((variance / plannedForMade) * 1000) / 10 : null;
    return {
      materialId,
      materialName: name,
      unitOfMeasure: unit,
      plannedPerUnit: perUnit,
      plannedForTarget: timesUnits(perUnit, job.targetQuantity),
      plannedForMade,
      actual: used,
      variance,
      variancePercent,
      flagged: variancePercent === null ? used > 0 : Math.abs(variance) > plannedForMade * VARIANCE_FLAG,
    };
  };
  const planned = recipe.lines.map((l) => row(l.materialId, l.materialName, l.unitOfMeasure, l.quantityWithScrap));
  // Materials used that the recipe doesn't list
  const extra = [...actual.entries()].filter(([id]) => !recipe.lines.some((l) => l.materialId === id)).map(([id, a]) => row(id, a.name, a.unit, 0));
  result.materialPlan = [...planned, ...extra];
  return result;
}

/**
 * ProductionService.createJob
 */
export async function createJob(data: {
  description: string;
  targetQuantity: number;
  orderId?: string | null;
  finishedGoodId?: string | null;
  targetCompletionDate: string;
  createdBy: string;
}): Promise<JobResponse> {
  // The job follows the product's recipe as it is now; later versions don't change it
  const recipeId = data.finishedGoodId ? await currentRecipeId(data.finishedGoodId) : null;
  return repo.createJob({ ...data, recipeId });
}

/**
 * Update job status/description with optimistic locking (NFR-4.1).
 * Returns 409 Conflict if version mismatch.
 */
export async function updateJob(
  id: string,
  data: { status?: string; description?: string; targetCompletionDate?: string; version: number },
  actorId: string
): Promise<JobResponse> {
  // Verify job exists
  const existing = await repo.findJobById(id);
  if (!existing) {
    throw new NotFoundError('Job', id);
  }

  const { version, ...updateData } = data;
  const result = await repo.updateJob(id, updateData, version, actorId);

  if (!result) {
    throw new ConflictError(
      'This job was modified by another user. Please refresh and try again.'
    );
  }

  // A finished job no longer needs the materials held for it
  if ((data.status === 'Completed' || data.status === 'Cancelled') && existing.status !== data.status) {
    await prisma.$transaction((tx) => releaseReservations(tx, { jobId: id }, actorId, `Job ${data.status!.toLowerCase()}`));
  }

  return result;
}

/**
 * ProductionService.logProductionRun — THE transactional endpoint.
 *
 * From architecture-design §3: opens a Prisma transaction, creates the
 * production run + materials, then calls InventoryService.recordMovement()
 * for each consumed material and for finished goods receipt — all inside
 * the same transaction.
 */
export async function logProductionRun(
  jobId: string,
  data: {
    quantityProduced: number;
    quantityRejected?: number;
    materialsConsumed: Array<{ itemId: string; quantity: number }>;
  },
  loggedBy: string
): Promise<ProductionRunResponse> {
  const ids = data.materialsConsumed.map((m) => m.itemId);
  if (new Set(ids).size !== ids.length) {
    throw new ValidationError('List each material once per run.', { materialsConsumed: 'Duplicate material' });
  }
  // Unit costs are read before the transaction: they come from other modules on their
  // own connections, and holding a transaction connection while waiting for another
  // one can exhaust the pool when many runs are logged at once
  const costs = await costing.unitCosts(ids);
  // The order this job makes goods for (read outside the transaction, on its own connection)
  const orderLines = await orderLinesForJob(jobId);

  // Execute everything inside a single transaction
  const result = await prisma.$transaction(async (tx) => {
    // Lock the job row so a concurrent status change can't interleave with this run
    const job = await repo.lockJob(tx, jobId);
    if (!job) {
      throw new NotFoundError('Job', jobId);
    }

    if (job.status === 'Completed' || job.status === 'Cancelled') {
      throw new ValidationError(
        `Cannot log a production run against a ${job.status === 'Completed' ? 'Completed' : 'Cancelled'} job.`
      );
    }

    // 1. Create production run + materials, each with what the job's recipe planned for
    //    this run's good units (null when the job has no recipe; 0 when not in it)
    const recipe = job.recipeId ? await recipes.findRecipe(tx, job.recipeId) : null;
    const plannedFor = (itemId: string) => {
      if (!recipe) return null;
      const line = recipe.lines.find((l) => l.materialId === itemId);
      return line ? timesUnits(line.quantityWithScrap, data.quantityProduced) : 0;
    };
    const run = await repo.createProductionRun(tx, {
      jobId,
      loggedBy,
      quantityProduced: data.quantityProduced,
      quantityRejected: data.quantityRejected ?? 0,
      materialsConsumed: data.materialsConsumed.map((m) => {
        const c = costs.get(m.itemId);
        return {
          ...m,
          plannedQuantity: plannedFor(m.itemId),
          unitCost: c?.unitCost ?? null,
          cost: c ? costing.lineCost(m.quantity, c.unitCost) : null, // not costed rather than guessed
          costSource: c?.source ?? null,
        };
      }),
    });

    // 2. For each material consumed: call InventoryService.recordMovement
    //    with negative quantity (consumption) — INSIDE the transaction.
    //    Sorted by itemId so concurrent runs lock inventory rows in the same order.
    const materials = [...data.materialsConsumed].sort((x, y) => x.itemId.localeCompare(y.itemId));
    for (const mat of materials) {
      await recordMovement(
        mat.itemId,
        'consumption',
        -Math.abs(mat.quantity), // Ensure negative for consumption
        'production_run',
        run.id,
        loggedBy,
        undefined,
        tx, // Pass transaction client
        { jobId } // materials reserved for this job can be used (and are used up)
      );
    }

    // 3. If quantityProduced > 0 AND the job has a finished good,
    //    record a receipt movement for the finished good
    if (data.quantityProduced > 0 && job.finishedGoodId) {
      await recordMovement(
        job.finishedGoodId,
        'receipt',
        data.quantityProduced, // Positive for receipt
        'production_run',
        run.id,
        loggedBy,
        undefined,
        tx // Pass transaction client
      );
      // Good units made for a customer order are held for that order straight away
      if (orderLines.length > 0) await reserveForOrder(tx, job.finishedGoodId, data.quantityProduced, orderLines, loggedBy);
    }

    // 4. Auto-transition job to 'In Progress' if still 'Pending'.
    //    Bump version so clients holding the old version get a 409 (NFR-4.1).
    if (job.status === 'Pending') {
      await tx.job.update({
        where: { id: jobId },
        data: { status: 'InProgress', version: { increment: 1 } },
      });
      await repo.recordStatusEvent(tx, jobId, 'Pending', 'InProgress', loggedBy);
    }

    return run;
  });

  return result;
}

/**
 * ProductionService.getJobStatus — read-only, for Orders module.
 */
export async function getJobStatus(jobId: string): Promise<{
  status: string;
  quantityProduced: number;
  targetQuantity: number;
} | null> {
  const job = await repo.findJobById(jobId);
  if (!job) return null;
  return {
    status: job.status,
    quantityProduced: job.producedQuantity,
    targetQuantity: job.targetQuantity,
  };
}

// ── Recipes (bill of materials) ─────────────────────────

export const listCurrentRecipes = () => recipes.findCurrentRecipes();

/** The product's current recipe and every earlier version, newest first. */
export async function getProductRecipes(finishedGoodId: string) {
  const all = await recipes.findRecipesForProduct(finishedGoodId);
  return { current: all.find((r) => r.current) ?? null, history: all };
}

/**
 * Save a recipe: always a new version. The current one (if any) is superseded in the
 * same transaction. `replacesVersion` is the version the editor started from (null for
 * a first recipe), so two people editing at once can't silently overwrite each other.
 */
export async function saveRecipe(
  data: { finishedGoodId: string; replacesVersion: number | null; notes?: string; lines: Array<{ materialId: string; quantityPerUnit: number; scrapBp?: number }> },
  actorId: string
) {
  const product = await getItem(data.finishedGoodId).catch(() => null);
  if (!product) throw new ValidationError('Product not found.', { finishedGoodId: 'Unknown item' });
  if (product.itemType !== 'finished_good') throw new ValidationError('Recipes are for finished products.', { finishedGoodId: 'Not a finished good' });
  const ids = data.lines.map((l) => l.materialId);
  if (new Set(ids).size !== ids.length) throw new ValidationError('Each material can appear once in a recipe.', { lines: 'Duplicate material' });
  if (ids.includes(data.finishedGoodId)) throw new ValidationError("A product can't be made from itself.", { lines: 'Product used as a material' });
  for (const id of ids) {
    if (!(await getItem(id).catch(() => null))) throw new ValidationError('A material was not found.', { lines: 'Unknown item' });
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const current = await recipes.lockCurrentRecipe(tx, data.finishedGoodId);
      if ((current?.version ?? null) !== data.replacesVersion) {
        throw new ConflictError('The recipe was changed by someone else. Reload it and try again.');
      }
      if (current) await recipes.supersede(tx, current.id);
      const created = await recipes.createRecipe(tx, {
        finishedGoodId: data.finishedGoodId,
        version: (await recipes.latestVersion(tx, data.finishedGoodId)) + 1,
        notes: data.notes?.trim() || null,
        createdBy: actorId,
        lines: data.lines.map((l) => ({ ...l, scrapBp: l.scrapBp ?? 0 })),
      });
      return (await recipes.findRecipe(tx, created.id))!;
    });
  } catch (err) {
    // Two saves racing: the unique (product, version) / one-current indexes stop the second
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new ConflictError('The recipe was changed by someone else. Reload it and try again.');
    }
    throw err;
  }
}

/** Stop using a recipe: new jobs for the product get none. Its versions stay on record. */
export async function retireRecipe(finishedGoodId: string, replacesVersion: number) {
  return prisma.$transaction(async (tx) => {
    const current = await recipes.lockCurrentRecipe(tx, finishedGoodId);
    if (!current) throw new NotFoundError('Recipe');
    if (current.version !== replacesVersion) throw new ConflictError('The recipe was changed by someone else. Reload it and try again.');
    await recipes.supersede(tx, current.id);
    return (await recipes.findRecipe(tx, current.id))!;
  });
}

/** The recipe version a new job for this product should follow, if any. */
export async function currentRecipeId(finishedGoodId: string): Promise<string | null> {
  return (await recipes.findCurrentRecipeRow(prisma, finishedGoodId))?.id ?? null;
}

// ── Costing (owner and finance see costs; enforced in routes) ──

/** A job's material cost, cost per good unit, and the share that went into rejected units. */
export async function getJobCosts(jobId: string) {
  const job = await getJob(jobId);
  const c = await costing.jobCosts(jobId);
  const rejected = job.rejectedQuantity ?? 0;
  const made = job.producedQuantity + rejected;
  return {
    jobId,
    ...c,
    fullyCosted: c.uncostedLines === 0,
    goodUnits: job.producedQuantity,
    rejectedUnits: rejected,
    costPerGoodUnit: job.producedQuantity > 0 ? Math.round(c.materialCost / job.producedQuantity) : null,
    rejectedCost: made > 0 ? Math.round((c.materialCost * rejected) / made) : 0, // material that went into scrapped units
  };
}

export const materialCostByOrder = (orderIds: string[]) => costing.materialCostByOrder(orderIds);

/** What a material costs now, and where that comes from. */
export async function getItemCost(itemId: string) {
  await getItem(itemId);
  const [costs, standard, bought] = await Promise.all([
    costing.unitCosts([itemId]),
    getStandardCosts([itemId]),
    averagePurchaseCosts([itemId]),
  ]);
  const current = costs.get(itemId);
  return {
    itemId,
    unitCost: current ? Number(current.unitCost) : null, // santim per unit
    source: current?.source ?? null,
    averagePurchaseCost: bought.has(itemId) ? Number(bought.get(itemId)!.unitCost) : null,
    purchasedQuantity: bought.has(itemId) ? Number(bought.get(itemId)!.quantity) : 0,
    standardCost: standard.get(itemId) ?? null,
  };
}

export async function setStandardCost(itemId: string, standardCost: number | null) {
  await setItemStandardCost(itemId, standardCost);
  return getItemCost(itemId);
}

// ── Reservations for production (order to production) ──

type OrderLineNeed = { orderId: string; orderLineItemId: string; finishedGoodId: string; quantity: number };

/** The customer order lines a job makes goods for (same product), if it is linked to one. */
async function orderLinesForJob(jobId: string): Promise<OrderLineNeed[]> {
  const job = await repo.findJobById(jobId);
  if (!job?.orderId || !job.finishedGoodId) return [];
  const order = await orders.getOrder(job.orderId).catch(() => null);
  if (!order || order.status === 'Fulfilled' || order.status === 'Cancelled') return [];
  return order.lineItems
    .filter((l) => l.finishedGoodId === job.finishedGoodId)
    .map((l) => ({ orderId: order.id, orderLineItemId: l.id, finishedGoodId: l.finishedGoodId, quantity: l.quantity }));
}

/** Hold newly made goods for the order lines still short, in line order. */
async function reserveForOrder(tx: Prisma.TransactionClient, itemId: string, made: number, lines: OrderLineNeed[], actorId: string) {
  const held = await stockHeldFor({ orderId: lines[0].orderId }, tx);
  let left = made;
  for (const line of lines) {
    const need = line.quantity - (held.get(line.orderLineItemId) ?? 0);
    const take = Math.min(left, need);
    if (take <= 0) continue;
    left -= await reserveStock(tx, { itemId, quantity: take, target: { orderId: line.orderId, orderLineItemId: line.orderLineItemId }, createdBy: actorId, upTo: true });
    if (left <= 0) break;
  }
}

/**
 * Hold the recipe's materials for the units this job still has to make (scrap allowance
 * included), as far as stock allows. Returns, per material, what it needs, holds and lacks.
 */
export async function reserveJobMaterials(jobId: string, actorId: string) {
  const job = await getJob(jobId);
  if (!job.recipeLines?.length) throw new ValidationError('This job has no recipe, so there is nothing to reserve. Add a recipe for the product first.');
  if (job.status === 'Completed' || job.status === 'Cancelled') throw new ConflictError(`This job is ${job.status.toLowerCase()}.`);
  const remaining = Math.max(0, job.targetQuantity - job.producedQuantity);
  await prisma.$transaction(async (tx) => {
    const held = await stockHeldFor({ jobId }, tx);
    // Sorted, so concurrent reservations lock items in the same order
    for (const line of [...job.recipeLines!].sort((a, b) => a.materialId.localeCompare(b.materialId))) {
      const want = timesUnits(line.quantityWithScrap, remaining) - (held.get(line.materialId) ?? 0);
      if (want > 0) await reserveStock(tx, { itemId: line.materialId, quantity: Math.round(want * 10000) / 10000, target: { jobId }, createdBy: actorId, upTo: true });
    }
  });
  return jobMaterialStatus(jobId);
}

/** Per recipe material: needed for the units still to make, held for the job, and short. */
export async function jobMaterialStatus(jobId: string) {
  const job = await getJob(jobId);
  const remaining = Math.max(0, job.targetQuantity - job.producedQuantity);
  const held = await stockHeldFor({ jobId });
  const materials = (job.recipeLines ?? []).map((l) => {
    const needed = timesUnits(l.quantityWithScrap, remaining);
    const h = held.get(l.materialId) ?? 0;
    return { materialId: l.materialId, materialName: l.materialName, unitOfMeasure: l.unitOfMeasure, needed, held: h, short: Math.max(0, Math.round((needed - h) * 10000) / 10000) };
  });
  return { jobId, remainingUnits: remaining, materials, fullyReserved: materials.every((m) => m.short === 0) };
}

/** Jobs linked to a customer order (for its stock check). */
export async function jobsForOrder(orderId: string) {
  return (await repo.findAllJobs({ orderId, limit: 200, offset: 0 })).items;
}

/** Open jobs that follow a recipe but don't yet hold all the materials they still need. */
export async function jobsShortOfMaterials(limit = 50) {
  const open = await repo.findOpenRecipeJobIds(limit);
  const statuses = await Promise.all(open.map((id) => jobMaterialStatus(id)));
  const jobs = await Promise.all(open.map((id) => repo.findJobById(id)));
  return statuses
    .map((s, i) => ({ jobId: s.jobId, description: jobs[i]?.description ?? '', targetCompletionDate: jobs[i]?.targetCompletionDate ?? null, short: s.materials.filter((m) => m.short > 0) }))
    .filter((j) => j.short.length > 0);
}
