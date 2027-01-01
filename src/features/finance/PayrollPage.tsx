import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useOutletContext } from 'react-router-dom';
import { Banknote, HandCoins, History, Pencil, Plus, Users } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { ToastMessage } from '../../components/common/Toast';
import { DateInput } from '../../components/common/DateInput';
import { useAuth } from '../../context/AuthContext';
import { invalidateAfter } from '../../api/invalidation';
import { localDate } from '../../api/dates';
import { formatETB, newIdempotencyKey, parseETB } from '../../api/money';
import * as financeApi from '../../api/finance';
import * as payrollApi from '../../api/payroll';
import type { PayPeriod, Worker } from '../../api/payroll';
import { t } from '../../i18n';
import { formatDate } from '../../i18n/format';

// Payroll and advances (S.3): workers, advances given before pay day, and pay that deducts them

const santimText = (santim: number) => (santim / 100).toFixed(2);

/** Shown when the owner must give a reason for going over the salary budget. */
const OverBudget: React.FC<{ message: string; reason: string; setReason: (v: string) => void; id: string }> = ({ message, reason, setReason, id }) => (
  <div className="form-group warning-box">
    <p style={{ marginBottom: '0.5rem' }}>{message}</p>
    <label className="form-label" htmlFor={id}>{t('fin.out.overReason')}</label>
    <textarea id={id} className="form-input" rows={2} required value={reason} onChange={(e) => setReason(e.target.value)} />
  </div>
);

const AccountSelect: React.FC<{ id: string; value: string; onChange: (v: string) => void; required?: boolean }> = ({ id, value, onChange, required }) => {
  const { data: accounts = [] } = useQuery({ queryKey: ['finance', 'accounts'], queryFn: financeApi.getAccounts, staleTime: 30_000 });
  return (
    <select id={id} className="form-select" required={required} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{t('orders.pay.chooseAccount')}</option>
      {accounts.filter((a) => a.active).map((a) => (
        <option key={a.id} value={a.id}>{a.name}{a.holderName ? ` · ${a.holderName}` : ''}</option>
      ))}
    </select>
  );
};

const WorkerModal: React.FC<{ worker?: Worker; onClose: () => void; onDone: () => void }> = ({ worker, onClose, onDone }) => {
  const [name, setName] = useState(worker?.name ?? '');
  const [phone, setPhone] = useState(worker?.phone ?? '');
  const [payPeriod, setPayPeriod] = useState<PayPeriod>(worker?.payPeriod ?? 'weekly');
  const [rateText, setRateText] = useState(worker ? santimText(worker.rate) : '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const rate = parseETB(rateText);
    if (!rate) return setError(t('orders.pay.amountInvalid'));
    setSaving(true);
    setError('');
    try {
      const input = { name, phone: phone || null, payPeriod, rate };
      if (worker) await payrollApi.updateWorker(worker.id, input);
      else await payrollApi.createWorker(input);
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal isOpen onClose={onClose} title={worker ? t('payroll.editTitle') : t('payroll.addTitle')}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="w-name">{t('common.name')}</label>
            <input id="w-name" className="form-input" required minLength={2} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="w-phone">{t('payroll.phone')}</label>
            <input id="w-phone" className="form-input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="w-period">{t('payroll.paidEvery')}</label>
            <select id="w-period" className="form-select" value={payPeriod} onChange={(e) => setPayPeriod(e.target.value as PayPeriod)}>
              <option value="weekly">{t('payroll.weekly')}</option>
              <option value="monthly">{t('payroll.monthly')}</option>
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="w-rate">{t('payroll.rate', { currency: t('common.currency') })}</label>
            <input id="w-rate" className="form-input" inputMode="decimal" required placeholder="0.00" value={rateText} onChange={(e) => setRateText(e.target.value)} />
          </div>
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? t('common.saving') : t('common.save')}</button>
        </div>
      </form>
    </Modal>
  );
};

