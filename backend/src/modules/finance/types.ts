// Finance module types. All amounts are integer santim (1 ETB = 100 santim).

export type AccountType = 'cash' | 'bank' | 'mobile_money';
export type EntryKind = 'income' | 'expense' | 'transfer';
export type EntryStatus = 'pending' | 'approved' | 'posted' | 'rejected'; // approved: a claim awaiting payment
export type PaymentMethod = 'cash' | 'bank_transfer' | 'mobile_money' | 'cheque' | 'other';

export interface AccountResponse {
  id: string;
  name: string;
  type: AccountType;
  openingBalance: number;
  openingDate: string; // YYYY-MM-DD
  balance: number; // opening balance + posted entries, computed
  active: boolean;
  holderId: string | null; // the partner whose money this is; null = shared
  holderName: string | null;
  createdAt: string;
}

export interface EntryResponse {
  id: string;
  kind: EntryKind;
  status: EntryStatus;
  amount: number; // negative for a reversal
  businessDate: string; // YYYY-MM-DD
  accountId: string | null; // null only on an out-of-pocket claim not yet paid
  accountName: string | null;
  toAccountId: string | null;
  toAccountName: string | null;
  paymentMethod: PaymentMethod | null;
  customerId: string | null;
  customerName: string | null;
  orderId: string | null;
  paymentPurpose: 'deposit' | 'balance' | 'other' | null; // order payments only
  categoryId: string | null;
  categoryName: string | null;
  subcategoryId: string | null;
  subcategoryName: string | null;
  supplierId: string | null;
  supplierName: string | null;
  billId: string | null;
  paidBy: string | null;
  description: string | null;
  receiptIds: string[]; // attached receipt photos, oldest first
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
  spentOn: string | null; // claims: when the money was spent (businessDate becomes the payment date)
  reimbursedByName: string | null;
  reimbursedAt: string | null;
  rejectedBy: string | null;
  rejectedByName: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
}

/** A create that may have been a retry: `replayed` means the original was returned. */
export interface Created<T> {
  record: T;
  replayed: boolean;
}
