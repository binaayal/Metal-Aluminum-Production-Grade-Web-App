import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Wallet } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Modal } from '../../components/common/Modal';
import { ToastMessage } from '../../components/common/Toast';
import { formatETB, formatSantim, newIdempotencyKey, parseETB } from '../../api/money';
import { localDate } from '../../api/dates';
import { invalidateAfter } from '../../api/invalidation';
import * as financeApi from '../../api/finance';
import type { OrderPayments as Summary, PaymentMethod, PaymentPurpose } from '../../api/finance';
import type { Order } from '../../types/domain';
import { t } from '../../i18n';
import { PURPOSE_NAMES } from '../../i18n/labels';
import { formatDate } from '../../i18n/format';
import { DateInput } from '../../components/common/DateInput';

const PURPOSE_LABEL: Record<PaymentPurpose, string> = PURPOSE_NAMES;

const RecordPaymentModal: React.FC<{ order: Order; summary: Summary; onClose: () => void; onDone: () => void }> = ({ order, summary, onClose, onDone }) => {
  const { data: accounts = [] } = useQuery({ queryKey: ['finance', 'account-options'], queryFn: financeApi.getAccountOptions });
  // Suggest what's due next: the rest of the deposit, otherwise the balance
  const suggested = summary.depositOutstanding ? summary.depositOutstanding : Math.max(0, summary.outstanding ?? 0);
  const [amountText, setAmountText] = useState(suggested > 0 ? formatSantim(suggested) : '');
  const [businessDate, setBusinessDate] = useState(localDate(0));
  const [accountId, setAccountId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [purpose, setPurpose] = useState<PaymentPurpose | ''>('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey] = useState(newIdempotencyKey);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseETB(amountText);
    if (!amount) return setError(t('orders.pay.amountInvalid'));
    if (!accountId) return setError(t('orders.pay.chooseAccount'));
    setSubmitting(true);
    setError('');
    try {
      await financeApi.createIncome({
        amount,
        businessDate,
        accountId,
        paymentMethod,
        orderId: order.id,
        paymentPurpose: purpose || undefined,
        description: description || undefined,
        idempotencyKey
      });
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message || t('orders.pay.failed'));
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={t('orders.pay.title', { customer: order.customerName ?? '' })}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="pay-amount">{t('orders.pay.amount', { currency: t('common.currency') })}</label>
            <input id="pay-amount" className="form-input" inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="pay-date">{t('orders.pay.date')}</label>
            <DateInput id="pay-date" className="form-input" value={businessDate} onChange={(v) => setBusinessDate(v)} />
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="pay-account">{t('orders.pay.into')}</label>
            <select id="pay-account" className="form-select" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">{t('orders.pay.chooseAccountOption')}</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="pay-method">{t('orders.pay.method')}</label>
            <select id="pay-method" className="form-select" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}>
              {Object.entries(financeApi.PAYMENT_METHOD_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="pay-purpose">{t('orders.pay.purpose')}</label>
            <select id="pay-purpose" className="form-select" value={purpose} onChange={(e) => setPurpose(e.target.value as PaymentPurpose | '')}>
              <option value="">{t('orders.pay.automatic', { purpose: PURPOSE_LABEL[summary.depositCovered || !summary.depositRequired ? 'balance' : 'deposit'] })}</option>
              <option value="deposit">{PURPOSE_LABEL.deposit}</option>
              <option value="balance">{PURPOSE_LABEL.balance}</option>
              <option value="other">{PURPOSE_LABEL.other}</option>
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="pay-note">{t('orders.pay.note')}</label>
            <input id="pay-note" className="form-input" placeholder={t('orders.pay.notePlaceholder')} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? t('orders.pay.recording') : t('orders.pay.submit')}</button>
        </div>
      </form>
    </Modal>
  );
};

// Deposit and balance for one order; finance and owner only (the server enforces it too)
export const OrderPayments: React.FC<{ order: Order; setToast: (t: ToastMessage) => void }> = ({ order, setToast }) => {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const [recording, setRecording] = useState(false);
  const { data: s } = useQuery({
    queryKey: ['finance', 'order-payments', order.id],
    queryFn: () => financeApi.getOrderPayments(order.id),
    enabled: can('viewFinance')
  });
  if (!can('viewFinance') || !s) return null;

  const credit = s.outstanding !== null && s.outstanding < 0;
  const stats: Array<[string, string, string?]> = [
    [t('orders.pay.totalInclVat'), s.pricing.total === null ? t('orders.pay.notPriced') : formatETB(s.pricing.total)],
    [t('orders.pay.paid'), formatETB(s.paid), '#34d399'],
    [credit ? t('orders.pay.inCredit') : t('orders.pay.stillOwed'), s.outstanding === null ? '—' : formatETB(Math.abs(s.outstanding)), credit ? '#38bdf8' : s.outstanding ? '#fbbf24' : undefined]
  ];
  if (s.depositRequired) {
    stats.splice(1, 0, [
      t('orders.pay.deposit', { percent: s.pricing.depositPercent }),
      s.depositCovered ? `${formatETB(s.depositRequired)} ✓` : t('orders.pay.due', { amount: formatETB(s.depositOutstanding ?? 0) }),
      s.depositCovered ? '#34d399' : '#f87171'
    ]);
  }

  // The modal sits outside the panel: .glass-panel's backdrop-filter would trap a fixed overlay
  return (
    <>
    <div className="glass-panel" style={{ padding: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
        <h2 style={{ fontSize: '1.125rem', fontWeight: 600, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
          <Wallet size={18} color="#34d399" /> {t('orders.pay.title2')}
        </h2>
        {can('addMoney') && order.status !== 'Cancelled' && (
          <button className="btn btn-primary" style={{ fontSize: '0.8125rem' }} onClick={() => setRecording(true)}><Plus size={14} /> {t('orders.pay.submit')}</button>
        )}
      </div>

      <div className="stat-strip">
        {stats.map(([label, value, color]) => (
          <div key={label} className="stat-cell">
            <div className="form-hint">{label}</div>
            <div className="money" style={{ fontWeight: 700, fontSize: '1.0625rem', color: color ?? 'var(--text-main)' }}>{value}</div>
          </div>
        ))}
      </div>
      {s.depositRequired !== null && s.depositRequired > 0 && !s.depositCovered && order.status === 'Received' && (
        <p className="form-hint" style={{ marginTop: '0.75rem' }}>{t('orders.pay.productionAfterDeposit')}</p>
      )}
      {s.pricing.depositPercent > 0 && s.depositRequired === null && (
        <p className="form-hint" style={{ marginTop: '0.75rem' }}>{t('orders.pay.addPrices', { percent: s.pricing.depositPercent })}</p>
      )}

      {s.payments.length > 0 && (
        <div className="data-table-container" style={{ marginTop: '1rem' }}>
          <table className="data-table responsive-table">
            <thead>
              <tr><th>{t('common.date')}</th><th>{t('orders.pay.for')}</th><th>{t('orders.pay.intoCol')}</th><th>{t('orders.pay.noteCol')}</th><th style={{ textAlign: 'right' }}>{t('common.amount')}</th></tr>
            </thead>
            <tbody>
              {s.payments.map((p) => (
                <tr key={p.id}>
                  <td data-label={t('common.date')}>{formatDate(p.businessDate)}</td>
                  <td data-label={t('orders.pay.for')}>{p.paymentPurpose ? PURPOSE_LABEL[p.paymentPurpose] : '—'}{p.reversalOfId && t('orders.pay.reversal')}</td>
                  <td data-label={t('orders.pay.intoCol')}>{p.accountName}</td>
                  <td data-label={t('orders.pay.noteCol')}>{p.description ?? ''}</td>
                  <td data-label={t('common.amount')} className="money" style={{ textAlign: 'right', fontWeight: 600, color: p.amount < 0 ? '#f87171' : undefined }}>{formatETB(p.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>

      {recording && (
        <RecordPaymentModal
          order={order}
          summary={s}
          onClose={() => setRecording(false)}
          onDone={() => {
            invalidateAfter(queryClient, 'finance');
            setToast({ id: Date.now().toString(), type: 'success', title: t('orders.pay.recorded'), message: order.customerName });
          }}
        />
      )}
    </>
  );
};
