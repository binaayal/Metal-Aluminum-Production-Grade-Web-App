import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requirePermission, type Role } from '../../lib/permissions.js';
import { NotFoundError } from '../../lib/errors.js';
import { businessDate, santimAmount } from '../../lib/money.js';
import { parsePagination } from '../../lib/pagination.js';
import * as purchasing from './service.js';

// Stock quantities are stored with 4 decimals (Decimal(12,4))
const quantity = z
  .number()
  .positive('Quantity must be more than zero')
  .max(99_999_999, 'Quantity is too large')
  .refine((q) => Math.round(q * 10000) / 10000 === q, 'Use at most 4 decimal places');

const Line = z.object({
  itemId: z.string().uuid(),
  quantity,
  unitPrice: santimAmount.or(z.literal(0)), // santim, excluding VAT
  notes: z.string().max(1000).optional(),
});

const CreateBody = z.object({
  supplierId: z.string().uuid(),
  categoryId: z.string().uuid(),
  subcategoryId: z.string().uuid(),
  orderDate: businessDate.optional(), // default today
  expectedDate: businessDate.optional(),
  vatRateBp: z.number().int().min(0).max(10000).optional(), // default 15%
  notes: z.string().max(4000).optional(),
  lines: z.array(Line).min(1, 'Add at least one line').max(100),
});
const UpdateBody = CreateBody.partial().extend({
  expectedDate: businessDate.nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
  version: z.number().int(),
});
const ReasonBody = z.object({ reason: z.string().trim().min(3, 'Say why').max(1000) });
const ReceiveBody = z.object({
  receivedOn: businessDate.optional(), // default today
  deliveredBy: z.string().max(120).optional(),
  deliveryNote: z.string().max(120).optional(), // the supplier's delivery note number
  notes: z.string().max(2000).optional(),
  lines: z.array(z.object({ purchaseOrderLineId: z.string().uuid(), quantity })).min(1, 'Enter what arrived').max(100),
  idempotencyKey: z.string().min(8).max(64),
});

const BillBody = z.object({
  amount: santimAmount.optional(), // default: received but not yet billed, incl. VAT
  billDate: businessDate.optional(), // default today
  dueDate: businessDate,
  reference: z.string().max(120).optional(), // the supplier's invoice number
  idempotencyKey: z.string().min(8).max(64),
});

const ListQuery = z.object({
  status: z.enum(['draft', 'sent', 'partially_received', 'received', 'closed', 'cancelled', 'open']).optional(),
  supplierId: z.string().uuid().optional(),
});

const idOf = (params: unknown) => {
  const parsed = z.string().uuid().safeParse((params as { id?: string }).id);
  if (!parsed.success) throw new NotFoundError('Purchase order');
  return parsed.data;
};

export async function registerPurchasingRoutes(app: FastifyInstance): Promise<void> {
  // Everyone signed in can see orders; the owner places and manages them
  app.get('/api/purchasing/orders', async (request) => {
    const query = ListQuery.parse(request.query);
    return purchasing.listPurchaseOrders({ ...query, ...parsePagination(request.query as Record<string, string>) });
  });

  app.get('/api/purchasing/orders/:id', async (request) => purchasing.getPurchaseOrder(idOf(request.params)));

  app.post('/api/purchasing/orders', async (request, reply) => {
    requirePermission(request, 'manageOperations');
    return reply.code(201).send(await purchasing.createPurchaseOrder(CreateBody.parse(request.body), { id: request.session.userId! }));
  });

  app.patch('/api/purchasing/orders/:id', async (request) => {
    requirePermission(request, 'manageOperations');
    return purchasing.updatePurchaseOrder(idOf(request.params), UpdateBody.parse(request.body));
  });

  // Goods received: owner or staff (the storekeeper at the gate)
  app.post('/api/purchasing/orders/:id/receipts', async (request, reply) => {
    requirePermission(request, 'logProduction');
    const result = await purchasing.receiveGoods(idOf(request.params), ReceiveBody.parse(request.body), { id: request.session.userId! });
    return reply.code(result.replayed ? 200 : 201).send(result.order);
  });

  // Bill from the order: owner, finance (the bill is an ordinary Finance bill)
  app.post('/api/purchasing/orders/:id/bills', async (request, reply) => {
    requirePermission(request, 'addMoney');
    const { record, replayed } = await purchasing.billFromOrder(idOf(request.params), BillBody.parse(request.body), {
      id: request.session.userId!,
      role: request.session.userRole as Role,
    });
    return reply.code(replayed ? 200 : 201).send(record);
  });

  app.post('/api/purchasing/orders/:id/send', async (request) => {
    requirePermission(request, 'manageOperations');
    return purchasing.sendPurchaseOrder(idOf(request.params), { id: request.session.userId! });
  });

  app.post('/api/purchasing/orders/:id/cancel', async (request) => {
    requirePermission(request, 'manageOperations');
    return purchasing.cancelPurchaseOrder(idOf(request.params), ReasonBody.parse(request.body).reason, { id: request.session.userId! });
  });

  app.post('/api/purchasing/orders/:id/close', async (request) => {
    requirePermission(request, 'manageOperations');
    return purchasing.closePurchaseOrder(idOf(request.params), ReasonBody.parse(request.body).reason, { id: request.session.userId! });
  });
}
