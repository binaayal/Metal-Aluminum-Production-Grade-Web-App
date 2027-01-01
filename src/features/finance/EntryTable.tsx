import React from 'react';
import { formatETB } from '../../api/money';
import type { FinanceEntry } from '../../api/finance';
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from '../../api/finance';
import { ReceiptLinks } from './ReceiptPicker';
import { t } from '../../i18n';
import { statusLabel } from '../../i18n/labels';
import { formatDate } from '../../i18n/format';

export const Money: React.FC<{ santim: number }> = ({ santim }) => (
  <span className={`money ${santim < 0 ? 'money-negative' : ''}`}>{formatETB(santim)}</span>
);

const STATUS_BADGE: Record<FinanceEntry['status'], string> = {
  pending: 'badge-pending',
  approved: 'badge-in_progress',
  posted: 'badge-completed',
  rejected: 'badge-cancelled'
};

export const EntryStatus: React.FC<{ entry: FinanceEntry }> = ({ entry }) => (
  <span style={{ display: 'inline-flex', gap: '0.25rem', flexWrap: 'wrap' }}>
    <span className={`badge ${STATUS_BADGE[entry.status]}`}>{entry.status === 'approved' ? t('fin.entry.approvedToPay') : statusLabel(entry.status)}</span>
    {entry.reimburse && entry.status === 'posted' && <span className="badge badge-on_hold">{t('fin.entry.paidBack')}</span>}
    {entry.reversalOfId && <span className="badge badge-on_hold">{t('fin.entry.reversal')}</span>}
    {entry.reversedById && <span className="badge badge-cancelled">{t('fin.entry.reversed')}</span>}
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
          <th>{t('common.date')}</th>
          <th>{variant === 'income' ? t('fin.entry.from') : t('common.category')}</th>
          <th>{variant === 'income' ? t('fin.entry.into') : t('fin.entry.paidFrom')}</th>
          <th style={{ textAlign: 'right' }}>{t('common.amount')}</th>
          <th>{t('common.status')}</th>
          <th>{t('fin.entry.receipt')}</th>
          <th>{t('fin.entry.recordedBy')}</th>
          {actions && <th></th>}
        </tr>
      </thead>
      <tbody>
        {entries.map((e) => (
          <tr key={e.id}>
            <td data-label={t('common.date')}>{formatDate(e.businessDate)}</td>
            <td data-label={variant === 'income' ? t('fin.entry.from') : t('common.category')}>
              {variant === 'income' ? (
                <>
                  <div style={{ fontWeight: 600 }}>{e.customerName || t('fin.entry.noCustomer')}</div>
                  <div className="form-hint">{e.paymentMethod ? PAYMENT_METHOD_LABELS[e.paymentMethod as PaymentMethod] : ''}</div>
                </>
              ) : (
                <>
                  <div style={{ fontWeight: 600 }}>
                    {e.categoryName} / {e.subcategoryName}
                  </div>
                  <div className="form-hint">
                    {e.supplierName ? `${e.supplierName} · ` : ''}{t('fin.entry.paidBy', { name: e.paidBy ?? '' })}
                    {e.reimburse && t('fin.entry.ownMoney')}
                  </div>
                  {e.reimburse && e.spentOn !== e.businessDate && <div className="form-hint">{t('fin.entry.spent', { date: formatDate(e.spentOn) ?? '' })}</div>}
                </>
              )}
              {e.description && <div className="form-hint">{e.description}</div>}
              {e.rejectionReason && <div className="form-error">{t('fin.entry.rejected', { reason: e.rejectionReason })}</div>}
              {e.overBudgetReason && <div className="form-hint">{t('fin.entry.overBudget', { reason: e.overBudgetReason })}</div>}
            </td>
            <td data-label={variant === 'income' ? t('fin.entry.into') : t('fin.entry.paidFrom')}>
              {e.accountName ?? <span className="form-hint">{t('fin.entry.toPayBack')}</span>}
              {e.reimbursedByName && <div className="form-hint">{t('fin.entry.paidBackBy', { name: e.reimbursedByName })}</div>}
            </td>
            <td data-label={t('common.amount')} style={{ textAlign: 'right', fontWeight: 700 }}>
              <Money santim={e.amount} />
            </td>
            <td data-label={t('common.status')}>
              <EntryStatus entry={e} />
            </td>
            <td data-label={t('fin.entry.receipt')}>
              <ReceiptLinks ids={e.receiptIds} />
            </td>
            <td data-label={t('fin.entry.recordedBy')} className="form-hint">
              {e.createdByName}
              {e.approvedByName && e.approvedBy !== e.createdBy && <div>{t('fin.entry.approvedBy', { name: e.approvedByName })}</div>}
            </td>
            {actions && <td style={{ textAlign: 'right' }}>{actions(e)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);
