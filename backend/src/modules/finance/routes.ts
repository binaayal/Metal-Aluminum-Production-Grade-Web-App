import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requirePermission, type Role } from '../../lib/permissions.js';
import { NotFoundError } from '../../lib/errors.js';
import { parsePagination } from '../../lib/pagination.js';
import { businessDate, idempotencyKey, santimAmount, santimSigned } from '../../lib/money.js';
import * as finance from './service.js';
import * as settlement from './settlement.js';
import * as payroll from './payroll.js';
import type { Created } from './types.js';
import { t } from '../../i18n/index.js';

/** Route ids must be UUIDs; anything else can't exist, so it's a 404 rather than a database error. */
const idOf = (request: FastifyRequest): string => {
  const parsed = z.string().uuid().safeParse((request.params as { id?: string }).id);
  if (!parsed.success) throw new NotFoundError('Record');
  return parsed.data;
};

const actorOf = (request: FastifyRequest): finance.Actor => ({ id: request.session.userId!, role: request.session.userRole as Role });

/** 201 for a new record, 200 when a retried submission returns the original. */
const sendCreated = <T>(reply: FastifyReply, result: Created<T>) =>
  reply.code(result.replayed ? 200 : 201).send({ ...result.record, replayed: result.replayed });

const CreateAccountBody = z.object({
  name: z.string().trim().min(2).max(120),
  type: z.enum(['cash', 'bank', 'mobile_money']),
  openingBalance: santimSigned,
  openingDate: businessDate,
  holderId: z.string().uuid().nullable().optional(), // the partner whose money this is; none = shared
});

const UpdateAccountBody = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  active: z.boolean().optional(),
  holderId: z.string().uuid().nullable().optional(),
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
  reason: z.string().trim().min(3, 'v.explainReversal').max(1000),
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
  paymentPurpose: z.enum(['deposit', 'balance', 'other']).optional(), // default: deposit until covered, then balance
  description: z.string().max(1000).optional(),
  receiptIds,
  idempotencyKey,
});

const ExpenseBody = z.object({
  amount: santimAmount,
  businessDate, // for a claim: the day the money was spent
  accountId: z.string().uuid().optional(), // required unless reimburse
  reimburse: z.boolean().optional(), // paid with someone's own money; paid back later
  categoryId: z.string().uuid(),
  subcategoryId: z.string().uuid(),
  supplierId: z.string().uuid().optional(),
  paidBy: z.string().trim().min(2, 'v.whoPaid').max(120),
  description: z.string().max(1000).optional(),
  receiptIds,
  overBudgetReason: z.string().max(1000).optional(),
  idempotencyKey,
});

const StatementQuery = z.object({
  from: businessDate.optional(),
  to: businessDate.optional(),
  format: z.enum(['json', 'csv']).default('json'),
});

const QueueQuery = z.object({
  tab: z.enum(['pending', 'to-pay', 'rejected']).default('pending'),
  submittedBy: z.string().uuid().optional(),
  categoryId: z.string().uuid().optional(),
  overBudget: z.enum(['true', 'false']).optional(),
});

const PayClaimsBody = z.object({
  entryIds: z.array(z.string().uuid()).min(1, 'v.chooseClaim').max(100),
  accountId: z.string().uuid(),
  paidOn: businessDate,
  paymentMethod: z.enum(['cash', 'bank_transfer', 'mobile_money', 'cheque', 'other']).optional(),
});

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'v.monthFormat');
const ApproveBody = z.object({ overBudgetReason: z.string().max(1000).optional() });
const BudgetBody = z.object({ categoryId: z.string().uuid(), month, amount: santimSigned.refine((n) => n >= 0, 'v.budgetNegative') });
const CategoryBody = z.object({
  name: z.string().trim().min(2).max(120),
  requiresDescription: z.boolean().default(false),
  subcategories: z.array(z.string().trim().min(2).max(120)).min(1).max(30),
});
const NameBody = z.object({ name: z.string().trim().min(2).max(120) });
const ActiveBody = z.object({ active: z.boolean() });

