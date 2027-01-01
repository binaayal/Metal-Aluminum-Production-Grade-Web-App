import type { Totals } from './pricing';
import { apiGet, apiPatch, apiPost, apiPut, localeHeader, pageParams } from './client';
import { t } from '../i18n';
import { ACCOUNT_TYPE_NAMES, PAYMENT_METHOD_NAMES } from '../i18n/labels';

// All amounts are integer santim (see ./money.ts for formatting and parsing).

export type AccountType = 'cash' | 'bank' | 'mobile_money';
export type EntryKind = 'income' | 'expense' | 'transfer';
export type EntryStatus = 'pending' | 'approved' | 'posted' | 'rejected'; // approved: a claim awaiting payment

export interface FinanceAccount {
  id: string;
  name: string;
  type: AccountType;
  openingBalance: number;
  openingDate: string;
  balance: number;
  active: boolean;
  holderId: string | null; // the partner whose money this is; null = shared
  holderName: string | null;
  createdAt: string;
}

export interface FinanceEntry {
  id: string;
  kind: EntryKind;
  status: EntryStatus;
  amount: number;
  businessDate: string;
  accountId: string | null; // null only on an out-of-pocket claim not yet paid
  accountName: string | null;
  toAccountId: string | null;
  toAccountName: string | null;
  paymentMethod: string | null;
  customerId: string | null;
  customerName: string | null;
  orderId: string | null;
  paymentPurpose: PaymentPurpose | null;
  categoryId: string | null;
  categoryName: string | null;
  subcategoryId: string | null;
  subcategoryName: string | null;
  supplierId: string | null;
  supplierName: string | null;
  billId: string | null;
  paidBy: string | null;
  description: string | null;
  receiptIds: string[];
  reversalOfId: string | null;
  reversedById: string | null;
  overBudgetReason: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  approvedBy: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  reimburse: boolean; // paid with someone's own money; the company pays them back
  spentOn: string | null; // claims: when it was spent (businessDate is the payment date once paid)
  reimbursedByName: string | null;
  reimbursedAt: string | null;
  rejectedBy: string | null;
  rejectedByName: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  replayed?: boolean;
  budgetImpact?: BudgetImpact;
}

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = ACCOUNT_TYPE_NAMES; // in the current language

export const getAccounts = () => apiGet<FinanceAccount[]>('/api/finance/accounts');

export const createAccount = (input: { name: string; type: AccountType; openingBalance: number; openingDate: string; holderId?: string | null }) =>
  apiPost<FinanceAccount>('/api/finance/accounts', input);

export const updateAccount = (id: string, input: { name?: string; active?: boolean; holderId?: string | null }) =>
  apiPatch<FinanceAccount>(`/api/finance/accounts/${id}`, input);

export const createTransfer = (input: {
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  businessDate: string;
  description?: string;
  idempotencyKey: string;
}) => apiPost<FinanceEntry>('/api/finance/transfers', input);

export const getEntries = (params: { kind?: EntryKind; status?: EntryStatus; accountId?: string; from?: string; to?: string; page?: number }) =>
  apiGet<{ items: FinanceEntry[]; total: number }>('/api/finance/entries', {
    kind: params.kind,
    status: params.status,
    accountId: params.accountId,
    from: params.from,
    to: params.to,
    ...pageParams(params.page)
  });

export const reverseEntry = (id: string, input: { reason: string; idempotencyKey: string }) =>
  apiPost<FinanceEntry>(`/api/finance/entries/${id}/reverse`, input);

export type PaymentMethod = 'cash' | 'bank_transfer' | 'mobile_money' | 'cheque' | 'other';
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = PAYMENT_METHOD_NAMES; // in the current language

export interface ExpenseCategory {
  id: string;
  name: string;
  requiresDescription: boolean;
  active: boolean;
  subcategories: Array<{ id: string; name: string; active: boolean }>;
}

export const getAccountOptions = () => apiGet<Array<Pick<FinanceAccount, 'id' | 'name' | 'type'>>>('/api/finance/accounts/options');
export const getCategories = (all = false) => apiGet<ExpenseCategory[]>('/api/finance/categories', { all: all ? 'true' : undefined });

export const createIncome = (input: {
  amount: number;
  businessDate: string;
  accountId: string;
  paymentMethod: PaymentMethod;
  customerId?: string;
  orderId?: string;
  paymentPurpose?: PaymentPurpose; // order payments; default deposit until covered, then balance
  description?: string;
  receiptIds?: string[];
  idempotencyKey: string;
}) => apiPost<FinanceEntry>('/api/finance/income', input);

export type PaymentPurpose = 'deposit' | 'balance' | 'other';

