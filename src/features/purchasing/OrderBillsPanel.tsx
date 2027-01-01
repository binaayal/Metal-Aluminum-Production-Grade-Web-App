import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Plus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Modal } from '../../components/common/Modal';
import { ToastMessage } from '../../components/common/Toast';
import { formatETB, formatSantim, newIdempotencyKey, parseETB } from '../../api/money';
import { localDate } from '../../api/dates';
import { invalidateAfter } from '../../api/invalidation';
import * as financeApi from '../../api/finance';
import type { SupplierBill } from '../../api/finance';
import * as purchasingApi from '../../api/purchasing';
import type { PurchaseOrder } from '../../api/purchasing';
import { PayBillModal } from '../finance/BillsPage';
import { t } from '../../i18n';
import { statusLabel } from '../../i18n/labels';
import { formatDate } from '../../i18n/format';
import { DateInput } from '../../components/common/DateInput';

const BILL_BADGE: Record<SupplierBill['status'], string> = { open: 'badge-pending', overdue: 'badge-cancelled', paid: 'badge-completed', voided: 'badge-on_hold' };

const BillFromOrderModal: React.FC<{ order: PurchaseOrder; onClose: () => void; onDone: () => void }> = ({ order, onClose, onDone }) => {
  const cap = (order.status === 'closed' ? order.receivedValue.total : order.ordered.total) - order.billed;
  const suggested = Math.min(Math.max(order.receivedValue.total - order.billed, 0), Math.max(cap, 0));
  const [amountText, setAmountText] = useState(suggested > 0 ? formatSantim(suggested) : '');
  const [billDate, setBillDate] = useState(localDate(0));
  const [dueDate, setDueDate] = useState(localDate(30));
  const [reference, setReference] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey] = useState(newIdempotencyKey);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseETB(amountText);
    if (!amount) return setError(t('purchasing.bill.amountInvalid'));
    if (amount > cap) return setError(t('purchasing.bill.tooMuch', { amount: formatETB(Math.max(cap, 0)) }));
    setSubmitting(true);
    setError('');
    try {
      await purchasingApi.billFromOrder(order.id, { amount, billDate, dueDate, reference: reference.trim() || undefined, idempotencyKey });
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={t('purchasing.bill.title', { ref: order.ref })}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <p className="form-hint" style={{ marginBottom: '0.75rem' }}>
          {t('purchasing.bill.hint', { received: formatETB(Math.max(order.receivedValue.total - order.billed, 0)), left: formatETB(Math.max(cap, 0)) })}
        </p>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="pob-amount">{t('purchasing.bill.amount', { currency: t('common.currency') })}</label>
            <input id="pob-amount" className="form-input" inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="pob-ref">{t('purchasing.bill.invoiceNo')}</label>
            <input id="pob-ref" className="form-input" maxLength={120} value={reference} onChange={(e) => setReference(e.target.value)} />
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="pob-date">{t('purchasing.bill.invoiceDate')}</label>
            <DateInput id="pob-date" className="form-input" value={billDate} onChange={(v) => setBillDate(v)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="pob-due">{t('purchasing.bill.dueDate')}</label>
            <DateInput id="pob-due" className="form-input" min={billDate} value={dueDate} onChange={(v) => setDueDate(v)} />
          </div>
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? t('common.saving') : t('purchasing.bill.submit')}</button>
        </div>
      </form>
    </Modal>
  );
};