const AdvanceModal: React.FC<{ worker: Worker; onClose: () => void; onDone: () => void }> = ({ worker, onClose, onDone }) => {
  const [amountText, setAmountText] = useState('');
  const [givenOn, setGivenOn] = useState(localDate(0));
  const [accountId, setAccountId] = useState('');
  const [note, setNote] = useState('');
  const [overBudget, setOverBudget] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [idempotencyKey] = useState(newIdempotencyKey);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseETB(amountText);
    if (!amount) return setError(t('orders.pay.amountInvalid'));
    if (overBudget && reason.trim().length < 3) return setError(t('fin.out.overReasonRequired'));
    setSaving(true);
    setError('');
    try {
      await payrollApi.giveAdvance(worker.id, { amount, givenOn, accountId, note: note || undefined, overBudgetReason: reason.trim() || undefined, idempotencyKey });
      onDone();
      onClose();
    } catch (err: any) {
      if (err.code === 'OVER_BUDGET') setOverBudget(err.message);
      else setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal isOpen onClose={onClose} title={t('payroll.advanceTitle', { name: worker.name })}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="adv-amount">{t('orders.pay.amount', { currency: t('common.currency') })}</label>
            <input id="adv-amount" className="form-input" inputMode="decimal" required placeholder="0.00" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="adv-date">{t('payroll.givenOn')}</label>
            <DateInput id="adv-date" required max={localDate(0)} value={givenOn} onChange={setGivenOn} />
          </div>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="adv-account">{t('payroll.fromAccount')}</label>
          <AccountSelect id="adv-account" required value={accountId} onChange={setAccountId} />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="adv-note">{t('payroll.note')}</label>
          <input id="adv-note" className="form-input" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        {worker.outstandingAdvances > 0 && <p className="form-hint">{t('payroll.alreadyOwes', { amount: formatETB(worker.outstandingAdvances) })}</p>}
        {overBudget && <OverBudget id="adv-over" message={overBudget} reason={reason} setReason={setReason} />}
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? t('common.saving') : overBudget ? t('fin.out.postOver') : t('payroll.giveAdvance')}</button>
        </div>
      </form>
    </Modal>
  );
};

const PayModal: React.FC<{ worker: Worker; onClose: () => void; onDone: () => void }> = ({ worker, onClose, onDone }) => {
  const period = payrollApi.currentPeriod(localDate(0), worker.payPeriod);
  const [periodStart, setPeriodStart] = useState(period.start);
  const [periodEnd, setPeriodEnd] = useState(period.end);
  const [grossText, setGrossText] = useState(santimText(worker.rate));
  const [deductText, setDeductText] = useState(santimText(Math.min(worker.outstandingAdvances, worker.rate)));
  const [paidOn, setPaidOn] = useState(localDate(0));
  const [accountId, setAccountId] = useState('');
  const [note, setNote] = useState('');
  const [overBudget, setOverBudget] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [idempotencyKey] = useState(newIdempotencyKey);

  const gross = parseETB(grossText) ?? 0;
  const deduct = deductText.trim() === '' ? 0 : parseETB(deductText) ?? -1;
  const net = gross - Math.max(deduct, 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gross || deduct < 0) return setError(t('orders.pay.amountInvalid'));
    if (deduct > Math.min(gross, worker.outstandingAdvances)) return setError(t('payroll.deductTooMuch', { amount: formatETB(Math.min(gross, worker.outstandingAdvances)) }));
    if (overBudget && reason.trim().length < 3) return setError(t('fin.out.overReasonRequired'));
    setSaving(true);
    setError('');
    try {
      await payrollApi.payWorker(worker.id, {
        gross,
        deduct,
        periodStart,
        periodEnd,
        paidOn,
        accountId: net > 0 ? accountId : undefined,
        note: note || undefined,
        overBudgetReason: reason.trim() || undefined,
        idempotencyKey
      });
      onDone();
      onClose();
    } catch (err: any) {
      if (err.code === 'OVER_BUDGET') setOverBudget(err.message);
      else setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={t('payroll.payTitle', { name: worker.name })}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="pay-from">{t('payroll.periodFrom')}</label>
            <DateInput id="pay-from" required value={periodStart} onChange={setPeriodStart} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="pay-to">{t('payroll.periodTo')}</label>
            <DateInput id="pay-to" required min={periodStart} value={periodEnd} onChange={setPeriodEnd} />
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="pay-gross">{t('payroll.gross', { currency: t('common.currency') })}</label>
            <input id="pay-gross" className="form-input" inputMode="decimal" required value={grossText} onChange={(e) => setGrossText(e.target.value)} />
            <span className="form-hint">{t('payroll.grossHint', { rate: formatETB(worker.rate) })}</span>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="pay-deduct">{t('payroll.deduct', { currency: t('common.currency') })}</label>
            <input id="pay-deduct" className="form-input" inputMode="decimal" value={deductText} onChange={(e) => setDeductText(e.target.value)} />
            <span className="form-hint">{t('payroll.outstanding', { amount: formatETB(worker.outstandingAdvances) })}</span>
          </div>
        </div>
        <div className="info-banner" style={{ fontWeight: 700 }}>{t('payroll.netToPay', { amount: formatETB(Math.max(net, 0)) })}</div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="pay-date">{t('payroll.paidOn')}</label>
            <DateInput id="pay-date" required max={localDate(0)} value={paidOn} onChange={setPaidOn} />
          </div>
          {net > 0 && (
            <div className="form-group">
              <label className="form-label" htmlFor="pay-account">{t('payroll.fromAccount')}</label>
              <AccountSelect id="pay-account" required value={accountId} onChange={setAccountId} />
            </div>
          )}
        </div>
        {net === 0 && gross > 0 && <p className="form-hint">{t('payroll.coveredByAdvances')}</p>}
        <div className="form-group">
          <label className="form-label" htmlFor="pay-note">{t('payroll.note')}</label>
          <input id="pay-note" className="form-input" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        {overBudget && <OverBudget id="pay-over" message={overBudget} reason={reason} setReason={setReason} />}
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? t('common.saving') : overBudget ? t('fin.out.postOver') : t('payroll.pay')}</button>
        </div>
      </form>
    </Modal>
  );
};

