// Material costing — part of the production module. Unit costs come from Purchasing
// (weighted average purchase price, excl. VAT) or, failing that, the item's standard
// cost in Inventory; both read through their barrels.
import prisma from '../../lib/prisma.js';
import { scaledQuantity } from '../../lib/pricing.js';
import { getStandardCosts } from '../inventory/index.js';
import { averagePurchaseCosts } from '../purchasing/index.js';

export type CostSource = 'purchases' | 'standard';

/** Unit cost per item in santim (4 decimals, as text) and where it came from. Items with neither are left out. */
export async function unitCosts(itemIds: string[]): Promise<Map<string, { unitCost: string; source: CostSource }>> {
  const [purchases, standard] = await Promise.all([averagePurchaseCosts(itemIds), getStandardCosts(itemIds)]);
  const result = new Map<string, { unitCost: string; source: CostSource }>();
  for (const id of itemIds) {
    const bought = purchases.get(id);
    if (bought) result.set(id, { unitCost: bought.unitCost, source: 'purchases' });
    else if (standard.has(id)) result.set(id, { unitCost: standard.get(id)!.toFixed(4), source: 'standard' });
  }
  return result;
}

/** quantity × unit cost (both 4 decimals) in santim, rounded half up. */
export const lineCost = (quantity: number | string, unitCost: string): number =>
  Number((scaledQuantity(quantity) * scaledQuantity(unitCost) + 50_000_000n) / 100_000_000n);

/** Material cost of one job, from the cost recorded on each run line when it was logged. */
export async function jobCosts(jobId: string) {
  const lines = await prisma.productionRunMaterial.findMany({
    where: { productionRun: { jobId } },
    include: { item: { select: { name: true, unitOfMeasure: true } } },
  });
  const byMaterial = new Map<string, { materialId: string; materialName: string; unitOfMeasure: string; quantity: bigint; cost: number; uncostedLines: number; sources: Set<string> }>();
  for (const l of lines) {
    const m = byMaterial.get(l.itemId) ?? { materialId: l.itemId, materialName: l.item.name, unitOfMeasure: l.item.unitOfMeasure, quantity: 0n, cost: 0, uncostedLines: 0, sources: new Set<string>() };
    m.quantity += scaledQuantity(l.quantityConsumed.toString());
    if (l.cost === null) m.uncostedLines++;
    else {
      m.cost += Number(l.cost);
      m.sources.add(l.costSource!);
    }
    byMaterial.set(l.itemId, m);
  }
  const materials = [...byMaterial.values()].map((m) => ({
    materialId: m.materialId,
    materialName: m.materialName,
    unitOfMeasure: m.unitOfMeasure,
    quantity: Number(m.quantity) / 10000,
    cost: m.cost,
    uncostedLines: m.uncostedLines,
    sources: [...m.sources] as CostSource[],
  }));
  return {
    materialCost: materials.reduce((s, m) => s + m.cost, 0),
    uncostedLines: materials.reduce((s, m) => s + m.uncostedLines, 0),
    materials,
  };
}

/** Per customer order: material cost of its linked jobs, and how many run lines had no cost. */
export async function materialCostByOrder(orderIds: string[]) {
  if (orderIds.length === 0) return new Map<string, { materialCost: number; uncostedLines: number; jobs: number }>();
  const rows = await prisma.$queryRaw<Array<{ order_id: string; material_cost: bigint | null; uncosted: bigint; jobs: bigint }>>`
    SELECT j.order_id,
           SUM(m.cost) AS material_cost,
           COUNT(m.id) FILTER (WHERE m.id IS NOT NULL AND m.cost IS NULL) AS uncosted,
           COUNT(DISTINCT j.id) AS jobs
    FROM production.jobs j
    LEFT JOIN production.production_runs r ON r.job_id = j.id
    LEFT JOIN production.production_run_materials m ON m.production_run_id = r.id
    WHERE j.order_id = ANY(${orderIds}::uuid[])
    GROUP BY j.order_id`;
  return new Map(rows.map((r) => [r.order_id, { materialCost: Number(r.material_cost ?? 0n), uncostedLines: Number(r.uncosted), jobs: Number(r.jobs) }]));
}