const SupplierBody = z.object({ name: z.string().trim().min(2).max(200), contactInfo: z.string().max(1000).optional() });
const SupplierUpdateBody = z.object({ active: z.boolean().optional(), contactInfo: z.string().max(1000).optional() });
const BillBody = z.object({
  supplierId: z.string().uuid(),
  categoryId: z.string().uuid(),
  subcategoryId: z.string().uuid(),
  amount: santimAmount,
  billDate: businessDate,
  dueDate: businessDate,
  reference: z.string().max(120).optional(),
  description: z.string().max(1000).optional(),
  recurringBillId: z.string().uuid().optional(),
  periodMonth: month.optional(),
  idempotencyKey,
});
const VoidBody = z.object({ reason: z.string().trim().min(3, 'v.explainVoid').max(1000) });
const PaymentBody = z.object({
  amount: santimAmount,
  businessDate,
  accountId: z.string().uuid(),
  paidBy: z.string().trim().min(2).max(120),
  description: z.string().max(1000).optional(),
  receiptIds,
  idempotencyKey,
});
const RecurringBody = z.object({
  name: z.string().trim().min(2).max(200),
  supplierId: z.string().uuid(),
  categoryId: z.string().uuid(),
  subcategoryId: z.string().uuid(),
  dueDay: z.number().int().min(1).max(28),
  startMonth: month,
});
const BillsQuery = z.object({
  status: z.enum(['open', 'overdue', 'paid', 'voided', 'unpaid']).optional(),
  supplierId: z.string().uuid().optional(),
  purchaseOrderId: z.string().uuid().optional(),
});

const RejectBody = z.object({ reason: z.string().trim().min(3, 'v.explainReject').max(1000) });
const AttachBody = z.object({ receiptIds: z.array(z.string().uuid()).min(1).max(5) });

