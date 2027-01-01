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
import { t } from '../../i18n';
import { statusLabel } from '../../i18n/labels';
import { formatDate } from '../../i18n/format';
import { DateInput } from '../../components/common/DateInput';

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
        customerId: customerId || undefined,
        orderId: orderId || undefined,
        description: description || undefined,
        receiptIds,
        idempotencyKey
      });
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message || t('fin.in.failed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={t('fin.in.record')}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="in-amount">{t('orders.pay.amount', { currency: t('common.currency') })}</label>
            <input id="in-amount" className="form-input" inputMode="decimal" required placeholder="0.00" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="in-date">{t('orders.pay.date')}</label>
            <DateInput id="in-date" className="form-input" required value={businessDate} onChange={(v) => setBusinessDate(v)} />
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="in-account">{t('orders.pay.into')}</label>
            <select id="in-account" className="form-select" required value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">{t('orders.pay.chooseAccountOption')}</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="in-method">{t('orders.pay.method')}</label>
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
            <label className="form-label" htmlFor="in-customer">{t('fin.in.customer')}</label>
            <select
              id="in-customer"
              className="form-select"
              value={customerId}
              onChange={(e) => {
                setCustomerId(e.target.value);
                setOrderId('');
              }}
            >
              <option value="">{t('common.none')}</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="in-order">{t('fin.in.order')}</label>
            <select id="in-order" className="form-select" value={orderId} disabled={!customerId} onChange={(e) => setOrderId(e.target.value)}>
              <option value="">{t('common.none')}</option>
              {(customerOrders?.items || []).map((o) => (
                <option key={o.id} value={o.id}>
                  {formatDate(o.requestedDeliveryDate)} · {statusLabel(o.status)} · {o.id.slice(0, 8)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="in-desc">{t('orders.pay.note')}</label>
          <input id="in-desc" className="form-input" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <ReceiptPicker receiptIds={receiptIds} onChange={setReceiptIds} />
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? t('orders.pay.recording') : t('fin.in.record')}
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
    setToast({ id: Date.now().toString(), type: 'success', title, message: t('fin.savedMessage') });
  };
  const canReverse = (e: FinanceEntry) =>
    can('approveFinance') && e.status === 'posted' && !e.reversalOfId && !e.reversedById && (user?.role === 'owner' || e.createdBy !== user?.id);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">
            <ArrowDownCircle size={24} color="#34d399" /> {t('fin.in.title')}
          </h1>
          <p className="page-subtitle">{t('fin.in.subtitle')}</p>
        </div>
        {can('addMoney') && (
          <div className="page-actions">
            <button className="btn btn-primary" onClick={() => setAdding(true)}>
              <Plus size={16} /> {t('fin.in.record')}
            </button>
          </div>
        )}
      </div>
      <div className="glass-panel" style={{ padding: '1rem' }}>
        {isLoading ? (
          <div className="empty-state">{t('common.loading')}</div>
        ) : !data || data.items.length === 0 ? (
          <div className="empty-state">{t('fin.in.none')}</div>
        ) : (
          <EntryTable
            entries={data.items}
            variant="income"
            actions={(e) =>
              canReverse(e) && (
                <button className="btn btn-ghost" style={{ fontSize: '0.75rem' }} onClick={() => setReversing(e)}>
                  <Undo2 size={14} /> {t('fin.reverse')}
                </button>
              )
            }
          />
        )}
        <Pagination page={page} total={data?.total || 0} onPageChange={setPage} />
      </div>
      {adding && <IncomeModal onClose={() => setAdding(false)} onDone={done(t('fin.in.recorded'))} />}
      {reversing && <ReverseEntryModal entry={reversing} onClose={() => setReversing(null)} onDone={done(t('fin.reversalPosted'))} />}
    </div>
  );
};