// Ordered → received → billed → paid for one order (owner, finance; the server enforces it too)
export const OrderBillsPanel: React.FC<{ order: PurchaseOrder; setToast: (t: ToastMessage) => void }> = ({ order, setToast }) => {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const [billing, setBilling] = useState(false);
  const [paying, setPaying] = useState<SupplierBill | null>(null);
  const { data: bills = [] } = useQuery({
    queryKey: ['finance', 'bills', 'po', order.id],
    queryFn: () => financeApi.getBills({ purchaseOrderId: order.id }),
    enabled: can('viewFinance')
  });
  if (!can('viewFinance') || order.status === 'draft') return null;

  const overBilled = order.billed > order.receivedValue.total;
  const cap = (order.status === 'closed' ? order.receivedValue.total : order.ordered.total) - order.billed;
  const done = (title: string) => () => {
    invalidateAfter(queryClient, 'purchasing');
    setToast({ id: Date.now().toString(), type: 'success', title, message: order.ref });
  };
  const stats: Array<[string, number, string?]> = [
    [t('purchasing.bills.ordered'), order.status === 'closed' ? order.receivedValue.total : order.ordered.total],
    [t('purchasing.bills.received'), order.receivedValue.total, '#34d399'],
    [t('purchasing.bills.billed'), order.billed, overBilled ? '#fbbf24' : undefined],
    [t('purchasing.bills.paid'), order.paid, '#34d399'],
    [t('purchasing.bills.stillToPay'), order.billed - order.paid, order.billed - order.paid > 0 ? '#f87171' : undefined]
  ];

  return (
    <>
      <div className="glass-panel no-print" style={{ padding: '1.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
          <h2 style={{ fontSize: '1.125rem', fontWeight: 600, margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <FileText size={18} color="#c084fc" /> {t('purchasing.bills.title')}
          </h2>
          {can('addMoney') && order.status !== 'cancelled' && cap > 0 && (
            <button className="btn btn-primary" style={{ fontSize: '0.8125rem' }} onClick={() => setBilling(true)}><Plus size={14} /> {t('purchasing.bills.fromOrder')}</button>
          )}
        </div>
        <div className="stat-strip">
          {stats.map(([label, value, color]) => (
            <div key={label} className="stat-cell">
              <div className="form-hint">{label} <span style={{ opacity: 0.7 }}>{t('purchasing.bills.inclVat')}</span></div>
              <div className="money" style={{ fontWeight: 700, fontSize: '1.0625rem', color: color ?? 'var(--text-main)' }}>{formatETB(value)}</div>
            </div>
          ))}
        </div>
        {overBilled && <div className="info-banner" style={{ marginTop: '0.75rem', marginBottom: 0 }}>{t('purchasing.bills.overBilled', { amount: formatETB(order.billed - order.receivedValue.total) })}</div>}

        {bills.length > 0 && (
          <div className="data-table-container" style={{ marginTop: '1rem' }}>
            <table className="data-table responsive-table">
              <thead>
                <tr><th>{t('purchasing.bills.invoice')}</th><th>{t('common.date')}</th><th>{t('purchasing.bills.due')}</th><th style={{ textAlign: 'right' }}>{t('common.amount')}</th><th style={{ textAlign: 'right' }}>{t('purchasing.bills.leftToPay')}</th><th>{t('common.status')}</th><th></th></tr>
              </thead>
              <tbody>
                {bills.map((b) => (
                  <tr key={b.id}>
                    <td data-label={t('purchasing.bills.invoice')} style={{ fontWeight: 600 }}>{b.reference ?? '—'}</td>
                    <td data-label={t('common.date')}>{formatDate(b.billDate)}</td>
                    <td data-label={t('purchasing.bills.due')}>{formatDate(b.dueDate)}</td>
                    <td data-label={t('common.amount')} className="money" style={{ textAlign: 'right' }}>{formatETB(b.amount)}</td>
                    <td data-label={t('purchasing.bills.leftToPay')} className="money" style={{ textAlign: 'right' }}>{formatETB(b.remaining)}</td>
                    <td data-label={t('common.status')}><span className={`badge ${BILL_BADGE[b.status]}`}>{statusLabel(b.status)}</span></td>
                    <td style={{ textAlign: 'right' }}>
                      {can('addMoney') && (b.status === 'open' || b.status === 'overdue') && (
                        <button className="btn btn-secondary" style={{ fontSize: '0.75rem', padding: '0.375rem 0.625rem' }} onClick={() => setPaying(b)}>{t('purchasing.bills.pay')}</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {billing && <BillFromOrderModal order={order} onClose={() => setBilling(false)} onDone={done(t('purchasing.bills.entered'))} />}
      {paying && <PayBillModal bill={paying} onClose={() => setPaying(null)} onDone={done(t('orders.pay.recorded'))} />}
    </>
  );
};
