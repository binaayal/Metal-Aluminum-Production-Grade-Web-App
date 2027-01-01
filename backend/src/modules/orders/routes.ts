import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { requirePermission } from '../../lib/permissions.js';
import { NotFoundError } from '../../lib/errors.js';
import { santimAmount } from '../../lib/money.js';
import { parsePagination } from '../../lib/pagination.js';
import * as orderService from './service.js';

const CreateCustomerBody = z.object({
  name: z.string().min(2),
  contactInfo: z.string().optional(),
});

export const ORDER_SOURCES = ['tiktok', 'telegram', 'facebook', 'instagram', 'phone', 'walk_in', 'referral', 'other'] as const;

const CreateOrderBody = z.object({
  customerId: z.string().uuid(),
  source: z.enum(ORDER_SOURCES).optional(), // where the order came from
  lineItems: z.array(z.object({
    finishedGoodId: z.string().uuid(),
    quantity: z.number().int().positive(),
    unitPrice: santimAmount.or(z.literal(0)).optional(), // santim, excluding VAT
    specNotes: z.string().optional(),
  })).min(1),
  requestedDeliveryDate: z.string().min(1),
  price: santimAmount.optional(), // Phase 1 single total (legacy); prefer line prices
  vatRateBp: z.number().int().min(0).max(10000).optional(), // default 15%
  depositPercent: z.number().int().min(0).max(100).optional(), // default 50%
});

const QuoteLine = z.object({
  finishedGoodId: z.string().uuid(),
  quantity: z.number().int().positive(),
  unitPrice: santimAmount.or(z.literal(0)), // santim, excluding VAT; required on quotes
  specNotes: z.string().max(1000).optional(),
});
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'v.dateFormat');
const CreateQuoteBody = z.object({
  customerId: z.string().uuid(),
  validUntil: day.optional(), // default: 14 days
  vatRateBp: z.number().int().min(0).max(10000).optional(), // default 15%
  depositPercent: z.number().int().min(0).max(100).optional(), // default 50%
  notes: z.string().max(4000).optional(),
  lines: z.array(QuoteLine).min(1, 'v.addLine').max(100),
});
const UpdateQuoteBody = CreateQuoteBody.partial().extend({ notes: z.string().max(4000).nullable().optional(), version: z.number().int() });
const AcceptQuoteBody = z.object({ requestedDeliveryDate: day });
const QuotesQuery = z.object({
  status: z.enum(['draft', 'sent', 'accepted', 'rejected', 'expired']).optional(),
  customerId: z.string().uuid().optional(),
});
const quoteId = (params: unknown) => {
  const parsed = z.string().uuid().safeParse((params as { id?: string }).id);
  if (!parsed.success) throw new NotFoundError('Quote');
  return parsed.data;
};

const DeliveryBody = z.object({
  deliveredOn: day.optional(), // default: today
  deliveredBy: z.string().trim().min(1, 'v.whoDelivered').max(120),
  receivedBy: z.string().max(120).optional(),
  note: z.string().max(2000).optional(),
  version: z.number().int(),
});

const JobForLineBody = z.object({
  orderLineItemId: z.string().uuid(),
  quantity: z.number().int().positive().optional(), // default: the line's shortfall
  targetCompletionDate: day.optional(), // default: the order's requested delivery date
});
const orderIdOf = (params: unknown) => {
  const parsed = z.string().uuid().safeParse((params as { id?: string }).id);
  if (!parsed.success) throw new NotFoundError('Order');
  return parsed.data;
};

const UpdatePricingBody = z.object({
  vatRateBp: z.number().int().min(0).max(10000).optional(),
  depositPercent: z.number().int().min(0).max(100).optional(),
  lines: z.array(z.object({ id: z.string().uuid(), unitPrice: santimAmount.or(z.literal(0)).nullable() })).optional(),
  version: z.number().int(),
});

const UpdateOrderBody = z.object({
  status: z.enum(['Received', 'In Production', 'Ready for Delivery', 'Fulfilled', 'Cancelled']).optional(),
  price: santimAmount.nullable().optional(),
  source: z.enum(ORDER_SOURCES).nullable().optional(),
  version: z.number().int(),
});

