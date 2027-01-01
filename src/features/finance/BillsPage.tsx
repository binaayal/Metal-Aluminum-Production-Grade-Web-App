import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useOutletContext } from 'react-router-dom';
import { CalendarClock, FileText, Plus, Repeat, Truck } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { ToastMessage } from '../../components/common/Toast';
import { useAuth } from '../../context/AuthContext';
import { invalidateAfter } from '../../api/invalidation';
import { localDate } from '../../api/dates';
import { formatETB, formatSantim, newIdempotencyKey, parseETB } from '../../api/money';
import * as financeApi from '../../api/finance';
import type { DueItem, SupplierBill } from '../../api/finance';
import { Money } from './EntryTable';
import { ReceiptPicker } from './ReceiptPicker';
import { t } from '../../i18n';
import { statusLabel } from '../../i18n/labels';
import { formatDate, formatMonth } from '../../i18n/format';
import { DateInput, MonthInput } from '../../components/common/DateInput';

type Prefill = { supplierId?: string; categoryId?: string; subcategoryId?: string; recurringBillId?: string; periodMonth?: string; dueDate?: string };

const STATUS_BADGE: Record<SupplierBill['status'], string> = { open: 'badge-pending', overdue: 'badge-cancelled', paid: 'badge-completed', voided: 'badge-on_hold' };

const BillModal: React.FC<{ prefill?: Prefill; onClose: () => void; onDone: () => void }> = ({ prefill = {}, onClose, onDone }) => {
  const { data: suppliers = [] } = useQuery({ queryKey: ['finance', 'suppliers'], queryFn: () => financeApi.getSuppliers() });
  const { data: categories = [] } = useQuery({ queryKey: ['finance', 'categories'], queryFn: () => financeApi.getCategories() });
  const [supplierId, setSupplierId] = useState(prefill.supplierId ?? '');
  const [categoryId, setCategoryId] = useState(prefill.categoryId ?? '');
  const [subcategoryId, setSubcategoryId] = useState(prefill.subcategoryId ?? '');
  const [amountText, setAmountText] = useState('');
  // A scheduled bill entered late must not default to today (after its own due date):
  // default to the first day of the month it falls due in
  const [billDate, setBillDate] = useState(prefill.dueDate ? `${prefill.dueDate.slice(0, 7)}-01` : localDate(0));
  const [dueDate, setDueDate] = useState(prefill.dueDate ?? localDate(14));
  const [reference, setReference] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey] = useState(newIdempotencyKey);
  const category = useMemo(() => categories.find((c) => c.id === categoryId), [categories, categoryId]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseETB(amountText);
    if (!amount) return setError(t('bills.amountInvalid'));
    setSubmitting(true);
    setError('');
    try {
      await financeApi.createBill({
        supplierId,
        categoryId,
        subcategoryId,
        amount,
        billDate,
        dueDate,
        reference: reference || undefined,
        description: description || undefined,
        recurringBillId: prefill.recurringBillId,
        periodMonth: prefill.periodMonth,
        idempotencyKey
      });
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={prefill.periodMonth ? t('bills.enterFor', { month: formatMonth(prefill.periodMonth) }) : t('bills.enterTitle')}>
      <p className="form-hint" style={{ marginBottom: '1rem' }}>
        {t('bills.hint')}
      </p>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <div className="form-group">
          <label className="form-label" htmlFor="bill-supplier">{t('common.supplier')}</label>
          <select id="bill-supplier" className="form-select" required value={supplierId} onChange={(e) => setSupplierId(e.target.value)} disabled={!!prefill.recurringBillId}>
            <option value="">{t('bills.chooseSupplier')}</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="bill-category">{t('common.category')}</label>
            <select id="bill-category" className="form-select" required value={categoryId} disabled={!!prefill.recurringBillId} onChange={(e) => { setCategoryId(e.target.value); setSubcategoryId(''); }}>
              <option value="">{t('fin.out.chooseCategoryOption')}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="bill-subcategory">{t('common.subcategory')}</label>
            <select id="bill-subcategory" className="form-select" required value={subcategoryId} disabled={!category || !!prefill.recurringBillId} onChange={(e) => setSubcategoryId(e.target.value)}>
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
            <label className="form-label" htmlFor="bill-amount">{t('orders.pay.amount', { currency: t('common.currency') })}</label>
            <input id="bill-amount" className="form-input" inputMode="decimal" required placeholder="0.00" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="bill-ref">{t('bills.reference')}</label>
            <input id="bill-ref" className="form-input" placeholder={t('purchasing.bill.invoiceNo')} value={reference} onChange={(e) => setReference(e.target.value)} />
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="bill-date">{t('bills.billDate')}</label>
            <DateInput id="bill-date" className="form-input" required value={billDate} onChange={(v) => setBillDate(v)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="bill-due">{t('purchasing.bill.dueDate')}</label>
            <DateInput id="bill-due" className="form-input" required min={billDate} value={dueDate} onChange={(v) => setDueDate(v)} />
          </div>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="bill-desc">{category?.requiresDescription ? t('fin.out.descRequired') : t('fin.out.descOptional')}</label>
          <input id="bill-desc" className="form-input" required={category?.requiresDescription} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? t('common.saving') : t('bills.save')}
          </button>
        </div>
      </form>
    </Modal>
  );
};

