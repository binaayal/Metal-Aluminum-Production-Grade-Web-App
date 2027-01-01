import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useOutletContext } from 'react-router-dom';
import { ArrowUpCircle, Paperclip, Plus, Undo2 } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { Pagination } from '../../components/common/Pagination';
import { ToastMessage } from '../../components/common/Toast';
import { useAuth } from '../../context/AuthContext';
import { invalidateAfter } from '../../api/invalidation';
import { localDate } from '../../api/dates';
import { newIdempotencyKey, parseETB } from '../../api/money';
import * as financeApi from '../../api/finance';
import type { EntryStatus, FinanceEntry } from '../../api/finance';
import { EntryTable } from './EntryTable';
import { ReceiptPicker } from './ReceiptPicker';
import { ReverseEntryModal } from './ReverseEntryModal';
import { t, type MessageKey } from '../../i18n';
import { DateInput } from '../../components/common/DateInput';

export const ExpenseModal: React.FC<{ onClose: () => void; onDone: (entry: FinanceEntry) => void }> = ({ onClose, onDone }) => {
  const { user } = useAuth();
  const { data: accounts = [] } = useQuery({ queryKey: ['finance', 'account-options'], queryFn: financeApi.getAccountOptions });
  const { data: categories = [] } = useQuery({ queryKey: ['finance', 'categories'], queryFn: () => financeApi.getCategories() });
  const { data: suppliers = [] } = useQuery({ queryKey: ['finance', 'suppliers'], queryFn: () => financeApi.getSuppliers() });
  const [supplierId, setSupplierId] = useState('');
  const [overBudget, setOverBudget] = useState<string | null>(null); // server's explanation when the owner must give a reason
  const [overBudgetReason, setOverBudgetReason] = useState('');
  const [accountId, setAccountId] = useState('');
  const [reimburse, setReimburse] = useState(false); // spent their own money: paid back later
  const [amountText, setAmountText] = useState('');
  const [businessDate, setBusinessDate] = useState(localDate(0));
  const [categoryId, setCategoryId] = useState('');
  const [subcategoryId, setSubcategoryId] = useState('');
  const [paidBy, setPaidBy] = useState(user?.name ?? '');
  const [description, setDescription] = useState('');
  const [receiptIds, setReceiptIds] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey] = useState(newIdempotencyKey);

  const category = useMemo(() => categories.find((c) => c.id === categoryId), [categories, categoryId]);
  const isStaff = user?.role === 'staff';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseETB(amountText);
    if (!amount) return setError(t('fin.out.amountInvalid'));
    if (!reimburse && !accountId) return setError(t('fin.out.chooseAccount'));
    if (!categoryId || !subcategoryId) return setError(t('fin.out.chooseCategory'));
    if (category?.requiresDescription && !description.trim()) return setError(t('fin.out.describe', { category: category.name }));
    if (overBudget && overBudgetReason.trim().length < 3) return setError(t('fin.out.overReasonRequired'));
    setSubmitting(true);
    setError('');
    try {
      const entry = await financeApi.createExpense({
        amount,
        businessDate,
        accountId: reimburse ? undefined : accountId,
        reimburse: reimburse || undefined,
        categoryId,
        subcategoryId,
        supplierId: supplierId || undefined,
        paidBy,
        description: description || undefined,
        receiptIds,
        overBudgetReason: overBudgetReason.trim() || undefined,
        idempotencyKey
      });
      onDone(entry);
      onClose();
    } catch (err: any) {
      if (err.code === 'OVER_BUDGET') {
        setOverBudget(err.message);
        setError('');
        return;
      }
      setError(err.message || t('fin.out.failed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={isStaff ? t('fin.out.submitTitle') : t('fin.out.recordTitle')}>
      {isStaff && <p className="form-hint" style={{ marginBottom: '1rem' }}>{t('fin.out.staffHint')}</p>}
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="ex-amount">{t('orders.pay.amount', { currency: t('common.currency') })}</label>
            <input id="ex-amount" className="form-input" inputMode="decimal" required placeholder="0.00" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="ex-date">{reimburse ? t('fin.out.dateSpent') : t('fin.out.datePaid')}</label>
            <DateInput id="ex-date" className="form-input" required value={businessDate} onChange={(v) => setBusinessDate(v)} />
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="ex-category">{t('common.category')}</label>
            <select
              id="ex-category"
              className="form-select"
              required
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setSubcategoryId('');
              }}
            >
              <option value="">{t('fin.out.chooseCategoryOption')}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="ex-subcategory">{t('common.subcategory')}</label>
            <select id="ex-subcategory" className="form-select" required disabled={!category} value={subcategoryId} onChange={(e) => setSubcategoryId(e.target.value)}>
              <option value="">{t('fin.out.chooseSubcategoryOption')}</option>
              {(category?.subcategories || []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="ex-account">{t('fin.entry.paidFrom')}</label>
            {reimburse ? (
              <div className="form-hint" style={{ paddingTop: '0.5rem' }}>{t('fin.out.ownMoneyHint')}</div>
            ) : (
              <select id="ex-account" className="form-select" required value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                <option value="">{t('orders.pay.chooseAccountOption')}</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            )}
            <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginTop: '0.5rem', fontSize: '0.8125rem', cursor: 'pointer' }}>
              <input id="ex-reimburse" type="checkbox" checked={reimburse} onChange={(e) => setReimburse(e.target.checked)} />
              {t('fin.out.ownMoney')}
            </label>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="ex-paidby">{t('fin.out.paidBy')}</label>
            <input id="ex-paidby" className="form-input" required minLength={2} value={paidBy} onChange={(e) => setPaidBy(e.target.value)} />
          </div>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="ex-supplier">{t('fin.out.supplier')}</label>
          <select id="ex-supplier" className="form-select" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">{t('common.none')}</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="ex-desc">{category?.requiresDescription ? t('fin.out.descRequired') : t('fin.out.descOptional')}</label>
          <input id="ex-desc" className="form-input" required={category?.requiresDescription} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <ReceiptPicker receiptIds={receiptIds} onChange={setReceiptIds} />
        {overBudget && (
          <div className="form-group warning-box">
            <p style={{ marginBottom: '0.5rem' }}>{overBudget}</p>
            <label className="form-label" htmlFor="ex-overbudget">{t('fin.out.overReason')}</label>
            <textarea id="ex-overbudget" className="form-input" rows={2} required value={overBudgetReason} onChange={(e) => setOverBudgetReason(e.target.value)} />
          </div>
        )}
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? t('common.saving') : isStaff ? t('fin.out.submitApproval') : overBudget ? t('fin.out.postOver') : t('fin.out.recordTitle')}
          </button>
        </div>
      </form>
    </Modal>
  );
};

