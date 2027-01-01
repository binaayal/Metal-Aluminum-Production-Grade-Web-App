import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useOutletContext } from 'react-router-dom';
import { ArrowRightLeft, Plus, Undo2, Wallet } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { Pagination } from '../../components/common/Pagination';
import { ToastMessage } from '../../components/common/Toast';
import { useAuth } from '../../context/AuthContext';
import { invalidateAfter } from '../../api/invalidation';
import { localDate } from '../../api/dates';
import { formatETB, newIdempotencyKey, parseETB } from '../../api/money';
import * as financeApi from '../../api/finance';
import type { AccountType, FinanceAccount, FinanceEntry } from '../../api/finance';
import { ReverseEntryModal } from './ReverseEntryModal';
import { t } from '../../i18n';
import { formatDate } from '../../i18n/format';
import { DateInput } from '../../components/common/DateInput';

const Money: React.FC<{ santim: number }> = ({ santim }) => (
  <span className={`money ${santim < 0 ? 'money-negative' : ''}`}>{formatETB(santim)}</span>
);

const AddAccountModal: React.FC<{ partners: financeApi.Partner[]; canSetHolder: boolean; onClose: () => void; onDone: () => void }> = ({ partners, canSetHolder, onClose, onDone }) => {
  const [name, setName] = useState('');
  const [holderId, setHolderId] = useState('');
  const [type, setType] = useState<AccountType>('cash');
  const [opening, setOpening] = useState('0.00');
  const [openingDate, setOpeningDate] = useState(localDate(0));
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const openingBalance = parseETB(opening, { allowNegative: true });
    if (openingBalance === null) {
      setError(t('fin.acct.openingInvalid'));
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await financeApi.createAccount({ name, type, openingBalance, openingDate, holderId: holderId || null });
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message || t('fin.acct.createFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={t('fin.acct.addTitle')}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <div className="form-group">
          <label className="form-label" htmlFor="acct-name">{t('common.name')}</label>
          <input id="acct-name" className="form-input" required minLength={2} placeholder={t('fin.acct.namePlaceholder')} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="acct-type">{t('fin.acct.type')}</label>
            <select id="acct-type" className="form-select" value={type} onChange={(e) => setType(e.target.value as AccountType)}>
              {Object.entries(financeApi.ACCOUNT_TYPE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="acct-date">{t('fin.acct.openingDate')}</label>
            <DateInput id="acct-date" className="form-input" required value={openingDate} onChange={(v) => setOpeningDate(v)} />
          </div>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="acct-opening">{t('fin.acct.openingBalance', { currency: t('common.currency') })}</label>
          <input id="acct-opening" className="form-input" inputMode="decimal" required value={opening} onChange={(e) => setOpening(e.target.value)} />
          <span className="form-hint">{t('fin.acct.openingHint')}</span>
        </div>
        {canSetHolder && partners.length > 0 && (
          <div className="form-group">
            <label className="form-label" htmlFor="acct-holder">{t('fin.acct.holder')}</label>
            <select id="acct-holder" className="form-select" value={holderId} onChange={(e) => setHolderId(e.target.value)}>
              <option value="">{t('fin.acct.holderShared')}</option>
              {partners.filter((p) => p.active).map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
            <span className="form-hint">{t('fin.acct.holderHint')}</span>
          </div>
        )}
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? t('common.saving') : t('fin.acct.addTitle')}
          </button>
        </div>
      </form>
    </Modal>
  );
};

const TransferModal: React.FC<{ accounts: FinanceAccount[]; onClose: () => void; onDone: () => void }> = ({ accounts, onClose, onDone }) => {
  const active = accounts.filter((a) => a.active);
  const [fromAccountId, setFrom] = useState(active[0]?.id ?? '');
  const [toAccountId, setTo] = useState(active[1]?.id ?? '');
  const [amountText, setAmountText] = useState('');
  const [businessDate, setBusinessDate] = useState(localDate(0));
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey] = useState(newIdempotencyKey); // kept across retries of this form

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseETB(amountText);
    if (!amount) {
      setError(t('orders.pay.amountInvalid'));
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await financeApi.createTransfer({ fromAccountId, toAccountId, amount, businessDate, description: description || undefined, idempotencyKey });
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message || t('fin.tr.failed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={t('fin.tr.title')}>
      <p className="form-hint" style={{ marginBottom: '1rem' }}>
        {t('fin.tr.hint')}
      </p>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="tr-from">{t('common.from')}</label>
            <select id="tr-from" className="form-select" value={fromAccountId} onChange={(e) => setFrom(e.target.value)}>
              {active.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({formatETB(a.balance)})
                </option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="tr-to">{t('common.to')}</label>
            <select id="tr-to" className="form-select" value={toAccountId} onChange={(e) => setTo(e.target.value)}>
              {active.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="tr-amount">{t('orders.pay.amount', { currency: t('common.currency') })}</label>
            <input id="tr-amount" className="form-input" inputMode="decimal" required placeholder="0.00" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="tr-date">{t('common.date')}</label>
            <DateInput id="tr-date" className="form-input" required value={businessDate} onChange={(v) => setBusinessDate(v)} />
          </div>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="tr-desc">{t('orders.pay.note')}</label>
          <input id="tr-desc" className="form-input" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting || fromAccountId === toAccountId}>
            {submitting ? t('orders.pay.recording') : t('fin.tr.submit')}
          </button>
        </div>
      </form>
    </Modal>
  );
};

export const AccountsPage: React.FC = () => {
  const { user, can } = useAuth();
  const { setToast } = useOutletContext<{ setToast: (t: ToastMessage) => void }>();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const [modal, setModal] = useState<'account' | 'transfer' | null>(null);
  const [reversing, setReversing] = useState<FinanceEntry | null>(null);

  const { data: accounts = [], isLoading } = useQuery({ queryKey: ['finance', 'accounts'], queryFn: financeApi.getAccounts, staleTime: 30_000 });
  const { data: partners = [] } = useQuery({ queryKey: ['finance', 'partners'], queryFn: financeApi.getPartners, staleTime: 30_000 });
  const canSetHolder = can('manageFinanceSetup'); // who holds an account decides whose money it is
  const { data: transfers } = useQuery({
    queryKey: ['finance', 'entries', 'transfer', page],
    queryFn: () => financeApi.getEntries({ kind: 'transfer', page }),
    staleTime: 30_000
  });

  const refresh = () => invalidateAfter(queryClient, 'finance');
  const done = (title: string) => () => {
    refresh();
    setToast({ id: Date.now().toString(), type: 'success', title, message: t('fin.savedMessage') });
  };

  const changeHolder = async (account: FinanceAccount, holderId: string) => {
    try {
      await financeApi.updateAccount(account.id, { holderId: holderId || null });
      refresh();
      setToast({ id: Date.now().toString(), type: 'success', title: t('fin.acct.holderChanged'), message: t('fin.savedMessage') });
    } catch (err: any) {
      setToast({ id: Date.now().toString(), type: 'error', title: t('fin.acct.updateFailed'), message: err.message });
    }
  };

  const toggleActive = async (account: FinanceAccount) => {
    try {
      await financeApi.updateAccount(account.id, { active: !account.active });
      refresh();
    } catch (err: any) {
      setToast({ id: Date.now().toString(), type: 'error', title: t('fin.acct.updateFailed'), message: err.message });
    }
  };

  // Finance users can't reverse their own entries; the owner can
  const canReverse = (e: FinanceEntry) =>
    can('approveFinance') && e.status === 'posted' && !e.reversalOfId && !e.reversedById && (user?.role === 'owner' || e.createdBy !== user?.id);

  const total = accounts.filter((a) => a.active).reduce((sum, a) => sum + a.balance, 0);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">
            <Wallet size={24} color="#34d399" /> {t('fin.acct.title')}
          </h1>
          <p className="page-subtitle">{t('fin.acct.subtitle')}</p>
        </div>
        {can('addMoney') && (
          <div className="page-actions">
            <button className="btn btn-secondary" onClick={() => setModal('transfer')} disabled={accounts.filter((a) => a.active).length < 2}>
              <ArrowRightLeft size={16} /> {t('fin.acct.transfer')}
            </button>
            <button className="btn btn-primary" onClick={() => setModal('account')}>
              <Plus size={16} /> {t('fin.acct.addTitle')}
            </button>
          </div>
        )}
      </div>

      <div className="glass-panel" style={{ padding: '1rem' }}>
        {isLoading ? (
          <div className="empty-state">{t('fin.acct.loading')}</div>
        ) : accounts.length === 0 ? (
          <div className="empty-state">{t('fin.acct.none')}</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('common.account')}</th>
                  <th>{t('fin.acct.type')}</th>
                  <th>{t('fin.acct.holder')}</th>
                  <th>{t('fin.acct.opening')}</th>
                  <th style={{ textAlign: 'right' }}>{t('fin.acct.balance')}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((a) => (
                  <tr key={a.id} style={{ opacity: a.active ? 1 : 0.55 }}>
                    <td style={{ fontWeight: 600 }}>
                      {a.name} {!a.active && <span className="badge badge-cancelled">{t('common.inactive')}</span>}
                    </td>
                    <td>{financeApi.ACCOUNT_TYPE_LABELS[a.type]}</td>
                    <td>
                      {canSetHolder && (partners.length > 0 || a.holderId) ? (
                        <select
                          className="form-select"
                          aria-label={t('fin.acct.holderFor', { name: a.name })}
                          value={a.holderId ?? ''}
                          onChange={(e) => changeHolder(a, e.target.value)}
                          style={{ width: 'auto', padding: '0.25rem 0.5rem', fontSize: '0.8125rem' }}
                        >
                          <option value="">{t('fin.acct.holderShared')}</option>
                          {partners.map((p) => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                          ))}
                        </select>
                      ) : (
                        a.holderName ?? t('fin.acct.holderShared')
                      )}
                    </td>
                    <td>
                      <Money santim={a.openingBalance} /> <span className="form-hint">{t('fin.acct.on', { date: formatDate(a.openingDate) })}</span>
                    </td>
                    <td style={{ textAlign: 'right', fontWeight: 700 }}>
                      <Money santim={a.balance} />
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <Link className="btn btn-ghost" style={{ fontSize: '0.75rem' }} to={`/finance/accounts/${a.id}/statement`}>
                        {t('fin.acct.statement')}
                      </Link>
                      {can('addMoney') && (
                        <button className="btn btn-ghost" style={{ fontSize: '0.75rem' }} onClick={() => toggleActive(a)}>
                          {a.active ? t('admin.deactivate') : t('admin.reactivate')}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4} style={{ fontWeight: 600 }}>{t('fin.acct.totalActive')}</td>
                  <td style={{ textAlign: 'right', fontWeight: 800 }}>
                    <Money santim={total} />
                  </td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      <div className="glass-panel" style={{ padding: '1rem' }}>
        <h2 className="section-title">
          <ArrowRightLeft size={18} color="#38bdf8" /> {t('fin.tr.list')}
        </h2>
        {!transfers || transfers.items.length === 0 ? (
          <div className="empty-state">{t('fin.tr.none')}</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('common.date')}</th>
                  <th>{t('fin.tr.fromTo')}</th>
                  <th style={{ textAlign: 'right' }}>{t('common.amount')}</th>
                  <th>{t('orders.pay.noteCol')}</th>
                  <th>{t('fin.entry.recordedBy')}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {transfers.items.map((e) => (
                  <tr key={e.id}>
                    <td>{formatDate(e.businessDate)}</td>
                    <td>
                      {e.accountName} → {e.toAccountName}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <Money santim={e.amount} />
                    </td>
                    <td style={{ color: 'var(--text-muted)' }}>
                      {e.reversalOfId && <span className="badge badge-on_hold">{t('fin.entry.reversal')}</span>} {e.reversedById && <span className="badge badge-cancelled">{t('fin.entry.reversed')}</span>}{' '}
                      {e.description}
                    </td>
                    <td className="form-hint">{e.createdByName}</td>
                    <td style={{ textAlign: 'right' }}>
                      {canReverse(e) && (
                        <button className="btn btn-ghost" style={{ fontSize: '0.75rem' }} onClick={() => setReversing(e)}>
                          <Undo2 size={14} /> {t('fin.reverse')}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={page} total={transfers?.total || 0} onPageChange={setPage} />
      </div>

      {modal === 'account' && <AddAccountModal partners={partners} canSetHolder={canSetHolder} onClose={() => setModal(null)} onDone={done(t('fin.acct.added'))} />}
      {modal === 'transfer' && <TransferModal accounts={accounts} onClose={() => setModal(null)} onDone={done(t('fin.tr.recorded'))} />}
      {reversing && <ReverseEntryModal entry={reversing} onClose={() => setReversing(null)} onDone={done(t('fin.reversalPosted'))} />}
    </div>
  );
};
