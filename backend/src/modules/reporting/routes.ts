import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requirePermission, type Role } from '../../lib/permissions.js';
import { NotFoundError } from '../../lib/errors.js';
import { businessDate } from '../../lib/money.js';
import * as reportService from './service.js';

const MarginsQuery = z.object({ from: businessDate.optional(), to: businessDate.optional(), format: z.enum(['json', 'csv']).default('json') });

export async function registerReportRoutes(app: FastifyInstance): Promise<void> {
  // Margin per order: revenue excl. VAT minus material cost (owner, finance)
  app.get('/api/reports/order-margins', async (request, reply) => {
    requirePermission(request, 'viewFinance');
    const q = MarginsQuery.parse(request.query);
    const report = await reportService.getOrderMargins(q);
    if (q.format !== 'csv') return report;
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="order-margins-${report.from}-to-${report.to}.csv"`)
      .send(reportService.orderMarginsCsv(report));
  });

  app.get('/api/reports/order-margins/:orderId', async (request) => {
    requirePermission(request, 'viewFinance');
    const parsed = z.string().uuid().safeParse((request.params as { orderId?: string }).orderId);
    if (!parsed.success) throw new NotFoundError('Order');
    return reportService.getOrderMargin(parsed.data);
  });

  // What needs doing today; money items only for roles that may see them
  app.get('/api/reports/today', async (request) => reportService.getToday(request.session.userRole as Role));

  // GET /api/reports/summary
  app.get('/api/reports/summary', async (_request, reply) => {
    const result = await reportService.getSummary();
    return reply.send(result);
  });

  // GET /api/reports/production
  app.get<{ Querystring: { from?: string; to?: string; groupBy?: string; filterBy?: string } }>(
    '/api/reports/production',
    async (request, reply) => {
      const result = await reportService.getProductionReport({
        from: request.query.from,
        to: request.query.to,
        groupBy: request.query.groupBy,
        filterBy: request.query.filterBy,
      });
      return reply.send(result);
    }
  );

  // GET /api/reports/inventory
  app.get<{ Querystring: { from?: string; to?: string; groupBy?: string; itemId?: string } }>(
    '/api/reports/inventory',
    async (request, reply) => {
      const result = await reportService.getInventoryReport({
        from: request.query.from,
        to: request.query.to,
        groupBy: request.query.groupBy,
        itemId: request.query.itemId,
      });
      return reply.send(result);
    }
  );

  // GET /api/reports/orders
  app.get<{ Querystring: { from?: string; to?: string; groupBy?: string; customerId?: string } }>(
    '/api/reports/orders',
    async (request, reply) => {
      const result = await reportService.getOrdersReport({
        from: request.query.from,
        to: request.query.to,
        groupBy: request.query.groupBy,
        customerId: request.query.customerId,
      });
      return reply.send(result);
    }
  );
}
