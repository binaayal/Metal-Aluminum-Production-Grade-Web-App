import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requirePermission, type Role } from '../../lib/permissions.js';
import { parsePagination } from '../../lib/pagination.js';
import { businessDate, idempotencyKey, santimAmount, santimSigned } from '../../lib/money.js';
import * as finance from './service.js';
import type { Created } from './types.js';

const actorOf = (request: FastifyRequest): finance.Actor => ({ id: request.session.userId!, role: request.session.userRole as Role });

/** 201 for a new record, 200 when a retried submission returns the original. */
const sendCreated = <T>(reply: FastifyReply, result: Created<T>) =>
  reply.code(result.replayed ? 200 : 201).send({ ...result.record, replayed: result.replayed });

const CreateAccountBody = z.object({
  name: z.string().trim().min(2).max(120),
  type: z.enum(['cash', 'bank', 'mobile_money']),
  openingBalance: santimSigned,
  openingDate: businessDate,
});

const UpdateAccountBody = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  active: z.boolean().optional(),
});

const TransferBody = z.object({
  fromAccountId: z.string().uuid(),
  toAccountId: z.string().uuid(),
  amount: santimAmount,
  businessDate,
  description: z.string().max(1000).optional(),
  idempotencyKey,
});

const ReverseBody = z.object({
  reason: z.string().trim().min(3, 'Explain why this entry is being reversed').max(1000),
  idempotencyKey,
});

const receiptIds = z.array(z.string().uuid()).max(5).optional();

const IncomeBody = z.object({
  amount: santimAmount,
  businessDate,
  accountId: z.string().uuid(),
  paymentMethod: z.enum(['cash', 'bank_transfer', 'mobile_money', 'cheque', 'other']),
  customerId: z.string().uuid().optional(),
  orderId: z.string().uuid().optional(),
  description: z.string().max(1000).optional(),
  receiptIds,
  idempotencyKey,
});

const ExpenseBody = z.object({
  amount: santimAmount,
  businessDate,
  accountId: z.string().uuid(),
  categoryId: z.string().uuid(),
  subcategoryId: z.string().uuid(),
  supplierId: z.string().uuid().optional(),
  paidBy: z.string().trim().min(2, 'Who paid?').max(120),
  description: z.string().max(1000).optional(),
  receiptIds,
  idempotencyKey,
});

const RejectBody = z.object({ reason: z.string().trim().min(3, 'Explain why it is rejected').max(1000) });
const AttachBody = z.object({ receiptIds: z.array(z.string().uuid()).min(1).max(5) });

const EntriesQuery = z.object({
  kind: z.enum(['income', 'expense', 'transfer']).optional(),
  status: z.enum(['pending', 'posted', 'rejected']).optional(),
  accountId: z.string().uuid().optional(),
  from: businessDate.optional(),
  to: businessDate.optional(),
});

export async function registerFinanceRoutes(app: FastifyInstance): Promise<void> {
  // ── Accounts ──
  app.get('/api/finance/accounts', async (request) => {
    requirePermission(request, 'viewFinance');
    return finance.listAccounts();
  });

  // Names only (no balances), so staff can pick the paying account on an expense
  app.get('/api/finance/accounts/options', async (request) => {
    requirePermission(request, 'addExpense');
    return (await finance.listAccounts()).filter((a) => a.active).map(({ id, name, type }) => ({ id, name, type }));
  });

  app.post('/api/finance/accounts', async (request, reply) => {
    requirePermission(request, 'addMoney');
    const body = CreateAccountBody.parse(request.body);
    return reply.code(201).send(await finance.createAccount({ ...body, createdBy: request.session.userId! }));
  });

  app.patch<{ Params: { id: string } }>('/api/finance/accounts/:id', async (request) => {
    requirePermission(request, 'addMoney');
    return finance.updateAccount(request.params.id, UpdateAccountBody.parse(request.body));
  });

  // ── Entries ──
  app.get('/api/finance/entries', async (request) => {
    requirePermission(request, 'addExpense'); // staff: own submissions only (enforced in the service)
    const query = EntriesQuery.parse(request.query);
    return finance.listEntries({ ...query, ...parsePagination(request.query as Record<string, string>) }, actorOf(request));
  });

  app.get<{ Params: { id: string } }>('/api/finance/entries/:id', async (request) => {
    requirePermission(request, 'addExpense');
    return finance.getEntry(request.params.id, actorOf(request));
  });

  app.post<{ Params: { id: string } }>('/api/finance/entries/:id/reverse', async (request, reply) => {
    requirePermission(request, 'approveFinance');
    return sendCreated(reply, await finance.reverseEntry(request.params.id, ReverseBody.parse(request.body), actorOf(request)));
  });

  app.post<{ Params: { id: string } }>('/api/finance/entries/:id/approve', async (request) => {
    requirePermission(request, 'approveFinance');
    return finance.approveEntry(request.params.id, actorOf(request));
  });

  app.post<{ Params: { id: string } }>('/api/finance/entries/:id/reject', async (request) => {
    requirePermission(request, 'approveFinance');
    return finance.rejectEntry(request.params.id, RejectBody.parse(request.body).reason, actorOf(request));
  });

  app.post<{ Params: { id: string } }>('/api/finance/entries/:id/receipts', async (request) => {
    requirePermission(request, 'addExpense');
    return finance.attachReceiptsToEntry(request.params.id, AttachBody.parse(request.body).receiptIds, actorOf(request));
  });

  // ── Income and expenses ──
  app.post('/api/finance/income', async (request, reply) => {
    requirePermission(request, 'addMoney');
    return sendCreated(reply, await finance.createIncome(IncomeBody.parse(request.body), actorOf(request)));
  });

  app.post('/api/finance/expenses', async (request, reply) => {
    requirePermission(request, 'addExpense');
    return sendCreated(reply, await finance.createExpense(ExpenseBody.parse(request.body), actorOf(request)));
  });

  // ── Receipts: upload first, then attach by id ──
  app.post('/api/finance/receipts', async (request, reply) => {
    requirePermission(request, 'addExpense');
    const file = await request.file();
    if (!file) return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: 'Attach a file in the "file" field.' } });
    const buffer = await file.toBuffer(); // throws 413 past the 5 MB limit
    return reply.code(201).send(await finance.uploadReceipt(buffer, actorOf(request)));
  });

  app.get<{ Params: { id: string } }>('/api/finance/receipts/:id', async (request, reply) => {
    requirePermission(request, 'addExpense');
    const { contentType, data } = await finance.getReceiptFile(request.params.id, actorOf(request));
    // Photos display inline; PDFs download (no in-browser document viewer under our CSP)
    const disposition = contentType === 'application/pdf' ? 'attachment' : 'inline';
    return reply
      .header('Content-Type', contentType)
      .header('Content-Disposition', `${disposition}; filename="receipt-${request.params.id}${contentType === 'application/pdf' ? '.pdf' : ''}"`)
      .header('Cache-Control', 'private, no-store')
      .send(data);
  });

  // ── Lookups ──
  app.get<{ Querystring: { all?: string } }>('/api/finance/categories', async (request) => {
    requirePermission(request, 'addExpense');
    return finance.listCategories(request.query.all === 'true');
  });

  // ── Transfers ──
  app.post('/api/finance/transfers', async (request, reply) => {
    requirePermission(request, 'addMoney');
    return sendCreated(reply, await finance.createTransfer(TransferBody.parse(request.body), actorOf(request)));
  });
}
