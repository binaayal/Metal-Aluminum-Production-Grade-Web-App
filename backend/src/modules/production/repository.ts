import prisma, { Prisma } from '../../lib/prisma.js';
import type { JobStatus } from '@prisma/client';
import type { JobResponse, ProductionRunResponse } from './types.js';

type TxClient = Prisma.TransactionClient;

// Map Prisma JobStatus enum to display strings
const statusDisplayMap: Record<string, string> = {
  'Pending': 'Pending',
  'InProgress': 'In Progress',
  'OnHold': 'On Hold',
  'Completed': 'Completed',
  'Cancelled': 'Cancelled',
};

// Map display strings back to Prisma enum
const statusToEnum: Record<string, JobStatus> = {
  'Pending': 'Pending',
  'In Progress': 'InProgress',
  'On Hold': 'OnHold',
  'Completed': 'Completed',
  'Cancelled': 'Cancelled',
};

function formatJobStatus(status: JobStatus): string {
  return statusDisplayMap[status] || status;
}

export function parseJobStatus(status: string): JobStatus {
  return statusToEnum[status] || (status as JobStatus);
}

async function computeProducedQuantity(jobId: string, tx?: TxClient): Promise<number> {
  const client = tx || prisma;
  const result = await client.productionRun.aggregate({
    where: { jobId },
    _sum: { quantityProduced: true },
  });
  return result._sum.quantityProduced || 0;
}

async function toJobResponse(
  job: any,
  includeRuns = false,
  tx?: TxClient
): Promise<JobResponse> {
  const producedQuantity = await computeProducedQuantity(job.id, tx);
  return buildJobResponse(job, producedQuantity, includeRuns);
}

/**
 * Produced quantity for many jobs in one grouped query (avoids N+1 aggregates).
 */
async function computeProducedQuantityByJob(jobIds: string[]): Promise<Map<string, number>> {
  if (jobIds.length === 0) return new Map();
  const rows = await prisma.productionRun.groupBy({
    by: ['jobId'],
    where: { jobId: { in: jobIds } },
    _sum: { quantityProduced: true },
  });
  return new Map(rows.map((row) => [row.jobId, row._sum.quantityProduced || 0]));
}

function buildJobResponse(job: any, producedQuantity: number, includeRuns = false): JobResponse {
  const response: JobResponse = {
    id: job.id,
    description: job.description,
    targetQuantity: job.targetQuantity,
    producedQuantity,
    status: formatJobStatus(job.status),
    version: job.version,
    targetCompletionDate: job.targetCompletionDate instanceof Date
      ? job.targetCompletionDate.toISOString().split('T')[0]
      : job.targetCompletionDate,
    orderId: job.orderId || null,
    customerName: job.order?.customer?.name || null,
    finishedGoodId: job.finishedGoodId || null,
    finishedGoodName: job.finishedGood?.name || null,
    recipeId: job.recipeId || null,
    recipeVersion: job.recipe?.version ?? null,
    createdBy: job.createdBy,
    createdByName: job.creator?.name || '',
    completedAt: job.completedAt ? job.completedAt.toISOString() : null,
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
  };

  if (includeRuns && job.statusEvents) {
    response.statusHistory = job.statusEvents.map((e: any) => ({
      fromStatus: e.fromStatus ? formatJobStatus(e.fromStatus) : null,
      toStatus: formatJobStatus(e.toStatus),
      changedBy: e.changedBy,
      changedByName: e.changer?.name ?? null,
      changedAt: e.changedAt ? e.changedAt.toISOString() : null,
    }));
  }

  if (includeRuns && job.productionRuns) {
    response.productionRuns = job.productionRuns.map((run: any) => ({
      id: run.id,
      jobId: run.jobId,
      loggedBy: run.loggedBy,
      loggedByName: run.logger?.name || '',
      quantityProduced: run.quantityProduced,
      quantityRejected: run.quantityRejected ?? 0,
      runDate: run.runDate.toISOString(),
      materialsConsumed: (run.materials || []).map((mat: any) => ({
        id: mat.id,
        productionRunId: mat.productionRunId,
        itemId: mat.itemId,
        itemName: mat.item?.name || '',
        unitOfMeasure: mat.item?.unitOfMeasure || '',
        quantityConsumed: Number(mat.quantityConsumed),
        plannedQuantity: mat.plannedQuantity === null || mat.plannedQuantity === undefined ? null : Number(mat.plannedQuantity),
      })),
    }));
  }

  return response;
}