const AttachReceiptModal: React.FC<{ entry: FinanceEntry; onClose: () => void; onDone: () => void }> = ({ entry, onClose, onDone }) => {
  const [receiptIds, setReceiptIds] = useState<string[]>([]);
  const [error, setError] = useState('');
  const save = async () => {
    try {
      await financeApi.attachReceipts(entry.id, receiptIds);
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    }
  };
  return (
    <Modal isOpen onClose={onClose} title={t('fin.out.attachTitle')}>
      <p className="form-hint" style={{ marginBottom: '1rem' }}>
        {t('fin.out.attachHint')}
      </p>
      {error && <div className="form-error-banner">{error}</div>}
      <ReceiptPicker receiptIds={receiptIds} onChange={setReceiptIds} max={5 - entry.receiptIds.length} />
      <div className="form-actions">
        <button className="btn btn-secondary" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button className="btn btn-primary" disabled={receiptIds.length === 0} onClick={save}>
          {t('fin.out.attach')}
        </button>
      </div>
    </Modal>
  );
};

const STATUS_FILTERS: Array<[EntryStatus | '', MessageKey]> = [
  ['', 'common.all'],
  ['pending', 'fin.out.filter.pending'],
  ['approved', 'fin.out.filter.approved'],
  ['posted', 'fin.out.filter.posted'],
  ['rejected', 'fin.out.filter.rejected']
];

