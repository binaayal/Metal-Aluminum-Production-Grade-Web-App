import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { requirePermission } from '../../lib/permissions.js';
import { parsePagination } from '../../lib/pagination.js';
import { NotFoundError } from '../../lib/errors.js';
import { santimAmount } from '../../lib/money.js';
import * as productionService from './service.js';

const CreateJobBody = z.object({
  description: z.string().min(3),
  targetQuantity: z.number().int().positive(),
  orderId: z.string().uuid().nullable().optional(),
  finishedGoodId: z.string().uuid().nullable().optional(),
  targetCompletionDate: z.string().min(1),
});

const UpdateJobBody = z.object({
  status: z.enum(['Pending', 'In Progress', 'On Hold', 'Completed', 'Cancelled']).optional(),
  description: z.string().min(3).optional(),
  targetCompletionDate: z.string().optional(),
  version: z.number().int(),
});

const LogRunBody = z.object({
  quantityProduced: z.number().int().nonnegative(), // good units
  quantityRejected: z.number().int().nonnegative().optional(), // made but scrapped
  materialsConsumed: z.array(z.object({
    itemId: z.string().uuid(),
    quantity: z.number().positive().refine((q) => Math.round(q * 10000) / 10000 === q, 'Use at most 4 decimal places'),
  })),
});

const quantity = z
  .number()
  .positive('Quantity must be more than zero')
  .max(99_999_999)
  .refine((q) => Math.round(q * 10000) / 10000 === q, 'Use at most 4 decimal places');

const RecipeBody = z.object({
  finishedGoodId: z.string().uuid(),
  replacesVersion: z.number().int().positive().nullable(), // the version being edited; null for a first recipe
  notes: z.string().max(2000).optional(),
  lines: z
    .array(z.object({
      materialId: z.string().uuid(),
      quantityPerUnit: quantity, // in the material's unit, per finished unit
      scrapBp: z.number().int().min(0).max(10000).optional(), // expected scrap, basis points
    }))
    .min(1, 'Add at least one material')
    .max(100),
});
const RetireBody = z.object({ replacesVersion: z.number().int().positive() });
const StandardCostBody = z.object({ standardCost: santimAmount.or(z.literal(0)).nullable() }); // santim per unit; null clears it
const uuidOf = (params: unknown, key: string, what: string) => {
  const parsed = z.string().uuid().safeParse((params as Record<string, string>)[key]);
  if (!parsed.success) throw new NotFoundError(what);
  return parsed.data;
};
const productIdOf = (params: unknown) => {
  const parsed = z.string().uuid().safeParse((params as { finishedGoodId?: string }).finishedGoodId);
  if (!parsed.success) throw new NotFoundError('Recipe');
  return parsed.data;
};

export async function registerProductionRoutes(app: FastifyInstance): Promise<void> {
  // ── Costs: owner and finance only ──
  app.get<{ Params: { id: string } }>('/api/production/jobs/:id/costs', async (request) => {
    requirePermission(request, 'viewFinance');
    return productionService.getJobCosts(uuidOf(request.params, 'id', 'Job'));
  });

  app.get('/api/production/costs/items/:itemId', async (request) => {
    requirePermission(request, 'viewFinance');
    return productionService.getItemCost(uuidOf(request.params, 'itemId', 'Item'));
  });

  app.put('/api/production/costs/items/:itemId/standard', async (request) => {
    requirePermission(request, 'manageOperations');
    const { standardCost } = StandardCostBody.parse(request.body);
    return productionService.setStandardCost(uuidOf(request.params, 'itemId', 'Item'), standardCost);
  });

  // ── Materials held for a job ──
  app.get<{ Params: { id: string } }>('/api/production/jobs/:id/materials', async (request) =>
    productionService.jobMaterialStatus(uuidOf(request.params, 'id', 'Job'))
  );

  app.post<{ Params: { id: string } }>('/api/production/jobs/:id/reserve-materials', async (request) => {
    requirePermission(request, 'manageOperations');
    return productionService.reserveJobMaterials(uuidOf(request.params, 'id', 'Job'), request.session.userId!);
  });

  // ── Recipes: everyone signed in reads; the owner changes them ──
  app.get('/api/production/recipes', async () => productionService.listCurrentRecipes());

  app.get('/api/production/recipes/product/:finishedGoodId', async (request) => productionService.getProductRecipes(productIdOf(request.params)));

  app.post('/api/production/recipes', async (request, reply) => {
    requirePermission(request, 'manageOperations');
    return reply.code(201).send(await productionService.saveRecipe(RecipeBody.parse(request.body), request.session.userId!));
  });

  app.post('/api/production/recipes/product/:finishedGoodId/retire', async (request) => {
    requirePermission(request, 'manageOperations');
    return productionService.retireRecipe(productIdOf(request.params), RetireBody.parse(request.body).replacesVersion);
  });


  // GET /api/production/jobs
  app.get<{ Querystring: { status?: string; orderId?: string; search?: string; from?: string; to?: string; limit?: string; offset?: string } }>(
    '/api/production/jobs',
    async (request, reply) => {
      const pagination = parsePagination(request.query);
      const result = await productionService.listJobs({
        status: request.query.status,
        orderId: request.query.orderId,
        search: request.query.search?.trim() || undefined,
        from: request.query.from,
        to: request.query.to,
        ...pagination,
      });
      return reply.send(result);
    }
  );

  // POST /api/production/jobs — Owner only
  app.post('/api/production/jobs', async (request: FastifyRequest, reply: FastifyReply) => {
    requirePermission(request, 'manageOperations');
    const body = CreateJobBody.parse(request.body);
    const job = await productionService.createJob({
      ...body,
      createdBy: request.session.userId!,
    });
    return reply.code(201).send(job);
  });

  // GET /api/production/jobs/:id
  app.get<{ Params: { id: string } }>('/api/production/jobs/:id', async (request, reply) => {
    const job = await productionService.getJob(request.params.id);
    return reply.send(job);
  });

  // PATCH /api/production/jobs/:id — Owner only
  app.patch<{ Params: { id: string } }>('/api/production/jobs/:id', async (request, reply) => {
    requirePermission(request, 'manageOperations');
    const body = UpdateJobBody.parse(request.body);
    const job = await productionService.updateJob(request.params.id, body, request.session.userId!);
    return reply.send(job);
  });

  // POST /api/production/jobs/:id/runs — Owner only
  // THE transactional endpoint from architecture-design §3
  app.post<{ Params: { id: string } }>('/api/production/jobs/:id/runs', async (request, reply) => {
    requirePermission(request, 'logProduction');
    const body = LogRunBody.parse(request.body);
    const run = await productionService.logProductionRun(
      request.params.id,
      body,
      request.session.userId!
    );
    return reply.code(201).send(run);
  });
}
