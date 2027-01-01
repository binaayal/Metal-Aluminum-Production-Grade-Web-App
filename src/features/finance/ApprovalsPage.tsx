import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useOutletContext } from 'react-router-dom';
import { CheckCircle2, ClipboardCheck, HandCoins, XCircle } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { ToastMessage } from '../../components/common/Toast';
import { useAuth } from '../../context/AuthContext';
import { invalidateAfter } from '../../api/invalidation';
import * as financeApi from '../../api/finance';
import { formatETB } from '../../api/money';
import type { FinanceEntry, QueueEntry, QueueTab } from '../../api/finance';
import { EntryTable } from './EntryTable';
import { PayClaimsModal } from './PayClaimsModal';
import { t, tc } from '../../i18n';
import { formatDate } from '../../i18n/format';

const RejectModal: React.FC<{ entry: FinanceEntry; onClose: () => void; onDone: () => void }> = ({ entry, onClose, onDone }) => {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await financeApi.rejectEntry(entry.id, reason);
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    }
  };
  return (
    <Modal isOpen onClose={onClose} title={t('fin.appr.rejectTitle')}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <div className="form-group">
          <label className="form-label" htmlFor="reject-reason">{t('fin.appr.rejectReason')}</label>
          <textarea id="reject-reason" className="form-input" rows={3} required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-danger">
            {t('fin.appr.reject')}
          </button>
        </div>
      </form>
    </Modal>
  );
};

const OverBudgetApproveModal: React.FC<{ entry: FinanceEntry; onClose: () => void; onDone: () => void }> = ({ entry, onClose, onDone }) => {
  const [reason, setReason] = useState(entry.overBudgetReason ?? '');
  const [error, setError] = useState('');
  const impact = entry.budgetImpact!;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await financeApi.approveEntryWithReason(entry.id, reason);
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    }
  };
  return (
    <Modal isOpen onClose={onClose} title={t('fin.appr.overTitle')}>
      <div className="warning-box" style={{ marginBottom: '1rem' }}>
        {t('fin.appr.overImpact', { budget: formatETB(impact.budget ?? 0), spent: formatETB(impact.spent), committed: formatETB(impact.committed), amount: formatETB(impact.amount), projected: formatETB(impact.projected) })}
      </div>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <div className="form-group">
          <label className="form-label" htmlFor="ob-reason">{t('fin.appr.overReason')}</label>
          <textarea id="ob-reason" className="form-input" rows={3} required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary">
            {t('fin.appr.approveOver')}
          </button>
        </div>
      </form>
    </Modal>
  );
};

const waited = (days: number) => (days === 0 ? t('fin.appr.waitedToday') : tc('fin.appr.waited', days));