export interface OrderPayments {
  orderId: string;
  status: string;
  pricing: Totals;
  paid: number;
  outstanding: number | null; // negative = customer in credit
  depositRequired: number | null;
  depositOutstanding: number | null;
  depositCovered: boolean;
  payments: FinanceEntry[];
}

export const getOrderPayments = (orderId: string) => apiGet<OrderPayments>(`/api/finance/orders/${orderId}/payments`);

export const createExpense = (input: {
  amount: number;
  businessDate: string;
  accountId?: string; // required unless reimburse
  reimburse?: boolean;
  categoryId: string;
  subcategoryId: string;
  supplierId?: string;
  paidBy: string;
  description?: string;
  receiptIds?: string[];
  overBudgetReason?: string;
  idempotencyKey: string;
}) => apiPost<FinanceEntry>('/api/finance/expenses', input);

export const payClaims = (input: { entryIds: string[]; accountId: string; paidOn: string; paymentMethod?: PaymentMethod }) =>
  apiPost<{ paid: FinanceEntry[]; replayed: boolean }>('/api/finance/claims/pay', input);

export type QueueTab = 'pending' | 'to-pay' | 'rejected';
export type QueueEntry = FinanceEntry & { daysWaiting: number };

export interface ApprovalQueue {
  tab: QueueTab;
  items: QueueEntry[];
  count: number;
  totalAmount: number;
  truncated: boolean;
  groups?: Array<{ paidBy: string; count: number; total: number; oldestSpentOn: string; claims: QueueEntry[] }>;
  filters: { people: Array<{ id: string; name: string }>; categories: Array<{ id: string; name: string }> };
}

export const getApprovalQueue = (params: { tab: QueueTab; submittedBy?: string; categoryId?: string; overBudget?: boolean }) =>
  apiGet<ApprovalQueue>('/api/finance/approvals', {
    tab: params.tab,
    submittedBy: params.submittedBy || undefined,
    categoryId: params.categoryId || undefined,
    overBudget: params.overBudget ? 'true' : undefined
  });

export const approveEntry = (id: string) => apiPost<FinanceEntry>(`/api/finance/entries/${id}/approve`);
export const rejectEntry = (id: string, reason: string) => apiPost<FinanceEntry>(`/api/finance/entries/${id}/reject`, { reason });
export const attachReceipts = (id: string, receiptIds: string[]) => apiPost<FinanceEntry>(`/api/finance/entries/${id}/receipts`, { receiptIds });

export const receiptUrl = (id: string) => `/api/finance/receipts/${id}`;

export async function uploadReceipt(file: File): Promise<{ id: string; contentType: string; sizeBytes: number }> {
  const form = new FormData();
  form.append('file', file);
  // No Content-Type header: the browser sets the multipart boundary itself
  const response = await fetch('/api/finance/receipts', { method: 'POST', credentials: 'include', headers: localeHeader(), body: form });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error?.message || t('common.uploadFailed', { status: response.status }));
  return data;
}

// ── Budgets and categories (§1.4a) ──────────────────────

export interface BudgetRow {
  categoryId: string;
  categoryName: string;
  active: boolean;
  month: string;
  budget: number | null;
  spent: number;
  committed: number;
  remaining: number | null;
  usedRatio: number | null;
  warning: boolean;
  over: boolean;
}

export interface BudgetImpact {
  budget: number | null;
  spent: number;
  committed: number;
  amount: number;
  projected: number;
  exceeds: boolean;
}

export const getBudgets = (month: string) => apiGet<BudgetRow[]>('/api/finance/budgets', { month });
export const setBudget = (input: { categoryId: string; month: string; amount: number }) => apiPut<BudgetRow>('/api/finance/budgets', input);
export const createCategory = (input: { name: string; requiresDescription: boolean; subcategories: string[] }) =>
  apiPost<ExpenseCategory[]>('/api/finance/categories', input);
export const addSubcategory = (categoryId: string, name: string) => apiPost<ExpenseCategory[]>(`/api/finance/categories/${categoryId}/subcategories`, { name });
export const setCategoryActive = (id: string, active: boolean) => apiPatch<ExpenseCategory[]>(`/api/finance/categories/${id}`, { active });
export const setSubcategoryActive = (id: string, active: boolean) => apiPatch<ExpenseCategory[]>(`/api/finance/subcategories/${id}`, { active });
export const approveEntryWithReason = (id: string, overBudgetReason?: string) =>
  apiPost<FinanceEntry>(`/api/finance/entries/${id}/approve`, overBudgetReason ? { overBudgetReason } : {});

// ── Suppliers, bills, recurring bills (§1.5) ────────────