export const PayBillModal: React.FC<{ bill: SupplierBill; onClose: () => void; onDone: () => void }> = ({ bill, onClose, onDone }) => {
  const { user } = useAuth();
  const { data: accounts = [] } = useQuery({ queryKey: ['finance', 'account-options'], queryFn: financeApi.getAccountOptions });
  const [amountText, setAmountText] = useState(formatSantim(bill.remaining));
  const [accountId, setAccountId] = useState('');
  const [businessDate, setBusinessDate] = useState(localDate(0));
  const [paidBy, setPaidBy] = useState(user?.name ?? '');
  const [receiptIds, setReceiptIds] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey] = useState(newIdempotencyKey);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseETB(amountText);
    if (!amount) return setError(t('bills.pay.amountRequired'));
    if (amount > bill.remaining) return setError(t('bills.pay.tooMuch', { amount: formatETB(bill.remaining) }));
    setSubmitting(true);
    setError('');
    try {
      await financeApi.payBill(bill.id, { amount, accountId, businessDate, paidBy, receiptIds, idempotencyKey });
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <Modal isOpen onClose={onClose} title={t('bills.pay.title', { supplier: bill.supplierName })}>
      <p className="form-hint" style={{ marginBottom: '1rem' }}>
        {t('bills.pay.hint', { amount: formatETB(bill.amount), paid: formatETB(bill.paid), left: formatETB(bill.remaining) })}
      </p>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="pay-amount">{t('orders.pay.amount', { currency: t('common.currency') })}</label>
            <input id="pay-amount" className="form-input" inputMode="decimal" required value={amountText} onChange={(e) => setAmountText(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="pay-date">{t('fin.out.datePaid')}</label>
            <DateInput id="pay-date" className="form-input" required value={businessDate} onChange={(v) => setBusinessDate(v)} />
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="pay-account">{t('fin.entry.paidFrom')}</label>
            <select id="pay-account" className="form-select" required value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">{t('orders.pay.chooseAccountOption')}</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="pay-by">{t('fin.out.paidBy')}</label>
            <input id="pay-by" className="form-input" required minLength={2} value={paidBy} onChange={(e) => setPaidBy(e.target.value)} />
          </div>
        </div>
        <ReceiptPicker receiptIds={receiptIds} onChange={setReceiptIds} />
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? t('fin.claims.paying') : t('orders.pay.submit')}
          </button>
        </div>
      </form>
    </Modal>
  );
};

