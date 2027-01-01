import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Modal } from '../../components/common/Modal';
import { ToastMessage } from '../../components/common/Toast';
import { invalidateAfter } from '../../api/invalidation';
import * as inventoryApi from '../../api/inventory';
import type { StockReservation } from '../../api/inventory';
import { formatQty } from '../../api/purchasing';
import { t } from '../../i18n';
import { reservationReason, statusLabel } from '../../i18n/labels';
import { formatDate } from '../../i18n/format';

const STATUS_BADGE: Record<StockReservation['status'], string> = { active: 'badge-in_progress', consumed: 'badge-completed', released: 'badge-on_hold' };

// Who is holding this item's stock, and the history of what was held
export const ReservationsPanel: React.FC<{ itemId: string; unitOfMeasure: string; setToast: (t: ToastMessage) => void }> = ({ itemId, unitOfMeasure, setToast }) => {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const [releasing, setReleasing] = useState<StockReservation | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const { data: rows = [] } = useQuery({ queryKey: ['inventory-item', itemId, 'reservations'], queryFn: () => inventoryApi.getItemReservations(itemId) });
  if (rows.length === 0) return null;

  const release = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!releasing) return;
    if (reason.trim().length < 3) return setError(t('inventory.reservations.sayWhy'));
    try {
      await inventoryApi.releaseReservation(releasing.id, reason.trim());
      invalidateAfter(queryClient, 'stockMovement');
      invalidateAfter(queryClient, 'order');
      setToast({ id: Date.now().toString(), type: 'info', title: t('inventory.reservations.released.title'), message: t('inventory.reservations.released.message') });
      setReleasing(null);
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <>
      <div className="glass-panel" style={{ padding: '1.5rem' }}>
        <h2 style={{ fontSize: '1.125rem', fontWeight: 600, margin: '0 0 1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Lock size={18} color="#c084fc" /> {t('inventory.reservations.title')}
        </h2>
        <div className="data-table-container">
          <table className="data-table responsive-table">
            <thead>
              <tr><th>{t('inventory.reservations.for')}</th><th style={{ textAlign: 'right' }}>{t('inventory.reservations.held')}</th><th style={{ textAlign: 'right' }}>{t('inventory.reservations.total')}</th><th>{t('common.status')}</th><th>{t('inventory.reservations.since')}</th><th></th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td data-label={t('inventory.reservations.for')} style={{ fontWeight: 600 }}>
                    {r.orderId ? <Link to={`/orders/${r.orderId}`} style={{ color: '#38bdf8' }}>{t('inventory.reservations.order', { customer: r.customerName ?? '' })}</Link> : <Link to={`/production/${r.jobId}`} style={{ color: '#38bdf8' }}>{t('inventory.reservations.job', { job: r.jobDescription ?? '' })}</Link>}
                    {r.closeReason && <div className="form-hint">{r.status === 'released' ? (r.closedByName ? t('inventory.reservations.releasedBy', { name: r.closedByName }) : t('inventory.reservations.releasedPrefix')) : ''}{reservationReason(r.closeReason)}</div>}
                  </td>
                  <td data-label={t('inventory.reservations.held')} style={{ textAlign: 'right', fontWeight: 600 }}>{formatQty(r.quantity)} {unitOfMeasure}</td>
                  <td data-label={t('inventory.reservations.reserved')} style={{ textAlign: 'right' }}>{formatQty(r.reservedQuantity)}</td>
                  <td data-label={t('common.status')}><span className={`badge ${STATUS_BADGE[r.status]}`}>{statusLabel(r.status)}</span></td>
                  <td data-label={t('inventory.reservations.since')}>{formatDate(r.createdAt)} <span className="form-hint">{t('inventory.reservations.by', { name: r.createdByName })}</span></td>
                  <td style={{ textAlign: 'right' }}>
                    {can('manageOperations') && r.status === 'active' && (
                      <button className="btn btn-ghost" style={{ fontSize: '0.75rem' }} onClick={() => { setReason(''); setError(''); setReleasing(r); }}>{t('inventory.reservations.release')}</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {releasing && (
        <Modal isOpen onClose={() => setReleasing(null)} title={t('inventory.reservations.releaseTitle')}>
          {error && <div className="form-error-banner">{error}</div>}
          <form onSubmit={release}>
            <p className="form-hint" style={{ marginBottom: '0.75rem' }}>
              {releasing.orderId
                ? t('inventory.reservations.releaseOrder', { qty: formatQty(releasing.quantity), unit: unitOfMeasure, customer: releasing.customerName ?? '' })
                : t('inventory.reservations.releaseJob', { qty: formatQty(releasing.quantity), unit: unitOfMeasure, job: releasing.jobDescription ?? '' })}
            </p>
            <div className="form-group">
              <label className="form-label" htmlFor="release-reason">{t('common.reason')}</label>
              <input id="release-reason" className="form-input" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
            <div className="form-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setReleasing(null)}>{t('common.back')}</button>
              <button type="submit" className="btn btn-danger">{t('inventory.reservations.release')}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
};
