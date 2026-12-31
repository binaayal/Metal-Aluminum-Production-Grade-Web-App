// Recipes (bill of materials) — part of the production module's repository layer.
import prisma, { Prisma } from '../../lib/prisma.js';
import { scaledQuantity } from '../../lib/pricing.js';

type TxClient = Prisma.TransactionClient;

export interface RecipeLineResponse {
  materialId: string;
  materialName: string;
  unitOfMeasure: string;
  quantityPerUnit: number;
  scrapBp: number; // expected scrap allowance, basis points
  quantityWithScrap: number; // per finished unit, allowance included
}

export interface RecipeResponse {
  id: string;
  finishedGoodId: string;
  finishedGoodName: string;
  unitOfMeasure: string;
  version: number;
  current: boolean;
  notes: string | null;
  createdByName: string;
  createdAt: string;
  supersededAt: string | null;
  jobsUsing: number;
  lines: RecipeLineResponse[];
}

/** Exact 4-decimal quantity arithmetic: q × factor, rounded half up to 4 decimals. */
export function scaleQuantity(quantity: number | string, numerator: bigint, denominator: bigint): number {
  const scaled = scaledQuantity(quantity) * numerator;
  return Number((scaled + denominator / 2n) / denominator) / 10000;
}

/** Recipe quantity per unit with its scrap allowance: 2 kg at 5% → 2.1 kg. */
export const withScrap = (quantityPerUnit: number | string, scrapBp: number) => scaleQuantity(quantityPerUnit, BigInt(10000 + scrapBp), 10000n);

const recipeInclude = {
  finishedGood: { select: { name: true, unitOfMeasure: true } },
  creator: { select: { name: true } },
  lines: { include: { material: { select: { name: true, unitOfMeasure: true } } }, orderBy: [{ position: 'asc' as const }, { id: 'asc' as const }] },
  _count: { select: { jobs: true } },
} satisfies Prisma.RecipeInclude;

type RecipeRow = Prisma.RecipeGetPayload<{ include: typeof recipeInclude }>;

export function toRecipeResponse(r: RecipeRow): RecipeResponse {
  return {
    id: r.id,
    finishedGoodId: r.finishedGoodId,
    finishedGoodName: r.finishedGood.name,
    unitOfMeasure: r.finishedGood.unitOfMeasure,
    version: r.version,
    current: r.supersededAt === null,
    notes: r.notes,
    createdByName: r.creator.name,
    createdAt: r.createdAt.toISOString(),
    supersededAt: r.supersededAt?.toISOString() ?? null,
    jobsUsing: r._count.jobs,
    lines: r.lines.map((l) => ({
      materialId: l.materialId,
      materialName: l.material.name,
      unitOfMeasure: l.material.unitOfMeasure,
      quantityPerUnit: Number(l.quantityPerUnit.toString()),
      scrapBp: l.scrapBp,
      quantityWithScrap: withScrap(l.quantityPerUnit.toString(), l.scrapBp),
    })),
  };
}

export async function findCurrentRecipes(): Promise<RecipeResponse[]> {
  const rows = await prisma.recipe.findMany({ where: { supersededAt: null }, include: recipeInclude, orderBy: { finishedGood: { name: 'asc' } } });
  return rows.map(toRecipeResponse);
}

export async function findRecipesForProduct(finishedGoodId: string): Promise<RecipeResponse[]> {
  const rows = await prisma.recipe.findMany({ where: { finishedGoodId }, include: recipeInclude, orderBy: { version: 'desc' } });
  return rows.map(toRecipeResponse);
}

export async function findRecipe(client: TxClient | typeof prisma, id: string): Promise<RecipeResponse | null> {
  const row = await client.recipe.findUnique({ where: { id }, include: recipeInclude });
  return row ? toRecipeResponse(row) : null;
}

export const findCurrentRecipeRow = (client: TxClient | typeof prisma, finishedGoodId: string) =>
  client.recipe.findFirst({ where: { finishedGoodId, supersededAt: null }, select: { id: true, version: true } });

/**
 * The current version, row-locked. A second save started from the same version waits
 * here, and once the first commits it finds no current row matching: a clean conflict
 * instead of trying to supersede an already superseded version.
 */
export async function lockCurrentRecipe(tx: TxClient, finishedGoodId: string) {
  const rows = await tx.$queryRaw<Array<{ id: string; version: number }>>`
    SELECT id, version FROM production.recipes
    WHERE finished_good_id = ${finishedGoodId}::uuid AND superseded_at IS NULL
    FOR UPDATE`;
  return rows[0] ?? null;
}

export async function latestVersion(tx: TxClient, finishedGoodId: string): Promise<number> {
  const r = await tx.recipe.aggregate({ where: { finishedGoodId }, _max: { version: true } });
  return r._max.version ?? 0;
}

export const supersede = (tx: TxClient, id: string) => tx.recipe.update({ where: { id }, data: { supersededAt: new Date() } });

export const createRecipe = (
  tx: TxClient,
  data: { finishedGoodId: string; version: number; notes: string | null; createdBy: string; lines: Array<{ materialId: string; quantityPerUnit: number; scrapBp: number }> }
) =>
  tx.recipe.create({
    data: {
      finishedGoodId: data.finishedGoodId,
      version: data.version,
      notes: data.notes,
      createdBy: data.createdBy,
      lines: {
        create: data.lines.map((l, position) => ({ position, materialId: l.materialId, quantityPerUnit: new Prisma.Decimal(l.quantityPerUnit.toFixed(4)), scrapBp: l.scrapBp })),
      },
    },
  });
