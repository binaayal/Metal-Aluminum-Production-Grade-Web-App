import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { requirePermission } from '../../lib/permissions.js';
import { santimAmount } from '../../lib/money.js';
import { parsePagination } from '../../lib/pagination.js';
import * as orderService from './service.js';

const CreateCustomerBody = z.object({
  name: z.string().min(2),
  contactInfo: z.string().optional(),
});

const CreateOrderBody = z.object({
  customerId: z.string().uuid(),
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

const UpdatePricingBody = z.object({
  vatRateBp: z.number().int().min(0).max(10000).optional(),
  depositPercent: z.number().int().min(0).max(100).optional(),
  lines: z.array(z.object({ id: z.string().uuid(), unitPrice: santimAmount.or(z.literal(0)).nullable() })).optional(),
  version: z.number().int(),
});

const UpdateOrderBody = z.object({
  status: z.enum(['Received', 'In Production', 'Ready for Delivery', 'Fulfilled', 'Cancelled']).optional(),
  price: santimAmount.nullable().optional(),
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