export async function registerOrderRoutes(app: FastifyInstance): Promise<void> {

  // GET /api/orders/customers
  app.get<{ Querystring: { search?: string } }>(
    '/api/orders/customers',
    async (request, reply) => {
      const customers = await orderService.listCustomers(request.query.search);
      return reply.send(customers);
    }
  );

  // POST /api/orders/customers — Owner only
  app.post('/api/orders/customers', async (request: FastifyRequest, reply: FastifyReply) => {
    requirePermission(request, 'manageOperations');
    const body = CreateCustomerBody.parse(request.body);
    const customer = await orderService.createCustomer(body);
    return reply.code(201).send(customer);
  });

  // GET /api/orders
  app.get<{ Querystring: { status?: string; customerId?: string; search?: string; from?: string; to?: string; limit?: string; offset?: string } }>(
    '/api/orders',
    async (request, reply) => {
      const pagination = parsePagination(request.query);
      const result = await orderService.listOrders({
        status: request.query.status,
        customerId: request.query.customerId,
        search: request.query.search?.trim() || undefined,
        from: request.query.from,
        to: request.query.to,
        ...pagination,
      });
      return reply.send(result);
    }
  );

  // POST /api/orders — Owner only
  app.post('/api/orders', async (request: FastifyRequest, reply: FastifyReply) => {
    requirePermission(request, 'manageOperations');
    const body = CreateOrderBody.parse(request.body);
    const order = await orderService.createOrder({
      ...body,
      createdBy: request.session.userId!,
    });
    return reply.code(201).send(order);
  });

  // ── Quotes (Phase 2): everyone signed in reads; the owner writes ──
  app.get('/api/orders/quotes', async (request) => {
    const query = QuotesQuery.parse(request.query);
    return orderService.listQuotes({ ...query, ...parsePagination(request.query as Record<string, string>) });
  });

  app.get('/api/orders/quotes/:id', async (request) => orderService.getQuote(quoteId(request.params)));

  app.post('/api/orders/quotes', async (request, reply) => {
    requirePermission(request, 'manageOperations');
    const body = CreateQuoteBody.parse(request.body);
    return reply.code(201).send(await orderService.createQuote({ ...body, createdBy: request.session.userId! }));
  });

  app.patch('/api/orders/quotes/:id', async (request) => {
    requirePermission(request, 'manageOperations');
    return orderService.updateQuote(quoteId(request.params), UpdateQuoteBody.parse(request.body));
  });

  app.post('/api/orders/quotes/:id/send', async (request) => {
    requirePermission(request, 'manageOperations');
    return orderService.sendQuote(quoteId(request.params));
  });

  app.post('/api/orders/quotes/:id/reject', async (request) => {
    requirePermission(request, 'manageOperations');
    return orderService.rejectQuote(quoteId(request.params), request.session.userId!);
  });

  app.post('/api/orders/quotes/:id/accept', async (request, reply) => {
    requirePermission(request, 'manageOperations');
    const result = await orderService.acceptQuote(quoteId(request.params), AcceptQuoteBody.parse(request.body), request.session.userId!);
    return reply.code(201).send(result);
  });

  // POST /api/orders/:id/delivery — Owner: record the hand-over; the order becomes Fulfilled
  app.post<{ Params: { id: string } }>('/api/orders/:id/delivery', async (request) => {
    requirePermission(request, 'manageOperations');
    return orderService.recordDelivery(request.params.id, DeliveryBody.parse(request.body), request.session.userId!);
  });

  // ── Order to production ──
  app.get<{ Params: { id: string } }>('/api/orders/:id/stock', async (request) => orderService.getOrderStock(orderIdOf(request.params)));

  app.post<{ Params: { id: string } }>('/api/orders/:id/reserve', async (request) => {
    requirePermission(request, 'manageOperations');
    return orderService.reserveOrderStock(orderIdOf(request.params), request.session.userId!);
  });

  app.post<{ Params: { id: string } }>('/api/orders/:id/jobs', async (request, reply) => {
    requirePermission(request, 'manageOperations');
    const body = JobForLineBody.parse(request.body);
    return reply.code(201).send(await orderService.createJobForLine(orderIdOf(request.params), body, request.session.userId!));
  });

  // PATCH /api/orders/:id/pricing — Owner only: line prices, VAT rate, deposit
  app.patch<{ Params: { id: string } }>('/api/orders/:id/pricing', async (request) => {
    requirePermission(request, 'manageOperations');
    return orderService.updateOrderPricing(request.params.id, UpdatePricingBody.parse(request.body));
  });

  // GET /api/orders/:id
  app.get<{ Params: { id: string } }>('/api/orders/:id', async (request, reply) => {
    const order = await orderService.getOrder(request.params.id);
    return reply.send(order);
  });

  // PATCH /api/orders/:id — Owner only
  app.patch<{ Params: { id: string } }>('/api/orders/:id', async (request, reply) => {
    requirePermission(request, 'manageOperations');
    const body = UpdateOrderBody.parse(request.body);
    const order = await orderService.updateOrderStatus(request.params.id, body, request.session.userId!);
    return reply.send(order);
  });
}