const jobIncludeBase = {
  creator: { select: { name: true } },
  order: { include: { customer: { select: { name: true } } } },
  finishedGood: { select: { name: true } },
  recipe: { select: { version: true } },
};

const jobIncludeDetail = {
  ...jobIncludeBase,
  statusEvents: {
    include: { changer: { select: { name: true } } },
    // Reconstructed events have no time; they postdate every recorded one, so sort last
    orderBy: { changedAt: { sort: 'asc' as const, nulls: 'last' as const } },
  },
  productionRuns: {
    include: {
      logger: { select: { name: true } },
      materials: {
        include: {
          item: { select: { name: true, unitOfMeasure: true } },
        },
      },
    },
    orderBy: { runDate: 'desc' as const },
  },
};

export async function findAllJobs(params: {
  status?: string;
  orderId?: string;
  search?: string;
  from?: string;
  to?: string;
  limit: number;
  offset: number;
}): Promise<{ items: JobResponse[]; total: number }> {
  const where: Prisma.JobWhereInput = {};

  if (params.status) {
    where.status = parseJobStatus(params.status);
  }
  if (params.orderId) {
    where.orderId = params.orderId;
  }
  if (params.search) {
    const contains = { contains: params.search, mode: 'insensitive' as const };
    where.OR = [
      { description: contains },
      { order: { customer: { name: contains } } },
      { finishedGood: { name: contains } },
    ];
  }
  if (params.from || params.to) {
    where.createdAt = {};
    if (params.from) where.createdAt.gte = new Date(params.from);
    if (params.to) where.createdAt.lte = new Date(params.to);
  }

  const [jobs, total] = await Promise.all([
    prisma.job.findMany({
      where,
      include: jobIncludeBase,
      orderBy: { createdAt: 'desc' },
      take: params.limit,
      skip: params.offset,
    }),
    prisma.job.count({ where }),
  ]);

  const produced = await computeProducedQuantityByJob(jobs.map((job) => job.id));
  const items = jobs.map((job) => buildJobResponse(job, produced.get(job.id) || 0));
  return { items, total };
}

export async function findJobById(id: string): Promise<JobResponse | null> {
  const job = await prisma.job.findUnique({
    where: { id },
    include: jobIncludeDetail,
  });

  if (!job) return null;
  return toJobResponse(job, true);
}

export async function createJob(data: {
  description: string;
  targetQuantity: number;
  orderId?: string | null;
  finishedGoodId?: string | null;
  recipeId?: string | null;
  targetCompletionDate: string;
  createdBy: string;
}): Promise<JobResponse> {
  const job = await prisma.job.create({
    data: {
      description: data.description,
      targetQuantity: data.targetQuantity,
      status: 'Pending',
      orderId: data.orderId || null,
      finishedGoodId: data.finishedGoodId || null,
      recipeId: data.recipeId || null,
      targetCompletionDate: new Date(data.targetCompletionDate),
      createdBy: data.createdBy,
      statusEvents: { create: { toStatus: 'Pending', changedBy: data.createdBy } },
    },
    include: jobIncludeBase,
  });

  return toJobResponse(job);
}

/**
 * Update job with optimistic locking (NFR-4.1).
 * Returns null if version conflict (0 rows affected). A status change is
 * logged to job_status_events in the same transaction (NFR-2.3).
 */
export async function updateJob(
  id: string,
  data: { status?: string; description?: string; targetCompletionDate?: string },
  expectedVersion: number,
  actorId: string
): Promise<JobResponse | null> {
  const updateData: Prisma.JobUpdateInput = {
    version: { increment: 1 },
  };

  if (data.status) {
    updateData.status = parseJobStatus(data.status);
  }
  if (data.description) {
    updateData.description = data.description;
  }
  if (data.targetCompletionDate) {
    updateData.targetCompletionDate = new Date(data.targetCompletionDate);
  }

  return prisma.$transaction(async (tx) => {
    // The version check below guarantees this is the state being replaced
    const before = await tx.job.findUnique({ where: { id }, select: { status: true, version: true } });
    if (!before || before.version !== expectedVersion) return null;

    const result = await tx.job.updateMany({ where: { id, version: expectedVersion }, data: updateData as Prisma.JobUpdateManyMutationInput });
    if (result.count === 0) return null;

    if (updateData.status && updateData.status !== before.status) {
      await recordStatusEvent(tx, id, before.status, updateData.status as JobStatus, actorId);
      // completedAt marks the real moment of completion; leaving Completed clears it
      if (updateData.status === 'Completed' || before.status === 'Completed') {
        await tx.job.update({
          where: { id },
          data: { completedAt: updateData.status === 'Completed' ? new Date() : null },
        });
      }
    }

    const job = await tx.job.findUniqueOrThrow({ where: { id }, include: jobIncludeBase });
    return toJobResponse(job, false, tx);
  });
}

