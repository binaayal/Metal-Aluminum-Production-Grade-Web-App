import { apiGet, apiPatch, apiPost, pageParams } from './client';

// All amounts are integer santim (see ./money.ts for formatting and parsing).

export type AccountType = 'cash' | 'bank' | 'mobile_money';
export type EntryKind = 'income' | 'expense' | 'transfer';
export type EntryStatus = 'pending' | 'posted' | 'rejected';

export interface FinanceAccount {
  id: string;
  name: string;
  type: AccountType;
  openingBalance: number;
  openingDate: string;
  balance: number;
  active: boolean;
  createdAt: string;
}

export interface FinanceEntry {
  id: string;
  kind: EntryKind;
  status: EntryStatus;
  amount: number;
  businessDate: string;
  accountId: string;
  accountName: string;
  toAccountId: string | null;
  toAccountName: string | null;
  paymentMethod: string | null;
  customerId: string | null;
  customerName: string | null;
  orderId: string | null;
  categoryId: string | null;
  categoryName: string | null;
  subcategoryId: string | null;
  subcategoryName: string | null;
  supplierId: string | null;
  supplierName: string | null;
  billId: string | null;
  paidBy: string | null;
  description: string | null;
  receiptId: string | null;
  reversalOfId: string | null;
  reversedById: string | null;
  overBudgetReason: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  approvedBy: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  rejectedBy: string | null;
  rejectedByName: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  replayed?: boolean;
}

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  cash: 'Cash',
  bank: 'Bank',
  mobile_money: 'Mobile money'
};

export const getAccounts = () => apiGet<FinanceAccount[]>('/api/finance/accounts');

export const createAccount = (input: { name: string; type: AccountType; openingBalance: number; openingDate: string }) =>
  apiPost<FinanceAccount>('/api/finance/accounts', input);

export const updateAccount = (id: string, input: { name?: string; active?: boolean }) =>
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