const VoidBillModal: React.FC<{ bill: SupplierBill; onClose: () => void; onDone: () => void }> = ({ bill, onClose, onDone }) => {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  return (
    <Modal isOpen onClose={onClose} title={t('bills.void.title')}>
      {error && <div className="form-error-banner">{error}</div>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          financeApi.voidBill(bill.id, reason).then(() => { onDone(); onClose(); }, (err) => setError(err.message));
        }}
      >
        <div className="form-group">
          <label className="form-label" htmlFor="void-reason">{t('bills.void.why')}</label>
          <textarea id="void-reason" className="form-input" rows={2} required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-danger">{t('bills.void.submit')}</button>
        </div>
      </form>
    </Modal>
  );
};

const RecurringModal: React.FC<{ onClose: () => void; onDone: () => void }> = ({ onClose, onDone }) => {
  const { data: suppliers = [] } = useQuery({ queryKey: ['finance', 'suppliers'], queryFn: () => financeApi.getSuppliers() });
  const { data: categories = [] } = useQuery({ queryKey: ['finance', 'categories'], queryFn: () => financeApi.getCategories() });
  const [name, setName] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [subcategoryId, setSubcategoryId] = useState('');
  const [dueDay, setDueDay] = useState(10);
  const [startMonth, setStartMonth] = useState(localDate(0).slice(0, 7));
  const [error, setError] = useState('');
  const category = categories.find((c) => c.id === categoryId);
  return (
    <Modal isOpen onClose={onClose} title={t('bills.rec.title')}>
      <p className="form-hint" style={{ marginBottom: '1rem' }}>
        {t('bills.rec.hint')}
      </p>
      {error && <div className="form-error-banner">{error}</div>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          financeApi.createRecurringBill({ name, supplierId, categoryId, subcategoryId, dueDay, startMonth }).then(() => { onDone(); onClose(); }, (err) => setError(err.message));
        }}
      >
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="rec-name">{t('common.name')}</label>
            <input id="rec-name" className="form-input" required minLength={2} placeholder={t('bills.rec.namePlaceholder')} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="rec-supplier">{t('common.supplier')}</label>
            <select id="rec-supplier" className="form-select" required value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">{t('bills.chooseSupplier')}</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="rec-category">{t('common.category')}</label>
            <select id="rec-category" className="form-select" required value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setSubcategoryId(''); }}>
              <option value="">{t('fin.out.chooseCategoryOption')}</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="rec-subcategory">{t('common.subcategory')}</label>
            <select id="rec-subcategory" className="form-select" required disabled={!category} value={subcategoryId} onChange={(e) => setSubcategoryId(e.target.value)}>
              <option value="">{t('fin.out.chooseSubcategoryOption')}</option>
              {(category?.subcategories || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="rec-due">{t('bills.rec.dueDay')}</label>
            <input id="rec-due" type="number" min={1} max={28} className="form-input" required value={dueDay} onChange={(e) => setDueDay(Number(e.target.value))} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="rec-start">{t('bills.rec.startMonth')}</label>
            <MonthInput id="rec-start" required value={startMonth} onChange={setStartMonth} />
          </div>
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-primary">{t('bills.rec.submit')}</button>
        </div>
      </form>
    </Modal>
  );
};