export async function recordStatusEvent(
  tx: TxClient,
  jobId: string,
  fromStatus: JobStatus,
  toStatus: JobStatus,
  changedBy: string
): Promise<void> {
  await tx.jobStatusEvent.create({ data: { jobId, fromStatus, toStatus, changedBy } });
}

/**
 * Create a production run and its materials inside a transaction.
 * Returns the run data; the service layer handles inventory movements.
 */
export async function createProductionRun(
  tx: TxClient,
  data: {
    jobId: string;
    loggedBy: string;
    quantityProduced: number;
    quantityRejected: number;
    materialsConsumed: Array<{ itemId: string; quantity: number; plannedQuantity: number | null; unitCost: string | null; cost: number | null; costSource: string | null }>;
  }
): Promise<ProductionRunResponse> {
  // Create the production run
  const run = await tx.productionRun.create({
    data: {
      jobId: data.jobId,
      loggedBy: data.loggedBy,
      quantityProduced: data.quantityProduced,
      quantityRejected: data.quantityRejected,
    },
    include: {
      logger: { select: { name: true } },
    },
  });

  // Bulk create materials
  const materials = [];
  for (const mat of data.materialsConsumed) {
    const created = await tx.productionRunMaterial.create({
      data: {
        productionRunId: run.id,
        itemId: mat.itemId,
        quantityConsumed: mat.quantity,
        plannedQuantity: mat.plannedQuantity === null ? null : new Prisma.Decimal(mat.plannedQuantity.toFixed(4)),
        // Cost as it stands now; later price changes never rewrite it
        unitCost: mat.unitCost === null ? null : new Prisma.Decimal(mat.unitCost),
        cost: mat.cost === null ? null : BigInt(mat.cost),
        costSource: mat.costSource,
      },
      include: {
        item: { select: { name: true, unitOfMeasure: true } },
      },
    });
    materials.push(created);
  }

  return {
    id: run.id,
    jobId: run.jobId,
    loggedBy: run.loggedBy,
    loggedByName: run.logger.name,
    quantityProduced: run.quantityProduced,
    quantityRejected: run.quantityRejected,
    runDate: run.runDate.toISOString(),
    materialsConsumed: materials.map((mat) => ({
      id: mat.id,
      productionRunId: mat.productionRunId,
      itemId: mat.itemId,
      itemName: mat.item.name,
      unitOfMeasure: mat.item.unitOfMeasure,
      quantityConsumed: Number(mat.quantityConsumed),
      plannedQuantity: mat.plannedQuantity === null ? null : Number(mat.plannedQuantity),
    })),
  };
}

/**
 * Lock a job row for the rest of the transaction. FOR NO KEY UPDATE blocks concurrent
 * job updates without blocking production_runs inserts that reference the job.
 */
export async function lockJob(
  tx: TxClient,
  id: string
): Promise<{ id: string; status: string; finishedGoodId: string | null; recipeId: string | null } | null> {
  // status is the DB label (e.g. 'In Progress'), not the Prisma enum key
  const rows = await tx.$queryRaw<Array<{ id: string; status: string; finished_good_id: string | null; recipe_id: string | null }>>`
    SELECT id, status::text AS status, finished_good_id, recipe_id
    FROM production.jobs
    WHERE id = ${id}::uuid
    FOR NO KEY UPDATE
  `;
  if (rows.length === 0) return null;
  return { id: rows[0].id, status: rows[0].status, finishedGoodId: rows[0].finished_good_id, recipeId: rows[0].recipe_id };
}

/** Jobs not yet completed or cancelled that follow a recipe, soonest due first. */
export async function findOpenRecipeJobIds(limit: number): Promise<string[]> {
  const rows = await prisma.job.findMany({
    where: { status: { in: ['Pending', 'InProgress', 'OnHold'] }, recipeId: { not: null } },
    select: { id: true },
    orderBy: { targetCompletionDate: 'asc' },
    take: limit,
  });
  return rows.map((r) => r.id);
}