const HistoryPanel: React.FC<{ worker: Worker; canWrite: boolean; onChanged: () => void }> = ({ worker, canWrite, onChanged }) => {
  const { data: records = [], isLoading } = useQuery({ queryKey: ['finance', 'payroll', worker.id], queryFn: () => payrollApi.getRecords(worker.id) });
  const [error, setError] = useState('');
  const cancel = async (id: string) => {
    const reason = window.prompt(t('payroll.cancelReason'));
    if (!reason || reason.trim().length < 3) return;
    try {
      await payrollApi.voidPay(id, reason.trim());
      onChanged();
    } catch (err: any) {
      setError(err.message);
    }
  };
  const status = (r: payrollApi.PayrollRecord) =>
    r.voidReason ? t(`payroll.void.${r.voidReason}`) : r.kind === 'void' ? t('payroll.void.record') : r.entryStatus === 'pending' ? t('payroll.waitsApproval') : r.entryId ? t('payroll.paidFrom', { account: r.accountName ?? '' }) : t('payroll.noMoneyMoved');
  if (isLoading) return <div className="empty-state">{t('common.loading')}</div>;
  if (records.length === 0) return <div className="empty-state">{t('payroll.noHistory')}</div>;
  return (
    <>
      {error && <div className="form-error-banner">{error}</div>}
      <table className="data-table responsive-table">
        <thead>
          <tr>
            <th>{t('common.date')}</th>
            <th>{t('payroll.col.what')}</th>
            <th style={{ textAlign: 'right' }}>{t('common.amount')}</th>
            <th>{t('common.status')}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {records.map((r) => (
            <tr key={r.id} style={{ opacity: r.voided || r.kind === 'void' ? 0.55 : 1 }}>
              <td data-label={t('common.date')}>{formatDate(r.paidOn)}</td>
              <td data-label={t('payroll.col.what')}>
                {r.kind === 'advance' ? t('payroll.kind.advance') : r.kind === 'pay' ? t('payroll.kind.pay', { from: formatDate(r.periodStart), to: formatDate(r.periodEnd) }) : t('payroll.kind.void')}
                {r.note && <div className="form-hint">{r.note}</div>}
              </td>
              <td data-label={t('common.amount')} style={{ textAlign: 'right' }}>
                {r.kind === 'pay' ? (
                  <>
                    <div>{formatETB(r.amount)}</div>
                    {r.deducted > 0 && <div className="form-hint">{t('payroll.lessAdvances', { amount: formatETB(r.deducted) })}</div>}
                    <div style={{ fontWeight: 700 }}>{t('payroll.net', { amount: formatETB(r.net) })}</div>
                  </>
                ) : (
                  formatETB(r.amount)
                )}
              </td>
              <td data-label={t('common.status')} className="form-hint">{status(r)}</td>
              <td style={{ textAlign: 'right' }}>
                {canWrite && r.kind === 'pay' && !r.entryId && !r.voided && (
                  <button className="btn btn-ghost" style={{ fontSize: '0.75rem' }} onClick={() => cancel(r.id)}>{t('payroll.cancelPay')}</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="form-hint">{t('payroll.correctHint')}</p>
    </>
  );
};

export const PayrollPage: React.FC = () => {
  const { can } = useAuth();
  const { setToast } = useOutletContext<{ setToast: (t: ToastMessage) => void }>();
  const queryClient = useQueryClient();
  const [modal, setModal] = useState<{ kind: 'add' | 'edit' | 'advance' | 'pay'; worker?: Worker } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const canWrite = can('addMoney');

  const { data: workers = [], isLoading, error } = useQuery({ queryKey: ['finance', 'workers'], queryFn: payrollApi.getWorkers });

  const refresh = () => {
    void invalidateAfter(queryClient, 'finance');
    void queryClient.invalidateQueries({ queryKey: ['finance'] });
  };
  const done = (title: string) => () => {
    refresh();
    setToast({ id: Date.now().toString(), type: 'success', title, message: t('fin.savedMessage') });
  };
  const toggleActive = async (w: Worker) => {
    try {
      await payrollApi.updateWorker(w.id, { active: !w.active });
      refresh();
    } catch (err: any) {
      setToast({ id: Date.now().toString(), type: 'error', title: t('fin.acct.updateFailed'), message: err.message });
    }
  };

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">
            <Users size={24} color="#34d399" /> {t('payroll.title')}
          </h1>
          <p className="page-subtitle">{t('payroll.subtitle')}</p>
        </div>
        {canWrite && (
          <div className="page-actions">
            <button className="btn btn-primary" onClick={() => setModal({ kind: 'add' })}>
              <Plus size={16} /> {t('payroll.addTitle')}
            </button>
          </div>
        )}
      </div>

      {error && <div className="form-error-banner">{(error as Error).message}</div>}
      <div className="glass-panel" style={{ padding: '1rem' }}>
        {isLoading ? (
          <div className="empty-state">{t('common.loading')}</div>
        ) : workers.length === 0 ? (
          <div className="empty-state">{t('payroll.none')}</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table responsive-table">
              <thead>
                <tr>
                  <th>{t('payroll.col.worker')}</th>
                  <th>{t('payroll.col.pay')}</th>
                  <th style={{ textAlign: 'right' }}>{t('payroll.col.advances')}</th>
                  <th>{t('payroll.col.lastPaid')}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {workers.map((w) => (
                  <React.Fragment key={w.id}>
                    <tr style={{ opacity: w.active ? 1 : 0.55 }}>
                      <td data-label={t('payroll.col.worker')} style={{ fontWeight: 600 }}>
                        {w.name} {!w.active && <span className="badge badge-cancelled">{t('common.inactive')}</span>}
                        {w.phone && <div className="form-hint">{w.phone}</div>}
                      </td>
                      <td data-label={t('payroll.col.pay')}>{t(w.payPeriod === 'weekly' ? 'payroll.perWeek' : 'payroll.perMonth', { amount: formatETB(w.rate) })}</td>
                      <td data-label={t('payroll.col.advances')} style={{ textAlign: 'right', fontWeight: 600 }}>
                        <span className={w.outstandingAdvances > 0 ? 'money-negative' : ''}>{formatETB(w.outstandingAdvances)}</span>
                      </td>
                      <td data-label={t('payroll.col.lastPaid')}>
                        {w.lastPay ? t('payroll.lastPaid', { from: formatDate(w.lastPay.periodStart), to: formatDate(w.lastPay.periodEnd) }) : <span className="form-hint">{t('payroll.neverPaid')}</span>}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <span style={{ display: 'inline-flex', gap: '0.25rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          {canWrite && w.active && (
                            <button className="btn btn-ghost" style={{ fontSize: '0.75rem' }} onClick={() => setModal({ kind: 'advance', worker: w })}>
                              <HandCoins size={14} /> {t('payroll.giveAdvance')}
                            </button>
                          )}
                          {canWrite && (
                            <button className="btn btn-secondary" style={{ fontSize: '0.75rem' }} onClick={() => setModal({ kind: 'pay', worker: w })}>
                              <Banknote size={14} /> {t('payroll.pay')}
                            </button>
                          )}
                          <button className="btn btn-ghost" style={{ fontSize: '0.75rem' }} aria-expanded={open === w.id} onClick={() => setOpen(open === w.id ? null : w.id)}>
                            <History size={14} /> {t('payroll.history')}
                          </button>
                          {canWrite && (
                            <button className="btn btn-ghost" style={{ fontSize: '0.75rem' }} aria-label={t('payroll.editFor', { name: w.name })} onClick={() => setModal({ kind: 'edit', worker: w })}>
                              <Pencil size={14} />
                            </button>
                          )}
                          {canWrite && (
                            <button className="btn btn-ghost" style={{ fontSize: '0.75rem' }} onClick={() => toggleActive(w)}>
                              {w.active ? t('admin.deactivate') : t('admin.reactivate')}
                            </button>
                          )}
                        </span>
                      </td>
                    </tr>
                    {open === w.id && (
                      <tr>
                        <td colSpan={5}>
                          <HistoryPanel worker={w} canWrite={canWrite} onChanged={refresh} />
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modal?.kind === 'add' && <WorkerModal onClose={() => setModal(null)} onDone={done(t('payroll.saved'))} />}
      {modal?.kind === 'edit' && modal.worker && <WorkerModal worker={modal.worker} onClose={() => setModal(null)} onDone={done(t('payroll.saved'))} />}
      {modal?.kind === 'advance' && modal.worker && <AdvanceModal worker={modal.worker} onClose={() => setModal(null)} onDone={done(t('payroll.advanceGiven'))} />}
      {modal?.kind === 'pay' && modal.worker && <PayModal worker={modal.worker} onClose={() => setModal(null)} onDone={done(t('payroll.paid'))} />}
    </div>
  );
};
