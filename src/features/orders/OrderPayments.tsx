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

const PURPOSE_LABEL: Record<PaymentPurpose, string> = { deposit: 'Deposit', balance: 'Balance', other: 'Other' };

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
    if (!amount) return setError('Enter an amount greater than zero, e.g. 2,500.00');
    if (!accountId) return setError('Choose the account that received the money.');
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
      setError(err.message || 'Could not record the payment');
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={`Payment from ${order.customerName}`}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="pay-amount">Amount (ETB)</label>
            <input id="pay-amount" className="form-input" inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="pay-date">Date received</label>
            <input id="pay-date" type="date" className="form-input" value={businessDate} onChange={(e) => setBusinessDate(e.target.value)} />
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="pay-account">Received into</label>
            <select id="pay-account" className="form-select" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">Choose account</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="pay-method">Payment method</label>
            <select id="pay-method" className="form-select" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}>
              {Object.entries(financeApi.PAYMENT_METHOD_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="pay-purpose">This payment is</label>
            <select id="pay-purpose" className="form-select" value={purpose} onChange={(e) => setPurpose(e.target.value as PaymentPurpose | '')}>
              <option value="">Automatic ({summary.depositCovered || !summary.depositRequired ? 'balance' : 'deposit'})</option>
              <option value="deposit">Deposit</option>
              <option value="balance">Balance</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="pay-note">Note (optional)</label>
            <input id="pay-note" className="form-input" placeholder="e.g. cheque number" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? 'Recording…' : 'Record payment'}</button>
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
    ['Total incl. VAT', s.pricing.total === null ? 'not priced' : formatETB(s.pricing.total)],
    ['Paid', formatETB(s.paid), '#34d399'],
    [credit ? 'In credit' : 'Still owed', s.outstanding === null ? '—' : formatETB(Math.abs(s.outstanding)), credit ? '#38bdf8' : s.outstanding ? '#fbbf24' : undefined]
  ];
  if (s.depositRequired) {
    stats.splice(1, 0, [
      `Deposit (${s.pricing.depositPercent}%)`,
      s.depositCovered ? `${formatETB(s.depositRequired)} ✓` : `${formatETB(s.depositOutstanding ?? 0)} due`,
      s.depositCovered ? '#34d399' : '#f87171'
    ]);
  }

  // The modal sits outside the panel: .glass-panel's backdrop-filter would trap a fixed overlay
  return (
    <>
    <div className="glass-panel" style={{ padding: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
        <h2 style={{ fontSize: '1.125rem', fontWeight: 600, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
          <Wallet size={18} color="#34d399" /> Payments
        </h2>
        {can('addMoney') && order.status !== 'Cancelled' && (
          <button className="btn btn-primary" style={{ fontSize: '0.8125rem' }} onClick={() => setRecording(true)}><Plus size={14} /> Record payment</button>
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
        <p className="form-hint" style={{ marginTop: '0.75rem' }}>Production can start once the deposit is paid.</p>
      )}
      {s.pricing.depositPercent > 0 && s.depositRequired === null && (
        <p className="form-hint" style={{ marginTop: '0.75rem' }}>Add prices to work out the {s.pricing.depositPercent}% deposit.</p>
      )}

      {s.payments.length > 0 && (
        <div className="data-table-container" style={{ marginTop: '1rem' }}>
          <table className="data-table responsive-table">
            <thead>
              <tr><th>Date</th><th>For</th><th>Into</th><th>Note</th><th style={{ textAlign: 'right' }}>Amount</th></tr>
            </thead>
            <tbody>
              {s.payments.map((p) => (
                <tr key={p.id}>
                  <td data-label="Date">{p.businessDate}</td>
                  <td data-label="For">{p.paymentPurpose ? PURPOSE_LABEL[p.paymentPurpose] : '—'}{p.reversalOfId && ' (reversal)'}</td>
                  <td data-label="Into">{p.accountName}</td>
                  <td data-label="Note">{p.description ?? ''}</td>
                  <td data-label="Amount" className="money" style={{ textAlign: 'right', fontWeight: 600, color: p.amount < 0 ? '#f87171' : undefined }}>{formatETB(p.amount)}</td>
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
            setToast({ id: Date.now().toString(), type: 'success', title: 'Payment recorded', message: order.customerName });
          }}
        />
      )}
    </>
  );
};