export interface Supplier {
  id: string;
  name: string;
  contactInfo: string | null;
  active: boolean;
}

export type BillStatus = 'open' | 'overdue' | 'paid' | 'voided';
export interface SupplierBill {
  id: string;
  supplierId: string;
  supplierName: string;
  categoryId: string;
  categoryName: string;
  subcategoryId: string;
  subcategoryName: string;
  amount: number;
  paid: number;
  remaining: number;
  billDate: string;
  dueDate: string;
  reference: string | null;
  description: string | null;
  recurringBillId: string | null;
  purchaseOrderId: string | null;
  periodMonth: string | null;
  status: BillStatus;
  voidReason: string | null;
  createdByName: string;
}

export interface RecurringBill {
  id: string;
  name: string;
  supplierId: string;
  supplierName: string;
  categoryId: string;
  categoryName: string;
  subcategoryId: string;
  subcategoryName: string;
  dueDay: number;
  startMonth: string;
  active: boolean;
}

export type DueItem =
  | { kind: 'bill'; overdue: boolean; dueDate: string; bill: SupplierBill }
  | {
      kind: 'expected';
      overdue: boolean;
      dueDate: string;
      recurring: { id: string; name: string; supplierId: string; supplierName: string; categoryId: string; subcategoryId: string; periodMonth: string };
    };

export const getSuppliers = (all = false) => apiGet<Supplier[]>('/api/finance/suppliers', { all: all ? 'true' : undefined });
export const createSupplier = (input: { name: string; contactInfo?: string }) => apiPost<Supplier>('/api/finance/suppliers', input);
export const updateSupplier = (id: string, input: { active?: boolean }) => apiPatch<Supplier>(`/api/finance/suppliers/${id}`, input);

export const getBills = (params: { status?: BillStatus | 'unpaid'; supplierId?: string; purchaseOrderId?: string } = {}) =>
  apiGet<SupplierBill[]>('/api/finance/bills', { status: params.status, supplierId: params.supplierId, purchaseOrderId: params.purchaseOrderId });
export const getDueBills = () => apiGet<{ today: string; overdue: DueItem[]; dueSoon: DueItem[] }>('/api/finance/bills/due');
export const createBill = (input: {
  supplierId: string;
  categoryId: string;
  subcategoryId: string;
  amount: number;
  billDate: string;
  dueDate: string;
  reference?: string;
  description?: string;
  recurringBillId?: string;
  periodMonth?: string;
  idempotencyKey: string;
}) => apiPost<SupplierBill>('/api/finance/bills', input);
export const voidBill = (id: string, reason: string) => apiPost<SupplierBill>(`/api/finance/bills/${id}/void`, { reason });
export const payBill = (
  id: string,
  input: { amount: number; businessDate: string; accountId: string; paidBy: string; description?: string; receiptIds?: string[]; idempotencyKey: string }
) => apiPost<FinanceEntry>(`/api/finance/bills/${id}/payments`, input);

export const getRecurringBills = (all = false) => apiGet<RecurringBill[]>('/api/finance/recurring-bills', { all: all ? 'true' : undefined });
export const createRecurringBill = (input: { name: string; supplierId: string; categoryId: string; subcategoryId: string; dueDay: number; startMonth: string }) =>
  apiPost<RecurringBill[]>('/api/finance/recurring-bills', input);
export const setRecurringActive = (id: string, active: boolean) => apiPatch<RecurringBill[]>(`/api/finance/recurring-bills/${id}`, { active });

// ── What is owed ────────────────────────────────────────

export interface CustomerBalance {
  customerId: string;
  customerName: string;
  outstanding: number;
  orders: Array<{ orderId: string; status: string; requestedDeliveryDate: string; price: number | null; paid: number; outstanding: number }>;
}
export interface SupplierBalance {
  supplierId: string;
  supplierName: string;
  outstanding: number;
  overdue: number;
  bills: number;
}
export const getCustomerBalances = () => apiGet<{ totalOutstanding: number; customers: CustomerBalance[] }>('/api/finance/owed/customers');
export const getSupplierBalances = () => apiGet<{ totalOutstanding: number; suppliers: SupplierBalance[] }>('/api/finance/owed/suppliers');

// ── Reports (§1.6, §1.7) ────────────────────────────────

export interface AccountStatementRow {
  accountId: string;
  name: string;
  opening: number;
  openedInPeriod: number;
  moneyIn: number;
  moneyOut: number;
  transfersIn: number;
  transfersOut: number;
  closing: number;
  balanced: boolean;
}