const DueList: React.FC<{ title: string; items: DueItem[]; onPay: (b: SupplierBill) => void; onEnter: (p: Prefill) => void; canEdit: boolean }> = ({ title, items, onPay, onEnter, canEdit }) => (
  <div>
    <h3 className="section-title" style={{ fontSize: '1rem' }}>{title}</h3>
    {items.length === 0 ? (
      <div className="form-hint" style={{ marginBottom: '1rem' }}>{t('bills.due.none')}</div>
    ) : (
      <div className="data-table-container">
        <table className="data-table responsive-table">
          <thead>
            <tr><th>{t('purchasing.bills.due')}</th><th>{t('common.supplier')}</th><th>{t('bills.what')}</th><th style={{ textAlign: 'right' }}>{t('common.amount')}</th><th></th></tr>
          </thead>
          <tbody>
            {items.map((item) =>
              item.kind === 'bill' ? (
                <tr key={item.bill.id}>
                  <td data-label={t('purchasing.bills.due')}>{formatDate(item.dueDate)}</td>
                  <td data-label={t('common.supplier')} style={{ fontWeight: 600 }}>{item.bill.supplierName}</td>
                  <td data-label={t('bills.what')}>{item.bill.categoryName} / {item.bill.subcategoryName} {item.bill.reference && <span className="form-hint">· {item.bill.reference}</span>}</td>
                  <td data-label={t('common.amount')} style={{ textAlign: 'right' }}><Money santim={item.bill.remaining} /></td>
                  <td style={{ textAlign: 'right' }}>{canEdit && <button className="btn btn-primary" style={{ fontSize: '0.75rem', padding: '0.375rem 0.625rem' }} onClick={() => onPay(item.bill)}>{t('purchasing.bills.pay')}</button>}</td>
                </tr>
              ) : (
                <tr key={`${item.recurring.id}-${item.recurring.periodMonth}`}>
                  <td data-label={t('purchasing.bills.due')}>{formatDate(item.dueDate)}</td>
                  <td data-label={t('common.supplier')} style={{ fontWeight: 600 }}>{item.recurring.supplierName}</td>
                  <td data-label={t('bills.what')}>{t('bills.due.recurringFor', { name: item.recurring.name, month: formatMonth(item.recurring.periodMonth) })} <span className="badge badge-pending">{t('bills.due.notEntered')}</span></td>
                  <td data-label={t('common.amount')} style={{ textAlign: 'right' }}><span className="form-hint">{t('bills.due.enterActual')}</span></td>
                  <td style={{ textAlign: 'right' }}>
                    {canEdit && (
                      <button
                        className="btn btn-secondary"
                        style={{ fontSize: '0.75rem', padding: '0.375rem 0.625rem' }}
                        onClick={() => onEnter({ supplierId: item.recurring.supplierId, categoryId: item.recurring.categoryId, subcategoryId: item.recurring.subcategoryId, recurringBillId: item.recurring.id, periodMonth: item.recurring.periodMonth, dueDate: item.dueDate })}
                      >
                        {t('bills.enter')}
                      </button>
                    )}
                  </td>
                </tr>
              )
            )}
          </tbody>
        </table>
      </div>
    )}
  </div>
);

