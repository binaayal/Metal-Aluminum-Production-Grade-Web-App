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

  // ── Transfers ──
  app.post('/api/finance/transfers', async (request, reply) => {
    requirePermission(request, 'addMoney');
    return sendCreated(reply, await finance.createTransfer(TransferBody.parse(request.body), actorOf(request)));
  });
}
