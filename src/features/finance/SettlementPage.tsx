import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useOutletContext } from 'react-router-dom';
import { ArrowRight, CalendarCheck, ChevronLeft, ChevronRight, Lock, Unlock } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { ToastMessage } from '../../components/common/Toast';
import { useAuth } from '../../context/AuthContext';
import { invalidateAfter } from '../../api/invalidation';
import { formatETB } from '../../api/money';
import * as financeApi from '../../api/finance';
import type { WeekSettlement } from '../../api/finance';
import { t } from '../../i18n';
import { formatDate, formatDateTime } from '../../i18n/format';

// Saturday settlement (S.1): the partners' week, Sunday to Saturday, and who sends whom how much

const Money: React.FC<{ santim: number; strong?: boolean }> = ({ santim, strong }) => (
  <span className={`money ${santim < 0 ? 'money-negative' : ''}`} style={strong ? { fontWeight: 700 } : undefined}>{formatETB(santim)}</span>
);

const shiftWeek = (weekStart: string, weeks: number) => {
  const d = new Date(`${weekStart}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + weeks * 7);
  return d.toISOString().slice(0, 10); // date-ignore: an API parameter, not shown
};

const CloseModal: React.FC<{ s: WeekSettlement; onClose: () => void; onDone: () => void }> = ({ s, onClose, onDone }) => {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const close = async () => {
    setSaving(true);
    setError('');
    try {
      await financeApi.closeWeek(s.weekStart);
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal isOpen onClose={onClose} title={t('settle.closeTitle')}>
      {error && <div className="form-error-banner">{error}</div>}
      <p>{t('settle.closeConfirm', { start: formatDate(s.weekStart), end: formatDate(s.weekEnd) })}</p>
      {s.transfers.map((tr) => (
        <p key={`${tr.fromUserId}-${tr.toUserId}`} style={{ fontWeight: 700 }}>
          {t('settle.sends', { from: tr.fromName, to: tr.toName, amount: formatETB(tr.amount) })}
        </p>
      ))}
      <p className="form-hint">{t('settle.recordTransfer')}</p>
      <div className="form-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>{t('common.cancel')}</button>
        <button type="button" className="btn btn-primary" onClick={close} disabled={saving}>
          <Lock size={14} /> {saving ? t('common.saving') : t('settle.close')}
        </button>
      </div>
    </Modal>
  );
};

const ReopenModal: React.FC<{ s: WeekSettlement; onClose: () => void; onDone: () => void }> = ({ s, onClose, onDone }) => {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 3) return setError(t('settle.sayWhy'));
    setSaving(true);
    setError('');
    try {
      await financeApi.reopenWeek(s.weekStart, reason.trim());
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal isOpen onClose={onClose} title={t('settle.reopenTitle')}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <p>{t('settle.reopenExplain', { start: formatDate(s.weekStart), end: formatDate(s.weekEnd) })}</p>
        <div className="form-group">
          <label className="form-label" htmlFor="reopen-reason">{t('common.reason')}</label>
          <textarea id="reopen-reason" className="form-textarea" required minLength={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-danger" disabled={saving}>
            <Unlock size={14} /> {saving ? t('common.saving') : t('settle.reopen')}
          </button>
        </div>
      </form>
    </Modal>
  );
};

export const SettlementPage: React.FC = () => {
  const { can } = useAuth();
  const { setToast } = useOutletContext<{ setToast: (t: ToastMessage) => void }>();
  const queryClient = useQueryClient();
  const [week, setWeek] = useState<string | undefined>(undefined);
  const [modal, setModal] = useState<'close' | 'reopen' | null>(null);

  const { data: s, isLoading, error } = useQuery({ queryKey: ['finance', 'settlement', week ?? 'current'], queryFn: () => financeApi.getWeekSettlement(week) });
  const { data: archive = [] } = useQuery({ queryKey: ['finance', 'settlements'], queryFn: financeApi.getSettledWeeks });

  const done = (title: string) => () => {
    void invalidateAfter(queryClient, 'finance');
    void queryClient.invalidateQueries({ queryKey: ['finance', 'settlement'] });
    void queryClient.invalidateQueries({ queryKey: ['finance', 'settlements'] });
    setToast({ id: Date.now().toString(), type: 'success', title, message: t('fin.savedMessage') });
  };

  const settled = s?.status === 'settled';
  const closeBlocked = s && !settled ? (!s.ended ? t('settle.notEndedHint', { date: formatDate(s.weekEnd) }) : s.pendingApprovals > 0 ? t('settle.pendingHint', { count: s.pendingApprovals }) : '') : '';
  const latest = s?.history[0];

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">
            <CalendarCheck size={24} color="#34d399" /> {t('settle.title')}
          </h1>
          <p className="page-subtitle">{t('settle.subtitle')}</p>
        </div>
      </div>

      {error && <div className="form-error-banner">{(error as Error).message}</div>}
      {isLoading || !s ? (
        <div className="empty-state">{t('common.loading')}</div>
      ) : (
        <>
          <div className="filter-bar">
            <button className="btn btn-secondary" aria-label={t('settle.prevWeek')} onClick={() => setWeek(shiftWeek(s.weekStart, -1))}><ChevronLeft size={16} /></button>
            <strong>{t('settle.weekOf', { start: formatDate(s.weekStart), end: formatDate(s.weekEnd) })}</strong>
            <button className="btn btn-secondary" aria-label={t('settle.nextWeek')} onClick={() => setWeek(shiftWeek(s.weekStart, 1))}><ChevronRight size={16} /></button>
            {week && <button className="btn btn-ghost" onClick={() => setWeek(undefined)}>{t('settle.thisWeek')}</button>}
            <span className={`badge ${settled ? 'badge-completed' : 'badge-pending'}`}>{settled ? t('settle.status.settled') : t('settle.status.open')}</span>
          </div>

          {s.partners.length === 0 && (
            <div className="info-banner">
              {t('settle.noPartnersHint')} <Link to="/admin/users">{t('nav.users')}</Link> · <Link to="/finance/accounts">{t('nav.accounts')}</Link>
            </div>
          )}

          {settled && latest && (
            <div className="info-banner" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              <Lock size={16} /> {t('settle.settledBy', { name: latest.closedByName, date: formatDateTime(latest.closedAt) })}
              {can('manageFinanceSetup') && (
                <button className="btn btn-ghost" style={{ marginLeft: 'auto' }} onClick={() => setModal('reopen')}>
                  <Unlock size={14} /> {t('settle.reopen')}
                </button>
              )}
            </div>
          )}

          {/* What has to happen: who sends whom */}
          <div className="glass-panel" style={{ padding: '1.25rem', marginBottom: '1rem' }}>
            {s.partners.length > 0 && (s.transfers.length === 0 ? (
              <div style={{ fontSize: '1.125rem', fontWeight: 700 }}>{t('settle.nothingToMove')}</div>
            ) : (
              s.transfers.map((tr) => (
                <div key={`${tr.fromUserId}-${tr.toUserId}`} className="settle-transfer">
                  <span>{tr.fromName}</span>
                  <ArrowRight size={20} aria-hidden />
                  <span>{tr.toName}</span>
                  <span className="settle-amount">{formatETB(tr.amount)}</span>
                  <span className="sr-only">{t('settle.sends', { from: tr.fromName, to: tr.toName, amount: formatETB(tr.amount) })}</span>
                </div>
              ))
            ))}
            <div className="form-hint" style={{ marginTop: '0.5rem' }}>
              {s.partners.length > 0
                ? t('settle.profitEach', { profit: formatETB(s.totals.profit), share: formatETB(s.partners[0].profitShare) })
                : t('settle.profitOnly', { profit: formatETB(s.totals.profit) })}
            </div>
            {!settled && can('approveFinance') && s.partners.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginTop: '1rem' }}>
                <button className="btn btn-primary" onClick={() => setModal('close')} disabled={!!closeBlocked}>
                  <Lock size={16} /> {t('settle.close')}
                </button>
                {closeBlocked && (
                  <span className="form-hint">
                    {closeBlocked} {s.pendingApprovals > 0 && s.ended && <Link to="/finance/approvals">{t('nav.approvals')}</Link>}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Each partner's week */}
          <div className="glass-panel" style={{ padding: '1rem', marginBottom: '1rem' }}>
            <div className="data-table-container">
              <table className="data-table responsive-table">
                <thead>
                  <tr>
                    <th>{t('settle.col.partner')}</th>
                    <th style={{ textAlign: 'right' }}>{t('settle.col.collected')}</th>
                    <th style={{ textAlign: 'right' }}>{t('settle.col.spent')}</th>
                    <th style={{ textAlign: 'right' }}>{t('settle.col.net')}</th>
                    <th style={{ textAlign: 'right' }}>{t('settle.col.share')}</th>
                    <th style={{ textAlign: 'right' }}>{t('settle.col.settlement')}</th>
                  </tr>
                </thead>
                <tbody>
                  {s.partners.map((p) => (
                    <tr key={p.userId}>
                      <td data-label={t('settle.col.partner')} style={{ fontWeight: 600 }}>{p.name}</td>
                      <td data-label={t('settle.col.collected')} style={{ textAlign: 'right' }}><Money santim={p.income} /></td>
                      <td data-label={t('settle.col.spent')} style={{ textAlign: 'right' }}><Money santim={p.expenses} /></td>
                      <td data-label={t('settle.col.net')} style={{ textAlign: 'right' }}><Money santim={p.net} /></td>
                      <td data-label={t('settle.col.share')} style={{ textAlign: 'right' }}><Money santim={p.profitShare} /></td>
                      <td data-label={t('settle.col.settlement')} style={{ textAlign: 'right', fontWeight: 700 }}>
                        {p.settlement > 0 ? t('settle.sendsShort', { amount: formatETB(p.settlement) }) : p.settlement < 0 ? t('settle.receivesShort', { amount: formatETB(-p.settlement) }) : t('settle.even')}
                      </td>
                    </tr>
                  ))}
                  {(s.shared.income !== 0 || s.shared.expenses !== 0) && (
                    <tr>
                      <td data-label={t('settle.col.partner')}>
                        {t('settle.shared')}
                        <div className="form-hint">{t('settle.sharedHint', { accounts: s.shared.accounts.join(', ') })}</div>
                      </td>
                      <td data-label={t('settle.col.collected')} style={{ textAlign: 'right' }}><Money santim={s.shared.income} /></td>
                      <td data-label={t('settle.col.spent')} style={{ textAlign: 'right' }}><Money santim={s.shared.expenses} /></td>
                      <td data-label={t('settle.col.net')} style={{ textAlign: 'right' }}><Money santim={s.shared.net} /></td>
                      <td></td>
                      <td></td>
                    </tr>
                  )}
                </tbody>
                <tfoot>
                  <tr>
                    <td style={{ fontWeight: 700 }}>{t('settle.total')}</td>
                    <td data-label={t('settle.col.collected')} style={{ textAlign: 'right' }}><Money santim={s.totals.income} strong /></td>
                    <td data-label={t('settle.col.spent')} style={{ textAlign: 'right' }}><Money santim={s.totals.expenses} strong /></td>
                    <td data-label={t('settle.col.profit')} style={{ textAlign: 'right' }}><Money santim={s.totals.profit} strong /></td>
                    <td></td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Where the numbers come from */}
          <details className="glass-panel" style={{ padding: '1rem', marginBottom: '1rem' }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>{t('settle.byAccount')}</summary>
            <div className="data-table-container" style={{ marginTop: '0.75rem' }}>
              <table className="data-table responsive-table">
                <thead>
                  <tr>
                    <th>{t('common.account')}</th>
                    <th>{t('settle.col.holder')}</th>
                    <th style={{ textAlign: 'right' }}>{t('settle.col.collected')}</th>
                    <th style={{ textAlign: 'right' }}>{t('settle.col.spent')}</th>
                  </tr>
                </thead>
                <tbody>
                  {s.accounts.map((a) => (
                    <tr key={a.accountId}>
                      <td data-label={t('common.account')}>{a.name}</td>
                      <td data-label={t('settle.col.holder')}>{a.holderName ?? t('settle.sharedAccount')}</td>
                      <td data-label={t('settle.col.collected')} style={{ textAlign: 'right' }}><Money santim={a.income} /></td>
                      <td data-label={t('settle.col.spent')} style={{ textAlign: 'right' }}><Money santim={a.expenses} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="form-hint">{t('settle.transfersExcluded')}</p>
          </details>

          {s.history.filter((h) => h.status === 'reopened').map((h) => (
            <div key={h.id} className="form-hint" style={{ marginBottom: '0.25rem' }}>
              {t('settle.reopenedLine', { name: h.reopenedByName ?? '', date: formatDateTime(h.reopenedAt), reason: h.reopenReason ?? '' })}
            </div>
          ))}
        </>
      )}

      {/* Settled weeks */}
      <div className="glass-panel" style={{ padding: '1rem', marginTop: '1rem' }}>
        <h2 style={{ fontSize: '1rem', marginBottom: '0.75rem' }}>{t('settle.archive')}</h2>
        {archive.length === 0 ? (
          <div className="empty-state">{t('settle.archiveNone')}</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table responsive-table">
              <thead>
                <tr>
                  <th>{t('settle.col.week')}</th>
                  <th style={{ textAlign: 'right' }}>{t('settle.col.profit')}</th>
                  <th>{t('settle.col.moved')}</th>
                  <th>{t('settle.col.closedBy')}</th>
                </tr>
              </thead>
              <tbody>
                {archive.map((w) => (
                  <tr key={w.weekStart} style={{ cursor: 'pointer' }} onClick={() => setWeek(w.weekStart)}>
                    <td data-label={t('settle.col.week')}>
                      <button className="btn btn-ghost" style={{ padding: 0, whiteSpace: 'normal', textAlign: 'inherit' }} onClick={() => setWeek(w.weekStart)}>
                        {t('settle.weekOf', { start: formatDate(w.weekStart), end: formatDate(w.weekEnd) })}
                      </button>
                    </td>
                    <td data-label={t('settle.col.profit')} style={{ textAlign: 'right' }}><Money santim={w.totals.profit} /></td>
                    <td data-label={t('settle.col.moved')}>
                      {w.transfers.length === 0 ? t('settle.nothingMoved') : w.transfers.map((tr) => t('settle.sends', { from: tr.fromName, to: tr.toName, amount: formatETB(tr.amount) })).join('; ')}
                    </td>
                    <td data-label={t('settle.col.closedBy')} className="form-hint">{t('settle.closedByLine', { name: w.closedByName, date: formatDateTime(w.closedAt) })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modal === 'close' && s && <CloseModal s={s} onClose={() => setModal(null)} onDone={done(t('settle.closed'))} />}
      {modal === 'reopen' && s && <ReopenModal s={s} onClose={() => setModal(null)} onDone={done(t('settle.reopened'))} />}
    </div>
  );
};