const EntriesQuery = z.object({
  kind: z.enum(['income', 'expense', 'transfer']).optional(),
  status: z.enum(['pending', 'approved', 'posted', 'rejected']).optional(),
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
  // Statement for one account and period (default: this month), on screen or CSV
  app.get('/api/finance/accounts/:id/statement', async (request, reply) => {
    requirePermission(request, 'viewFinance');
    const q = StatementQuery.parse(request.query);
    const statement = await finance.accountStatementFor(idOf(request), q);
    if (q.format !== 'csv') return statement;
    const safeName = statement.account.name.replace(/[^\w-]+/g, '-').slice(0, 40);
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="statement-${safeName}-${statement.from}-to-${statement.to}.csv"`)
      .send(finance.accountStatementCsv(statement));
  });

  // ── Partners and the Saturday settlement (S.1) ──
  app.get('/api/finance/partners', async (request) => {
    requirePermission(request, 'viewFinance');
    return finance.listPartners();
  });

  app.get<{ Querystring: { week?: string } }>('/api/finance/settlements/week', async (request) => {
    requirePermission(request, 'viewFinance');
    return settlement.weekSettlement(request.query.week ? businessDate.parse(request.query.week) : undefined);
  });

  app.get('/api/finance/settlements', async (request) => {
    requirePermission(request, 'viewFinance');
    return settlement.listSettlements();
  });

  app.post('/api/finance/settlements/close', async (request) => {
    requirePermission(request, 'approveFinance');
    const { weekStart } = z.object({ weekStart: businessDate }).parse(request.body);
    return settlement.closeWeek(weekStart, request.session.userId!);
  });

  app.post('/api/finance/settlements/reopen', async (request) => {
    requirePermission(request, 'manageFinanceSetup');
    const { weekStart, reason } = z.object({ weekStart: businessDate, reason: z.string().trim().min(3, 'v.sayWhy').max(1000) }).parse(request.body);
    return settlement.reopenWeek(weekStart, reason, request.session.userId!);
  });

  // ── Payroll and advances (S.3) ──
  const WorkerBody = z.object({
    name: z.string().trim().min(2).max(120),
    phone: z.string().trim().max(40).nullable().optional(),
    payPeriod: z.enum(['weekly', 'monthly']),
    rate: santimAmount,
  });
  const workerIdOf = (request: FastifyRequest) => {
    const parsed = z.string().uuid().safeParse((request.params as { id?: string }).id);
    if (!parsed.success) throw new NotFoundError('Worker');
    return parsed.data;
  };

  app.get('/api/finance/workers', async (request) => {
    requirePermission(request, 'viewFinance');
    return payroll.listWorkers();
  });

  app.post('/api/finance/workers', async (request, reply) => {
    requirePermission(request, 'addMoney');
    return reply.code(201).send(await payroll.createWorker(WorkerBody.parse(request.body), actorOf(request)));
  });

  app.patch('/api/finance/workers/:id', async (request) => {
    requirePermission(request, 'addMoney');
    return payroll.updateWorker(workerIdOf(request), WorkerBody.partial().extend({ active: z.boolean().optional() }).parse(request.body));
  });

  app.get('/api/finance/workers/:id/records', async (request) => {
    requirePermission(request, 'viewFinance');
    return payroll.workerRecords(workerIdOf(request));
  });

  app.post('/api/finance/workers/:id/advances', async (request, reply) => {
    requirePermission(request, 'addMoney');
    const body = z
      .object({ amount: santimAmount, givenOn: businessDate, accountId: z.string().uuid(), note: z.string().max(500).optional(), overBudgetReason: z.string().max(1000).optional(), idempotencyKey })
      .parse(request.body);
    const result = await payroll.giveAdvance(workerIdOf(request), body, actorOf(request));
    return reply.code(result.replayed ? 200 : 201).send(result);
  });

  app.post('/api/finance/workers/:id/payments', async (request, reply) => {
    requirePermission(request, 'addMoney');
    const body = z
      .object({
        gross: santimAmount,
        deduct: santimSigned.refine((n) => n >= 0, 'v.notNegative'),
        periodStart: businessDate,
        periodEnd: businessDate,
        paidOn: businessDate,
        accountId: z.string().uuid().optional(),
        note: z.string().max(500).optional(),
        overBudgetReason: z.string().max(1000).optional(),
        idempotencyKey,
      })
      .parse(request.body);
    const result = await payroll.payWorker(workerIdOf(request), body, actorOf(request));
    return reply.code(result.replayed ? 200 : 201).send(result);
  });

  app.post('/api/finance/payroll/:id/void', async (request) => {
    requirePermission(request, 'addMoney');
    const parsed = z.string().uuid().safeParse((request.params as { id?: string }).id);
    if (!parsed.success) throw new NotFoundError('Payroll record');
    const { reason } = z.object({ reason: z.string().trim().min(3, 'v.sayWhy').max(1000) }).parse(request.body);
    return payroll.voidPay(parsed.data, reason, actorOf(request));
  });

  app.get('/api/finance/accounts/options', async (request) => {
    requirePermission(request, 'addExpense');
    return (await finance.listAccounts()).filter((a) => a.active).map(({ id, name, type }) => ({ id, name, type }));
  });

  app.post('/api/finance/accounts', async (request, reply) => {
    requirePermission(request, 'addMoney');
    const body = CreateAccountBody.parse(request.body);
    if (body.holderId) requirePermission(request, 'manageFinanceSetup'); // who holds money moves it between partners
    return reply.code(201).send(await finance.createAccount({ ...body, createdBy: request.session.userId! }));
  });

  app.patch<{ Params: { id: string } }>('/api/finance/accounts/:id', async (request) => {
    requirePermission(request, 'addMoney');
    const body = UpdateAccountBody.parse(request.body);
    if (body.holderId !== undefined) requirePermission(request, 'manageFinanceSetup');
    return finance.updateAccount(idOf(request), body);
  });

  // ── Entries ──
  app.get('/api/finance/entries', async (request) => {
    requirePermission(request, 'addExpense'); // staff: own submissions only (enforced in the service)
    const query = EntriesQuery.parse(request.query);
    return finance.listEntries({ ...query, ...parsePagination(request.query as Record<string, string>) }, actorOf(request));
  });

  app.get<{ Params: { id: string } }>('/api/finance/entries/:id', async (request) => {
    requirePermission(request, 'addExpense');
    return finance.getEntry(idOf(request), actorOf(request));
  });

  app.post<{ Params: { id: string } }>('/api/finance/entries/:id/reverse', async (request, reply) => {
    requirePermission(request, 'approveFinance');
    return sendCreated(reply, await finance.reverseEntry(idOf(request), ReverseBody.parse(request.body), actorOf(request)));
  });

  app.post<{ Params: { id: string } }>('/api/finance/entries/:id/approve', async (request) => {
    requirePermission(request, 'approveFinance');
    return finance.approveEntry(idOf(request), actorOf(request), ApproveBody.parse(request.body ?? {}).overBudgetReason);
  });

  app.post<{ Params: { id: string } }>('/api/finance/entries/:id/reject', async (request) => {
    requirePermission(request, 'approveFinance');
    return finance.rejectEntry(idOf(request), RejectBody.parse(request.body).reason, actorOf(request));
  });

  app.post<{ Params: { id: string } }>('/api/finance/entries/:id/receipts', async (request) => {
    requirePermission(request, 'addExpense');
    return finance.attachReceiptsToEntry(idOf(request), AttachBody.parse(request.body).receiptIds, actorOf(request));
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
  // The approvals screen: waiting for a decision, to pay back, rejected (owner, finance)
  app.get('/api/finance/approvals', async (request) => {
    requirePermission(request, 'approveFinance');
    const q = QueueQuery.parse(request.query);
    return finance.approvalQueue({ ...q, overBudget: q.overBudget === 'true' });
  });

  // Pay back approved out-of-pocket claims (owner, finance; not your own)
  app.post('/api/finance/claims/pay', async (request, reply) => {
    requirePermission(request, 'addMoney');
    const result = await finance.payClaims(PayClaimsBody.parse(request.body), actorOf(request));
    return reply.code(result.replayed ? 200 : 201).send(result);
  });

  app.post('/api/finance/receipts', async (request, reply) => {
    requirePermission(request, 'addExpense');
    const file = await request.file();
    if (!file) return reply.code(400).send({ error: { code: 'VALIDATION_ERROR', message: t('fin.attachFile') } });
    const buffer = await file.toBuffer(); // throws 413 past the 5 MB limit
    return reply.code(201).send(await finance.uploadReceipt(buffer, actorOf(request)));
  });

  app.get<{ Params: { id: string } }>('/api/finance/receipts/:id', async (request, reply) => {
    requirePermission(request, 'addExpense');
    const { contentType, data } = await finance.getReceiptFile(idOf(request), actorOf(request));
    // Photos display inline; PDFs download (no in-browser document viewer under our CSP)
    const disposition = contentType === 'application/pdf' ? 'attachment' : 'inline';
    return reply
      .header('Content-Type', contentType)
      .header('Content-Disposition', `${disposition}; filename="receipt-${idOf(request)}${contentType === 'application/pdf' ? '.pdf' : ''}"`)
      .header('Cache-Control', 'private, no-store')
      .send(data);
  });

  // ── Lookups ──
  app.get<{ Querystring: { all?: string } }>('/api/finance/categories', async (request) => {
    requirePermission(request, 'addExpense');
    return finance.listCategories(request.query.all === 'true');
  });

  // ── Budgets (§1.4a) ──
  app.get<{ Querystring: { month?: string } }>('/api/finance/budgets', async (request) => {
    requirePermission(request, 'viewFinance');
    return finance.listBudgets(month.parse(request.query.month));
  });

  app.put('/api/finance/budgets', async (request) => {
    requirePermission(request, 'manageFinanceSetup');
    return finance.setBudget(BudgetBody.parse(request.body), actorOf(request));
  });

  // ── Category management (owner) ──
  app.post('/api/finance/categories', async (request, reply) => {
    requirePermission(request, 'manageFinanceSetup');
    return reply.code(201).send(await finance.createCategory(CategoryBody.parse(request.body)));
  });

  app.post<{ Params: { id: string } }>('/api/finance/categories/:id/subcategories', async (request, reply) => {
    requirePermission(request, 'manageFinanceSetup');
    return reply.code(201).send(await finance.addSubcategory(idOf(request), NameBody.parse(request.body).name));
  });

  app.patch<{ Params: { id: string } }>('/api/finance/categories/:id', async (request) => {
    requirePermission(request, 'manageFinanceSetup');
    return finance.setCategoryActive(idOf(request), ActiveBody.parse(request.body).active);
  });

  app.patch<{ Params: { id: string } }>('/api/finance/subcategories/:id', async (request) => {
    requirePermission(request, 'manageFinanceSetup');
    return finance.setSubcategoryActive(idOf(request), ActiveBody.parse(request.body).active);
  });

  // ── Suppliers ──
  app.get<{ Querystring: { all?: string } }>('/api/finance/suppliers', async (request) => {
    requirePermission(request, 'addExpense'); // staff pick a supplier on expenses
    return finance.listSuppliers(request.query.all === 'true');
  });

  app.post('/api/finance/suppliers', async (request, reply) => {
    requirePermission(request, 'addMoney');
    return reply.code(201).send(await finance.createSupplier(SupplierBody.parse(request.body)));
  });

  app.patch<{ Params: { id: string } }>('/api/finance/suppliers/:id', async (request) => {
    requirePermission(request, 'addMoney');
    return finance.updateSupplier(idOf(request), SupplierUpdateBody.parse(request.body));
  });

  // ── Supplier bills (§1.5) ──
  app.get('/api/finance/bills', async (request) => {
    requirePermission(request, 'viewFinance');
    return finance.listBills(BillsQuery.parse(request.query));
  });

  app.get('/api/finance/bills/due', async (request) => {
    requirePermission(request, 'viewFinance');
    return finance.dueBills();
  });

  app.post('/api/finance/bills', async (request, reply) => {
    requirePermission(request, 'addMoney');
    return sendCreated(reply, await finance.createBill(BillBody.parse(request.body), actorOf(request)));
  });

  app.post<{ Params: { id: string } }>('/api/finance/bills/:id/void', async (request) => {
    requirePermission(request, 'addMoney');
    return finance.voidBill(idOf(request), VoidBody.parse(request.body).reason, actorOf(request));
  });

  app.post<{ Params: { id: string } }>('/api/finance/bills/:id/payments', async (request, reply) => {
    requirePermission(request, 'addMoney');
    return sendCreated(reply, await finance.payBill(idOf(request), PaymentBody.parse(request.body), actorOf(request)));
  });

  // ── Recurring bills ──
  app.get<{ Querystring: { all?: string } }>('/api/finance/recurring-bills', async (request) => {
    requirePermission(request, 'viewFinance');
    return finance.listRecurringBills(request.query.all === 'true');
  });

  app.post('/api/finance/recurring-bills', async (request, reply) => {
    requirePermission(request, 'addMoney');
    return reply.code(201).send(await finance.createRecurringBill(RecurringBody.parse(request.body), actorOf(request)));
  });

  app.patch<{ Params: { id: string } }>('/api/finance/recurring-bills/:id', async (request) => {
    requirePermission(request, 'addMoney');
    return finance.setRecurringActive(idOf(request), ActiveBody.parse(request.body).active);
  });

  // ── What is owed (§1.5) ──
  // Phase 2: an order's total, deposit, payments and what's still owed
  app.get('/api/finance/orders/:id/payments', async (request) => {
    requirePermission(request, 'viewFinance');
    return finance.orderPayments(idOf(request));
  });

  app.get('/api/finance/owed/customers', async (request) => {
    requirePermission(request, 'viewFinance');
    return finance.customerBalances();
  });

  app.get('/api/finance/owed/suppliers', async (request) => {
    requirePermission(request, 'viewFinance');
    return finance.supplierBalances();
  });

  // ── Reports (§1.6, §1.7) ──
  const ReportQuery = z.object({ format: z.enum(['json', 'csv']).default('json') });
  const sendReport = (reply: FastifyReply, format: string, filename: string, data: unknown, csv: () => string) =>
    format === 'csv'
      ? reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="${filename}"`).send(csv())
      : reply.send(data);

  app.get<{ Querystring: { week?: string; format?: string } }>('/api/finance/reports/weekly', async (request, reply) => {
    requirePermission(request, 'viewFinance');
    const { format } = ReportQuery.parse(request.query);
    const week = request.query.week ? businessDate.parse(request.query.week) : undefined;
    const report = await finance.weeklyReport(week);
    return sendReport(reply, format, `weekly-report-${report.weekStart}.csv`, report, () => finance.weeklyReportCsv(report));
  });

  app.get<{ Querystring: { year?: string; month?: string; format?: string } }>('/api/finance/reports/monthly', async (request, reply) => {
    requirePermission(request, 'viewFinance');
    const { format } = ReportQuery.parse(request.query);
    const year = z.coerce.number().int().min(2000).max(2100).parse(request.query.year ?? new Date().getUTCFullYear());
    const selected = request.query.month ? month.parse(request.query.month) : undefined;
    if (selected && !selected.startsWith(String(year))) throw new NotFoundError('Month in that year');
    const report = await finance.monthlyReport(year, selected);
    return sendReport(reply, format, `monthly-profit-${year}.csv`, report, () => finance.monthlyReportCsv(report));
  });

  // ── Transfers ──
  app.post('/api/finance/transfers', async (request, reply) => {
    requirePermission(request, 'addMoney');
    return sendCreated(reply, await finance.createTransfer(TransferBody.parse(request.body), actorOf(request)));
  });
}