export interface WeeklyReport {
  weekStart: string;
  weekEnd: string;
  asOf: string;
  timezone: string;
  revised: boolean;
  accounts: AccountStatementRow[];
  transfers: FinanceEntry[];
  spending: Array<{ category: string; subcategory: string; thisWeek: number; previousWeek: number; change: number }>;
  spendingTotals: { thisWeek: number; previousWeek: number };
  budgets: { month: string; rows: BudgetRow[]; overBudgetItems: FinanceEntry[] };
  bills: { today: string; overdue: DueItem[]; dueSoon: DueItem[] };
  customerBalances: { totalOutstanding: number; customers: CustomerBalance[] };
  pendingApprovals: FinanceEntry[];
  missingReceipts: FinanceEntry[];
  revisions: { lateEntries: FinanceEntry[]; changedEarlier: FinanceEntry[] };
}

export interface MonthlyReport {
  basis: 'cash';
  year: number;
  months: Array<{ month: string; moneyIn: number; moneyOut: number; profit: number; revised: boolean }>;
  yearTotals: { moneyIn: number; moneyOut: number; profit: number };
  selectedMonth: string;
  spendingByCategory: Array<{ category: string; total: number; subcategories: Array<{ subcategory: string; total: number }> }>;
  accounts: AccountStatementRow[];
}

export const getWeeklyReport = (week?: string) => apiGet<WeeklyReport>('/api/finance/reports/weekly', { week });
export const getMonthlyReport = (year: number, month?: string) => apiGet<MonthlyReport>('/api/finance/reports/monthly', { year: String(year), month });
// ── Partners and the Saturday settlement (S.1) ───────────

export interface Partner {
  id: string;
  name: string;
  active: boolean;
}

export interface SettlementPartner {
  userId: string;
  name: string;
  income: number;
  expenses: number;
  net: number;
  profitShare: number;
  settlement: number; // > 0 sends, < 0 receives
}

export interface SettlementTransfer {
  fromUserId: string;
  fromName: string;
  toUserId: string;
  toName: string;
  amount: number;
}

export interface SettlementHistory {
  id: string;
  status: 'settled' | 'reopened';
  closedByName: string;
  closedAt: string;
  reopenedByName: string | null;
  reopenedAt: string | null;
  reopenReason: string | null;
}

export interface WeekSettlement {
  weekStart: string;
  weekEnd: string;
  status: 'open' | 'settled';
  today: string;
  ended?: boolean;
  pendingApprovals: number;
  partners: SettlementPartner[];
  shared: { income: number; expenses: number; net: number; accounts: string[] };
  totals: { income: number; expenses: number; profit: number };
  transfers: SettlementTransfer[];
  accounts: Array<{ accountId: string; name: string; holderId: string | null; holderName: string | null; income: number; expenses: number }>;
  history: SettlementHistory[];
}

export interface SettledWeek {
  weekStart: string;
  weekEnd: string;
  totals: { income: number; expenses: number; profit: number };
  transfers: SettlementTransfer[];
  closedByName: string;
  closedAt: string;
}

export const getPartners = () => apiGet<Partner[]>('/api/finance/partners');
export const getWeekSettlement = (week?: string) => apiGet<WeekSettlement>('/api/finance/settlements/week', { week });
export const getSettledWeeks = () => apiGet<SettledWeek[]>('/api/finance/settlements');
export const closeWeek = (weekStart: string) => apiPost<WeekSettlement>('/api/finance/settlements/close', { weekStart });
export const reopenWeek = (weekStart: string, reason: string) => apiPost<WeekSettlement>('/api/finance/settlements/reopen', { weekStart, reason });

export const weeklyReportCsvUrl = (week: string) => `/api/finance/reports/weekly?week=${week}&format=csv`;
export const monthlyReportCsvUrl = (year: number, month?: string) => `/api/finance/reports/monthly?year=${year}${month ? `&month=${month}` : ''}&format=csv`;

export interface StatementLine {
  date: string;
  type: string;
  detail: string;
  note: string | null;
  moneyIn: number;
  moneyOut: number;
  balance: number;
  entryId: string | null;
  recordedBy: string | null;
}

export interface AccountStatement {
  account: { id: string; name: string; type: AccountType; openingDate: string; active: boolean };
  from: string;
  to: string;
  opening: number;
  moneyIn: number;
  moneyOut: number;
  closing: number;
  balanced: boolean; // the lines add up to the independently computed closing balance
  currentBalance: number | null;
  lines: StatementLine[];
}

export const getAccountStatement = (accountId: string, from?: string, to?: string) =>
  apiGet<AccountStatement>(`/api/finance/accounts/${accountId}/statement`, { from, to });
export const accountStatementCsvUrl = (accountId: string, from: string, to: string) =>
  `/api/finance/accounts/${accountId}/statement?from=${from}&to=${to}&format=csv`;
