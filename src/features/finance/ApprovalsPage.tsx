import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useOutletContext } from 'react-router-dom';
import { CheckCircle2, ClipboardCheck, XCircle } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { Pagination } from '../../components/common/Pagination';
import { ToastMessage } from '../../components/common/Toast';
import { useAuth } from '../../context/AuthContext';
import { invalidateAfter } from '../../api/invalidation';
import * as financeApi from '../../api/finance';
import { formatETB } from '../../api/money';
import type { FinanceEntry } from '../../api/finance';
import { EntryTable } from './EntryTable';
import { PayClaimsModal } from './PayClaimsModal';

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
    <Modal isOpen onClose={onClose} title="Reject expense">
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <div className="form-group">
          <label className="form-label" htmlFor="reject-reason">Reason (shown to the submitter)</label>
          <textarea id="reject-reason" className="form-input" rows={3} required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-danger">
            Reject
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
    <Modal isOpen onClose={onClose} title="Approve over-budget expense">
      <div className="warning-box" style={{ marginBottom: '1rem' }}>
        Budget {formatETB(impact.budget ?? 0)} · already spent {formatETB(impact.spent)} · committed {formatETB(impact.committed)} · this expense{' '}
        {formatETB(impact.amount)} → {formatETB(impact.projected)}
      </div>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <div className="form-group">
          <label className="form-label" htmlFor="ob-reason">Written reason (kept with the expense)</label>
          <textarea id="ob-reason" className="form-input" rows={3} required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            Approve over budget
          </button>
        </div>
      </form>
    </Modal>
  );
};

export const ApprovalsPage: React.FC = () => {
  const { user } = useAuth();
  const { setToast } = useOutletContext<{ setToast: (t: ToastMessage) => void }>();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const [rejecting, setRejecting] = useState<FinanceEntry | null>(null);
  const [approvingOver, setApprovingOver] = useState<FinanceEntry | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [paying, setPaying] = useState<FinanceEntry[] | null>(null);
  const { data: toPay } = useQuery({
    queryKey: ['finance', 'entries', 'approved'],
    queryFn: () => financeApi.getEntries({ status: 'approved', page: 0 }),
    staleTime: 15_000
  });

  const { data, isLoading } = useQuery({
    queryKey: ['finance', 'entries', 'pending', page],
    queryFn: () => financeApi.getEntries({ status: 'pending', page }),
    staleTime: 15_000
  });

  const refresh = () => invalidateAfter(queryClient, 'finance');
  const approve = async (entry: FinanceEntry) => {
    setBusy(entry.id);
    try {
      const decided = await financeApi.approveEntry(entry.id);
      refresh();
      setToast({
        id: Date.now().toString(),
        type: 'success',
        title: 'Approved',
        message: decided.status === 'approved' ? 'Now waiting to be paid back (below).' : 'The expense is now posted.'
      });
    } catch (err: any) {
      refresh();
      setToast({ id: Date.now().toString(), type: 'error', title: 'Could not approve', message: err.message });
    } finally {
      setBusy(null);
    }
  };

  // The server refuses it anyway; hide the buttons so finance users aren't offered it
  const ownEntry = (e: FinanceEntry) => user?.role !== 'owner' && e.createdBy === user?.id;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">
            <ClipboardCheck size={24} color="#fbbf24" /> Approvals
          </h1>
          <p className="page-subtitle">Expenses waiting for a decision. Nobody but the owner can decide their own entry.</p>
        </div>
      </div>
      <div className="glass-panel" style={{ padding: '1rem' }}>
        {isLoading ? (
          <div className="empty-state">Loading...</div>
        ) : !data || data.items.length === 0 ? (
          <div className="empty-state">Nothing waiting for approval.</div>
        ) : (
          <EntryTable
            entries={data.items}
            variant="expense"
            actions={(e) =>
              ownEntry(e) ? (
                <span className="form-hint">Your entry: another approver decides</span>
              ) : (
                <span style={{ display: 'inline-flex', gap: '0.25rem', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center' }}>
                  {e.budgetImpact?.exceeds && (
                    <span className="badge badge-cancelled" title={`Would reach ${formatETB(e.budgetImpact.projected)} of ${formatETB(e.budgetImpact.budget ?? 0)}`}>
                      Over budget
                    </span>
                  )}
                  {e.budgetImpact?.exceeds && user?.role !== 'owner' ? (
                    <span className="form-hint">Owner approval needed</span>
                  ) : (
                    <button
                      className="btn btn-primary"
                      style={{ fontSize: '0.75rem', padding: '0.375rem 0.625rem' }}
                      disabled={busy === e.id}
                      onClick={() => (e.budgetImpact?.exceeds ? setApprovingOver(e) : approve(e))}
                    >
                      <CheckCircle2 size={14} /> Approve
                    </button>
                  )}
                  <button className="btn btn-danger" style={{ fontSize: '0.75rem', padding: '0.375rem 0.625rem' }} disabled={busy === e.id} onClick={() => setRejecting(e)}>
                    <XCircle size={14} /> Reject
                  </button>
                </span>
              )
            }
          />
        )}
        <Pagination page={page} total={data?.total || 0} onPageChange={setPage} />
      </div>

      <div className="glass-panel" style={{ padding: '1rem' }}>
        <h2 style={{ fontSize: '1rem', fontWeight: 600, margin: '0 0 0.75rem' }}>To pay back</h2>
        {!toPay || toPay.items.length === 0 ? (
          <div className="empty-state">No approved claims waiting to be paid back.</div>
        ) : (
          <EntryTable
            entries={toPay.items}
            variant="expense"
            actions={(e) =>
              user?.role !== 'owner' && e.createdBy === user?.id ? (
                <span className="form-hint">Your claim: someone else pays it</span>
              ) : (
                <button className="btn btn-primary" style={{ fontSize: '0.75rem', padding: '0.375rem 0.625rem' }} onClick={() => setPaying([e])}>
                  Pay back
                </button>
              )
            }
          />
        )}
      </div>
      {paying && (
        <PayClaimsModal
          claims={paying}
          onClose={() => setPaying(null)}
          onDone={(n) => {
            refresh();
            setToast({ id: Date.now().toString(), type: 'success', title: 'Paid back', message: `${n} claim${n === 1 ? '' : 's'} posted.` });
          }}
        />
      )}
      {approvingOver && (
        <OverBudgetApproveModal
          entry={approvingOver}
          onClose={() => setApprovingOver(null)}
          onDone={() => {
            refresh();
            setToast({ id: Date.now().toString(), type: 'success', title: 'Approved over budget', message: 'Your reason is kept with the expense.' });
          }}
        />
      )}
      {rejecting && (
        <RejectModal
          entry={rejecting}
          onClose={() => setRejecting(null)}
          onDone={() => {
            refresh();
            setToast({ id: Date.now().toString(), type: 'info', title: 'Rejected', message: 'The submitter will see your reason.' });
          }}
        />
      )}
    </div>
  );
};