export const MoneyOutPage: React.FC = () => {
  const { user, can } = useAuth();
  const { setToast } = useOutletContext<{ setToast: (t: ToastMessage) => void }>();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const [adding, setAdding] = useState(false);
  const [reversing, setReversing] = useState<FinanceEntry | null>(null);
  const [attaching, setAttaching] = useState<FinanceEntry | null>(null);
  const [status, setStatus] = useState<EntryStatus | ''>('');
  const isStaff = user?.role === 'staff';

  const { data, isLoading } = useQuery({
    queryKey: ['finance', 'entries', 'expense', status, page],
    queryFn: () => financeApi.getEntries({ kind: 'expense', status: status || undefined, page }),
    staleTime: 30_000
  });

  const done = (title: string) => () => {
    invalidateAfter(queryClient, 'finance');
    setToast({ id: Date.now().toString(), type: 'success', title, message: t('fin.savedMessage') });
  };
  const canReverse = (e: FinanceEntry) =>
    can('approveFinance') && e.status === 'posted' && !e.reversalOfId && !e.reversedById && (user?.role === 'owner' || e.createdBy !== user?.id);
  const canAttach = (e: FinanceEntry) => e.status !== 'rejected' && !e.reversalOfId && e.receiptIds.length < 5 && (can('viewFinance') || e.createdBy === user?.id);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">
            <ArrowUpCircle size={24} color="#f87171" /> {isStaff ? t('fin.out.myTitle') : t('fin.out.title')}
          </h1>
          <p className="page-subtitle">
            {isStaff ? t('fin.out.mySubtitle') : t('fin.out.subtitle')}
          </p>
        </div>
        {can('addExpense') && (
          <div className="page-actions">
            <button className="btn btn-primary" onClick={() => setAdding(true)}>
              <Plus size={16} /> {isStaff ? t('fin.out.submitExpense') : t('fin.out.recordTitle')}
            </button>
          </div>
        )}
      </div>
      <div className="tabs" role="tablist" aria-label={t('common.status')}>
        {STATUS_FILTERS.map(([value, label]) => (
          <button
            key={value}
            role="tab"
            aria-selected={status === value}
            className={`btn ${status === value ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => {
              setStatus(value);
              setPage(0);
            }}
          >
            {t(label)}
          </button>
        ))}
      </div>
      <div className="glass-panel" style={{ padding: '1rem' }}>
        {isLoading ? (
          <div className="empty-state">{t('common.loading')}</div>
        ) : !data || data.items.length === 0 ? (
          <div className="empty-state">{status ? t('fin.out.noneStatus') : t('fin.out.none')}</div>
        ) : (
          <EntryTable
            entries={data.items}
            variant="expense"
            actions={(e) => (
              <span style={{ display: 'inline-flex', gap: '0.25rem' }}>
                {canAttach(e) && (
                  <button className="btn btn-ghost" style={{ fontSize: '0.75rem' }} onClick={() => setAttaching(e)}>
                    <Paperclip size={14} /> {t('fin.out.receipt')}
                  </button>
                )}
                {canReverse(e) && (
                  <button className="btn btn-ghost" style={{ fontSize: '0.75rem' }} onClick={() => setReversing(e)}>
                    <Undo2 size={14} /> {t('fin.reverse')}
                  </button>
                )}
              </span>
            )}
          />
        )}
        <Pagination page={page} total={data?.total || 0} onPageChange={setPage} />
      </div>
      {adding && (
        <ExpenseModal
          onClose={() => setAdding(false)}
          onDone={(entry) => {
            invalidateAfter(queryClient, 'finance');
            const toOwner = !isStaff && entry.status === 'pending';
            setToast({
              id: Date.now().toString(),
              type: toOwner ? 'info' : 'success',
              title: isStaff ? t('fin.out.submitted') : toOwner ? t('fin.out.sentToOwner') : t('fin.out.recorded'),
              message: toOwner ? t('fin.out.overBudgetWaits') : t('fin.savedMessage')
            });
          }}
        />
      )}
      {reversing && <ReverseEntryModal entry={reversing} onClose={() => setReversing(null)} onDone={done(t('fin.reversalPosted'))} />}
      {attaching && <AttachReceiptModal entry={attaching} onClose={() => setAttaching(null)} onDone={done(t('fin.out.receiptAttached'))} />}
    </div>
  );
};
