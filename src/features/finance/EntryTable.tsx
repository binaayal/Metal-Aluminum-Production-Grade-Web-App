import React from 'react';
import { formatETB } from '../../api/money';
import type { FinanceEntry } from '../../api/finance';
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from '../../api/finance';
import { ReceiptLinks } from './ReceiptPicker';

export const Money: React.FC<{ santim: number }> = ({ santim }) => (
  <span className={`money ${santim < 0 ? 'money-negative' : ''}`}>{formatETB(santim)}</span>
);

const STATUS_BADGE: Record<FinanceEntry['status'], string> = {
  pending: 'badge-pending',
  posted: 'badge-completed',
  rejected: 'badge-cancelled'
};

export const EntryStatus: React.FC<{ entry: FinanceEntry }> = ({ entry }) => (
  <span style={{ display: 'inline-flex', gap: '0.25rem', flexWrap: 'wrap' }}>
    <span className={`badge ${STATUS_BADGE[entry.status]}`}>{entry.status}</span>
    {entry.reversalOfId && <span className="badge badge-on_hold">Reversal</span>}
    {entry.reversedById && <span className="badge badge-cancelled">Reversed</span>}
  </span>
);

interface Props {
  entries: FinanceEntry[];
  variant: 'income' | 'expense';
  actions?: (entry: FinanceEntry) => React.ReactNode;
}

// One table for income and expense lists; on phones the rows become cards (see index.css)
export const EntryTable: React.FC<Props> = ({ entries, variant, actions }) => (
  <div className="data-table-container">
    <table className="data-table responsive-table">
      <thead>
        <tr>
          <th>Date</th>
          <th>{variant === 'income' ? 'From' : 'Category'}</th>
          <th>{variant === 'income' ? 'Into' : 'Paid from'}</th>
          <th style={{ textAlign: 'right' }}>Amount</th>
          <th>Status</th>
          <th>Receipt</th>
          <th>Recorded by</th>
          {actions && <th></th>}
        </tr>
      </thead>
      <tbody>
        {entries.map((e) => (
          <tr key={e.id}>
            <td data-label="Date">{e.businessDate}</td>
            <td data-label={variant === 'income' ? 'From' : 'Category'}>
              {variant === 'income' ? (
                <>
                  <div style={{ fontWeight: 600 }}>{e.customerName || 'No customer'}</div>
                  <div className="form-hint">{e.paymentMethod ? PAYMENT_METHOD_LABELS[e.paymentMethod as PaymentMethod] : ''}</div>
                </>
              ) : (
                <>
                  <div style={{ fontWeight: 600 }}>
                    {e.categoryName} / {e.subcategoryName}
                  </div>
                  <div className="form-hint">
                    {e.supplierName ? `${e.supplierName} · ` : ''}paid by {e.paidBy}
                  </div>
                </>
              )}
              {e.description && <div className="form-hint">{e.description}</div>}
              {e.rejectionReason && <div className="form-error">Rejected: {e.rejectionReason}</div>}
              {e.overBudgetReason && <div className="form-hint">Over budget: {e.overBudgetReason}</div>}
            </td>
            <td data-label={variant === 'income' ? 'Into' : 'Paid from'}>{e.accountName}</td>
            <td data-label="Amount" style={{ textAlign: 'right', fontWeight: 700 }}>
              <Money santim={e.amount} />
            </td>
            <td data-label="Status">
              <EntryStatus entry={e} />
            </td>
            <td data-label="Receipt">
              <ReceiptLinks ids={e.receiptIds} />
            </td>
            <td data-label="Recorded by" className="form-hint">
              {e.createdByName}
              {e.approvedByName && e.approvedBy !== e.createdBy && <div>approved by {e.approvedByName}</div>}
            </td>
            {actions && <td style={{ textAlign: 'right' }}>{actions(e)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);