export const ApprovalsPage: React.FC = () => {
  const { user } = useAuth();
  const { setToast } = useOutletContext<{ setToast: (t: ToastMessage) => void }>();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<QueueTab>('pending');
  const [submittedBy, setSubmittedBy] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [overBudget, setOverBudget] = useState(false);
  const [rejecting, setRejecting] = useState<FinanceEntry | null>(null);
  const [approvingOver, setApprovingOver] = useState<FinanceEntry | null>(null);
  const [paying, setPaying] = useState<FinanceEntry[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const { data: q, isLoading } = useQuery({
    queryKey: ['finance', 'approvals', tab, submittedBy, categoryId, overBudget],
    queryFn: () => financeApi.getApprovalQueue({ tab, submittedBy, categoryId, overBudget }),
    staleTime: 15_000
  });
  // Tab badges: how many wait in each stage
  const { data: pendingCount } = useQuery({ queryKey: ['finance', 'approvals', 'count', 'pending'], queryFn: () => financeApi.getApprovalQueue({ tab: 'pending' }), staleTime: 15_000 });
  const { data: toPayCount } = useQuery({ queryKey: ['finance', 'approvals', 'count', 'to-pay'], queryFn: () => financeApi.getApprovalQueue({ tab: 'to-pay' }), staleTime: 15_000 });

  const refresh = () => invalidateAfter(queryClient, 'finance');
  const approve = async (entry: FinanceEntry) => {
    setBusy(entry.id);
    try {
      const decided = await financeApi.approveEntry(entry.id);
      refresh();
      setToast({
        id: Date.now().toString(),
        type: 'success',
        title: t('fin.appr.approved'),
        message: decided.status === 'approved' ? t('fin.appr.nowToPay') : t('fin.appr.nowPosted')
      });
    } catch (err: any) {
      refresh();
      setToast({ id: Date.now().toString(), type: 'error', title: t('fin.appr.couldNotApprove'), message: err.message });
    } finally {
      setBusy(null);
    }
  };

  // The server refuses these anyway; hide the buttons so users aren't offered them
  const ownEntry = (e: FinanceEntry) => user?.role !== 'owner' && e.createdBy === user?.id;
  const switchTab = (next: QueueTab) => {
    setTab(next);
    setSubmittedBy('');
    setCategoryId('');
    setOverBudget(false);
  };

  const decisionActions = (e: QueueEntry) =>
    ownEntry(e) ? (
      <span className="form-hint">{t('fin.appr.yourEntry')}</span>
    ) : (
      <span style={{ display: 'inline-flex', gap: '0.25rem', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center' }}>
        <span className="form-hint" title={t('fin.appr.submitted', { date: formatDate(e.createdAt) })}>{t('fin.appr.waiting', { time: waited(e.daysWaiting) })}</span>
        {e.budgetImpact?.exceeds && (
          <span className="badge badge-cancelled" title={t('fin.appr.wouldReach', { projected: formatETB(e.budgetImpact.projected), budget: formatETB(e.budgetImpact.budget ?? 0) })}>
            {t('fin.appr.overBudget')}
          </span>
        )}
        {e.budgetImpact?.exceeds && user?.role !== 'owner' ? (
          <span className="form-hint">{t('fin.appr.ownerNeeded')}</span>
        ) : (
          <button
            className="btn btn-primary"
            style={{ fontSize: '0.75rem', padding: '0.375rem 0.625rem' }}
            disabled={busy === e.id}
            onClick={() => (e.budgetImpact?.exceeds ? setApprovingOver(e) : approve(e))}
          >
            <CheckCircle2 size={14} /> {t('fin.appr.approve')}
          </button>
        )}
        <button className="btn btn-danger" style={{ fontSize: '0.75rem', padding: '0.375rem 0.625rem' }} disabled={busy === e.id} onClick={() => setRejecting(e)}>
          <XCircle size={14} /> {t('fin.appr.reject')}
        </button>
      </span>
    );

  const tabs: Array<[QueueTab, string, React.ElementType, number | undefined]> = [
    ['pending', t('fin.appr.tab.pending'), ClipboardCheck, pendingCount?.count],
    ['to-pay', t('fin.appr.tab.toPay'), HandCoins, toPayCount?.count],
    ['rejected', t('fin.appr.tab.rejected'), XCircle, undefined]
  ];

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">
            <ClipboardCheck size={24} color="#fbbf24" /> {t('fin.appr.title')}
          </h1>
          <p className="page-subtitle">{t('fin.appr.subtitle')}</p>
        </div>
      </div>

      <div className="tabs" role="tablist">
        {tabs.map(([id, label, Icon, count]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={`btn ${tab === id ? 'btn-primary' : 'btn-ghost'}`} onClick={() => switchTab(id)}>
            <Icon size={14} /> {label}
            {count ? <span className="badge badge-pending" style={{ marginLeft: '0.25rem' }}>{count}</span> : null}
          </button>
        ))}
      </div>

      <div className="glass-panel" style={{ padding: '1rem' }}>
        {tab === 'pending' && q && (
          <div className="filter-bar">
            <select className="form-select" aria-label={t('fin.appr.submittedBy')} value={submittedBy} onChange={(e) => setSubmittedBy(e.target.value)}>
              <option value="">{t('fin.appr.everyone')}</option>
              {q.filters.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select className="form-select" aria-label={t('common.category')} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">{t('fin.appr.allCategories')}</option>
              {q.filters.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <label className="filter-check">
              <input type="checkbox" checked={overBudget} onChange={(e) => setOverBudget(e.target.checked)} /> {t('fin.appr.overOnly')}
            </label>
          </div>
        )}
        {q && q.count > 0 && tab !== 'rejected' && (
          <div className="queue-summary">
            {t(tab === 'pending' ? 'fin.appr.countWaiting' : 'fin.appr.countToPay', { count: q.count })}<strong className="money">{formatETB(q.totalAmount)}</strong>
            {q.truncated && <span className="form-hint">{t('fin.appr.truncated')}</span>}
          </div>
        )}

        {isLoading || !q ? (
          <div className="empty-state">{t('common.loading')}</div>
        ) : q.count === 0 ? (
          <div className="empty-state">
            {tab === 'pending' ? t('fin.appr.nonePending') : tab === 'to-pay' ? t('fin.appr.noneToPay') : t('fin.appr.noneRejected')}
          </div>
        ) : tab === 'pending' ? (
          <EntryTable entries={q.items} variant="expense" actions={(e) => decisionActions(e as QueueEntry)} />
        ) : tab === 'to-pay' ? (
          (q.groups ?? []).map((g) => {
            const payable = g.claims.filter((c) => !ownEntry(c));
            return (
              <div key={g.paidBy} className="claim-group">
                <div className="claim-group-head">
                  <div>
                    <strong>{g.paidBy}</strong>
                    <span className="form-hint">{t('fin.appr.groupLine', { claims: tc('fin.appr.claims', g.count), date: formatDate(g.oldestSpentOn) })}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <strong className="money">{formatETB(g.total)}</strong>
                    {payable.length > 1 && (
                      <button className="btn btn-primary" style={{ fontSize: '0.75rem' }} onClick={() => setPaying(payable)}>
                        {t('fin.appr.payAll', { count: payable.length })}
                      </button>
                    )}
                  </div>
                </div>
                <EntryTable
                  entries={g.claims}
                  variant="expense"
                  actions={(e) =>
                    ownEntry(e) ? (
                      <span className="form-hint">{t('fin.appr.yourClaim')}</span>
                    ) : (
                      <button className="btn btn-secondary" style={{ fontSize: '0.75rem', padding: '0.375rem 0.625rem' }} onClick={() => setPaying([e])}>
                        {t('fin.appr.payBack')}
                      </button>
                    )
                  }
                />
              </div>
            );
          })
        ) : (
          <EntryTable entries={q.items} variant="expense" />
        )}
      </div>

      {approvingOver && (
        <OverBudgetApproveModal
          entry={approvingOver}
          onClose={() => setApprovingOver(null)}
          onDone={() => {
            refresh();
            setToast({ id: Date.now().toString(), type: 'success', title: t('fin.appr.approvedOver'), message: t('fin.appr.approvedOverMessage') });
          }}
        />
      )}
      {rejecting && (
        <RejectModal
          entry={rejecting}
          onClose={() => setRejecting(null)}
          onDone={() => {
            refresh();
            setToast({ id: Date.now().toString(), type: 'info', title: t('fin.appr.rejected'), message: t('fin.appr.rejectedMessage') });
          }}
        />
      )}
      {paying && (
        <PayClaimsModal
          claims={paying}
          onClose={() => setPaying(null)}
          onDone={(n) => {
            refresh();
            setToast({ id: Date.now().toString(), type: 'success', title: t('fin.appr.paidBack'), message: tc('fin.appr.posted', n) });
          }}
        />
      )}
    </div>
  );
};