export const BillsPage: React.FC = () => {
  const { can } = useAuth();
  const { setToast } = useOutletContext<{ setToast: (t: ToastMessage) => void }>();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'due' | 'bills' | 'suppliers' | 'recurring'>('due');
  const [statusFilter, setStatusFilter] = useState<'unpaid' | 'paid' | 'voided' | ''>('unpaid');
  const [billModal, setBillModal] = useState<Prefill | null>(null);
  const [paying, setPaying] = useState<SupplierBill | null>(null);
  const [voiding, setVoiding] = useState<SupplierBill | null>(null);
  const [addingRecurring, setAddingRecurring] = useState(false);
  const [supplierName, setSupplierName] = useState('');
  const canEdit = can('addMoney');

  const { data: due } = useQuery({ queryKey: ['finance', 'bills', 'due'], queryFn: financeApi.getDueBills, staleTime: 30_000 });
  const { data: bills = [] } = useQuery({ queryKey: ['finance', 'bills', statusFilter], queryFn: () => financeApi.getBills({ status: statusFilter || undefined }), enabled: tab === 'bills' });
  const { data: suppliers = [] } = useQuery({ queryKey: ['finance', 'suppliers', 'all'], queryFn: () => financeApi.getSuppliers(true), enabled: tab === 'suppliers' });
  const { data: recurring = [] } = useQuery({ queryKey: ['finance', 'recurring', 'all'], queryFn: () => financeApi.getRecurringBills(true), enabled: tab === 'recurring' });

  const done = (title: string) => () => {
    invalidateAfter(queryClient, 'finance');
    setToast({ id: Date.now().toString(), type: 'success', title, message: t('fin.savedMessage') });
  };
  const fail = (err: any) => setToast({ id: Date.now().toString(), type: 'error', title: t('common.notSaved'), message: err.message });

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title"><Truck size={24} color="#c084fc" /> {t('bills.title')}</h1>
          <p className="page-subtitle">{t('bills.subtitle')}</p>
        </div>
        {canEdit && (
          <div className="page-actions">
            <button className="btn btn-primary" onClick={() => setBillModal({})}><Plus size={16} /> {t('bills.enter')}</button>
          </div>
        )}
      </div>

      <div className="tabs" role="tablist">
        {([['due', 'bills.tab.due', CalendarClock], ['bills', 'bills.tab.all', FileText], ['suppliers', 'bills.tab.suppliers', Truck], ['recurring', 'bills.tab.recurring', Repeat]] as const).map(([id, label, Icon]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={`btn ${tab === id ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab(id)}>
            <Icon size={14} /> {t(label)}
            {id === 'due' && due && due.overdue.length > 0 && <span className="badge badge-cancelled" style={{ marginLeft: '0.25rem' }}>{due.overdue.length}</span>}
          </button>
        ))}
      </div>

      <div className="glass-panel" style={{ padding: '1rem' }}>
        {tab === 'due' && due && (
          <>
            <DueList title={t('bills.overdueAsOf', { date: formatDate(due.today) })} items={due.overdue} onPay={setPaying} onEnter={setBillModal} canEdit={canEdit} />
            <DueList title={t('bills.dueSoon')} items={due.dueSoon} onPay={setPaying} onEnter={setBillModal} canEdit={canEdit} />
          </>
        )}

        {tab === 'bills' && (
          <>
            <div style={{ marginBottom: '1rem' }}>
              <select className="form-select" aria-label={t('bills.statusFilter')} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)} style={{ width: '180px' }}>
                <option value="unpaid">{t('bills.filter.unpaid')}</option>
                <option value="paid">{t('bills.filter.paid')}</option>
                <option value="voided">{t('bills.filter.void')}</option>
                <option value="">{t('common.all')}</option>
              </select>
            </div>
            {bills.length === 0 ? (
              <div className="empty-state">{t('bills.none')}</div>
            ) : (
              <div className="data-table-container">
                <table className="data-table responsive-table">
                  <thead>
                    <tr><th>{t('purchasing.bills.due')}</th><th>{t('common.supplier')}</th><th>{t('bills.what')}</th><th style={{ textAlign: 'right' }}>{t('common.amount')}</th><th style={{ textAlign: 'right' }}>{t('bills.left')}</th><th>{t('common.status')}</th><th></th></tr>
                  </thead>
                  <tbody>
                    {bills.map((b) => (
                      <tr key={b.id}>
                        <td data-label={t('purchasing.bills.due')}>{formatDate(b.dueDate)}</td>
                        <td data-label={t('common.supplier')} style={{ fontWeight: 600 }}>{b.supplierName}</td>
                        <td data-label={t('bills.what')}>
                          {b.categoryName} / {b.subcategoryName}
                          <div className="form-hint">{[b.reference, b.periodMonth && t('bills.period', { month: formatMonth(b.periodMonth) }), b.voidReason && t('bills.voidReason', { reason: b.voidReason })].filter(Boolean).join(' · ')}</div>
                        </td>
                        <td data-label={t('common.amount')} style={{ textAlign: 'right' }}><Money santim={b.amount} /></td>
                        <td data-label={t('bills.left')} style={{ textAlign: 'right' }}><Money santim={b.remaining} /></td>
                        <td data-label={t('common.status')}><span className={`badge ${STATUS_BADGE[b.status]}`}>{statusLabel(b.status)}</span></td>
                        <td style={{ textAlign: 'right' }}>
                          {canEdit && (b.status === 'open' || b.status === 'overdue') && (
                            <span style={{ display: 'inline-flex', gap: '0.25rem' }}>
                              <button className="btn btn-primary" style={{ fontSize: '0.75rem', padding: '0.375rem 0.625rem' }} onClick={() => setPaying(b)}>{t('purchasing.bills.pay')}</button>
                              {b.paid === 0 && <button className="btn btn-ghost" style={{ fontSize: '0.75rem' }} onClick={() => setVoiding(b)}>{t('bills.void')}</button>}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {tab === 'suppliers' && (
          <>
            {canEdit && (
              <form
                style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' }}
                onSubmit={(e) => {
                  e.preventDefault();
                  financeApi.createSupplier({ name: supplierName }).then(() => { setSupplierName(''); done(t('bills.supplierAdded'))(); }, fail);
                }}
              >
                <input className="form-input" aria-label={t('bills.newSupplier')} placeholder={t('bills.newSupplier')} required minLength={2} value={supplierName} onChange={(e) => setSupplierName(e.target.value)} style={{ maxWidth: '320px' }} />
                <button type="submit" className="btn btn-secondary"><Plus size={14} /> {t('bills.addSupplier')}</button>
              </form>
            )}
            {suppliers.length === 0 ? (
              <div className="empty-state">{t('bills.noSuppliers')}</div>
            ) : (
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.5rem' }}>
                {suppliers.map((s) => (
                  <li key={s.id} className="category-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', opacity: s.active ? 1 : 0.6 }}>
                    <span style={{ fontWeight: 600 }}>{s.name}</span>
                    {canEdit && (
                      <button className="btn btn-ghost" style={{ fontSize: '0.75rem' }} onClick={() => financeApi.updateSupplier(s.id, { active: !s.active }).then(done(s.active ? t('bills.supplierDeactivated') : t('bills.supplierReactivated')), fail)}>
                        {s.active ? t('admin.deactivate') : t('admin.reactivate')}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        {tab === 'recurring' && (
          <>
            {canEdit && (
              <button className="btn btn-secondary" style={{ marginBottom: '1rem' }} onClick={() => setAddingRecurring(true)}>
                <Plus size={14} /> {t('bills.rec.add')}
              </button>
            )}
            {recurring.length === 0 ? (
              <div className="empty-state">{t('bills.rec.none')}</div>
            ) : (
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.5rem' }}>
                {recurring.map((r) => (
                  <li key={r.id} className="category-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', opacity: r.active ? 1 : 0.6 }}>
                    <span>
                      <strong>{r.name}</strong> <span className="form-hint">{t('bills.rec.line', { supplier: r.supplierName, category: r.categoryName, subcategory: r.subcategoryName, day: r.dueDay, month: formatMonth(r.startMonth) })}</span>
                    </span>
                    {canEdit && (
                      <button className="btn btn-ghost" style={{ fontSize: '0.75rem' }} onClick={() => financeApi.setRecurringActive(r.id, !r.active).then(done(t('bills.rec.updated')), fail)}>
                        {r.active ? t('bills.rec.stop') : t('bills.rec.resume')}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>

      {billModal && <BillModal prefill={billModal} onClose={() => setBillModal(null)} onDone={done(t('bills.saved'))} />}
      {paying && <PayBillModal bill={paying} onClose={() => setPaying(null)} onDone={done(t('orders.pay.recorded'))} />}
      {voiding && <VoidBillModal bill={voiding} onClose={() => setVoiding(null)} onDone={done(t('bills.voided'))} />}
      {addingRecurring && <RecurringModal onClose={() => setAddingRecurring(false)} onDone={done(t('bills.rec.added'))} />}
    </div>
  );
};
