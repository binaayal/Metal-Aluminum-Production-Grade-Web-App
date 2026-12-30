import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useOutletContext } from 'react-router-dom';
import { ArrowDownCircle, Plus, Undo2 } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { Pagination } from '../../components/common/Pagination';
import { ToastMessage } from '../../components/common/Toast';
import { useAuth } from '../../context/AuthContext';
import { invalidateAfter } from '../../api/invalidation';
import { localDate } from '../../api/dates';
import { newIdempotencyKey, parseETB } from '../../api/money';
import * as financeApi from '../../api/finance';
import * as ordersApi from '../../api/orders';
import type { FinanceEntry, PaymentMethod } from '../../api/finance';
import { EntryTable } from './EntryTable';
import { ReceiptPicker } from './ReceiptPicker';
import { ReverseEntryModal } from './ReverseEntryModal';

const IncomeModal: React.FC<{ onClose: () => void; onDone: () => void }> = ({ onClose, onDone }) => {
  const { data: accounts = [] } = useQuery({ queryKey: ['finance', 'account-options'], queryFn: financeApi.getAccountOptions });
  const { data: customers = [] } = useQuery({ queryKey: ['customers'], queryFn: () => ordersApi.getCustomers() });
  const [accountId, setAccountId] = useState('');
  const [amountText, setAmountText] = useState('');
  const [businessDate, setBusinessDate] = useState(localDate(0));
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [customerId, setCustomerId] = useState('');
  const [orderId, setOrderId] = useState('');
  const [description, setDescription] = useState('');
  const [receiptIds, setReceiptIds] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey] = useState(newIdempotencyKey);

  const { data: customerOrders } = useQuery({
    queryKey: ['orders', 'by-customer', customerId],
    queryFn: () => ordersApi.getOrders({ customerId, page: 0 }),
    enabled: !!customerId
  });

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
        customerId: customerId || undefined,
        orderId: orderId || undefined,
        description: description || undefined,
        receiptIds,
        idempotencyKey
      });
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message || 'Could not record the income');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title="Record money in">
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="in-amount">Amount (ETB)</label>
            <input id="in-amount" className="form-input" inputMode="decimal" required placeholder="0.00" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="in-date">Date received</label>
            <input id="in-date" type="date" className="form-input" required value={businessDate} onChange={(e) => setBusinessDate(e.target.value)} />
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="in-account">Received into</label>
            <select id="in-account" className="form-select" required value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">Choose account</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="in-method">Payment method</label>
            <select id="in-method" className="form-select" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}>
              {Object.entries(financeApi.PAYMENT_METHOD_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="in-customer">Customer (optional)</label>
            <select
              id="in-customer"
              className="form-select"
              value={customerId}
              onChange={(e) => {
                setCustomerId(e.target.value);
                setOrderId('');
              }}
            >
              <option value="">None</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="in-order">Order (optional)</label>
            <select id="in-order" className="form-select" value={orderId} disabled={!customerId} onChange={(e) => setOrderId(e.target.value)}>
              <option value="">None</option>
              {(customerOrders?.items || []).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.requestedDeliveryDate} · {o.status} · {o.id.slice(0, 8)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="in-desc">Note (optional)</label>
          <input id="in-desc" className="form-input" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <ReceiptPicker receiptIds={receiptIds} onChange={setReceiptIds} />
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? 'Recording...' : 'Record money in'}
          </button>
        </div>
      </form>
    </Modal>
  );
};

export const MoneyInPage: React.FC = () => {
  const { user, can } = useAuth();
  const { setToast } = useOutletContext<{ setToast: (t: ToastMessage) => void }>();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const [adding, setAdding] = useState(false);
  const [reversing, setReversing] = useState<FinanceEntry | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['finance', 'entries', 'income', page],
    queryFn: () => financeApi.getEntries({ kind: 'income', page }),
    staleTime: 30_000
  });

  const done = (title: string) => () => {
    invalidateAfter(queryClient, 'finance');
    setToast({ id: Date.now().toString(), type: 'success', title, message: 'Saved.' });
  };
  const canReverse = (e: FinanceEntry) =>
    can('approveFinance') && e.status === 'posted' && !e.reversalOfId && !e.reversedById && (user?.role === 'owner' || e.createdBy !== user?.id);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">
            <ArrowDownCircle size={24} color="#34d399" /> Money In
          </h1>
          <p className="page-subtitle">Payments received from customers and other income.</p>
        </div>
        {can('addMoney') && (
          <div className="page-actions">
            <button className="btn btn-primary" onClick={() => setAdding(true)}>
              <Plus size={16} /> Record money in
            </button>
          </div>
        )}
      </div>
      <div className="glass-panel" style={{ padding: '1rem' }}>
        {isLoading ? (
          <div className="empty-state">Loading...</div>
        ) : !data || data.items.length === 0 ? (
          <div className="empty-state">No money in recorded yet.</div>
        ) : (
          <EntryTable
            entries={data.items}
            variant="income"
            actions={(e) =>
              canReverse(e) && (
                <button className="btn btn-ghost" style={{ fontSize: '0.75rem' }} onClick={() => setReversing(e)}>
                  <Undo2 size={14} /> Reverse
                </button>
              )
            }
          />
        )}
        <Pagination page={page} total={data?.total || 0} onPageChange={setPage} />
      </div>
      {adding && <IncomeModal onClose={() => setAdding(false)} onDone={done('Money in recorded')} />}
      {reversing && <ReverseEntryModal entry={reversing} onClose={() => setReversing(null)} onDone={done('Reversal posted')} />}
    </div>
  );
};
