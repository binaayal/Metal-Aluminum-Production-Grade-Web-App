import prisma from '../../lib/prisma.js';
import { NotFoundError, ConflictError, ValidationError } from '../../lib/errors.js';
import * as repo from './repository.js';
import { recordMovement, getItem } from '../inventory/index.js'; // Cross-module call through barrel
import * as recipes from './recipes.js';
import { Prisma } from '../../lib/prisma.js';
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
  return job;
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
    materialsConsumed: Array<{ itemId: string; quantity: number }>;
  },
  loggedBy: string
): Promise<ProductionRunResponse> {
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

    // 1. Create production run + materials
    const run = await repo.createProductionRun(tx, {
      jobId,
      loggedBy,
      quantityProduced: data.quantityProduced,
      materialsConsumed: data.materialsConsumed,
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
        tx // Pass transaction client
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
