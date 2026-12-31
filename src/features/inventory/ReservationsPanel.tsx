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
    if (reason.trim().length < 3) return setError('Say why, so the order or job owner understands.');
    try {
      await inventoryApi.releaseReservation(releasing.id, reason.trim());
      invalidateAfter(queryClient, 'stockMovement');
      invalidateAfter(queryClient, 'order');
      setToast({ id: Date.now().toString(), type: 'info', title: 'Reservation released', message: 'The stock is available again.' });
      setReleasing(null);
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <>
      <div className="glass-panel" style={{ padding: '1.5rem' }}>
        <h2 style={{ fontSize: '1.125rem', fontWeight: 600, margin: '0 0 1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Lock size={18} color="#c084fc" /> Reserved stock
        </h2>
        <div className="data-table-container">
          <table className="data-table responsive-table">
            <thead>
              <tr><th>For</th><th style={{ textAlign: 'right' }}>Held</th><th style={{ textAlign: 'right' }}>Reserved in total</th><th>Status</th><th>Since</th><th></th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td data-label="For" style={{ fontWeight: 600 }}>
                    {r.orderId ? <Link to={`/orders/${r.orderId}`} style={{ color: '#38bdf8' }}>Order · {r.customerName}</Link> : <Link to={`/production/${r.jobId}`} style={{ color: '#38bdf8' }}>Job · {r.jobDescription}</Link>}
                    {r.closeReason && <div className="form-hint">{r.status === 'released' ? `Released${r.closedByName ? ` by ${r.closedByName}` : ''}: ` : ''}{r.closeReason}</div>}
                  </td>
                  <td data-label="Held" style={{ textAlign: 'right', fontWeight: 600 }}>{formatQty(r.quantity)} {unitOfMeasure}</td>
                  <td data-label="Reserved" style={{ textAlign: 'right' }}>{formatQty(r.reservedQuantity)}</td>
                  <td data-label="Status"><span className={`badge ${STATUS_BADGE[r.status]}`}>{r.status}</span></td>
                  <td data-label="Since">{r.createdAt.slice(0, 10)} <span className="form-hint">by {r.createdByName}</span></td>
                  <td style={{ textAlign: 'right' }}>
                    {can('manageOperations') && r.status === 'active' && (
                      <button className="btn btn-ghost" style={{ fontSize: '0.75rem' }} onClick={() => { setReason(''); setError(''); setReleasing(r); }}>Release</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {releasing && (
        <Modal isOpen onClose={() => setReleasing(null)} title="Release reservation">
          {error && <div className="form-error-banner">{error}</div>}
          <form onSubmit={release}>
            <p className="form-hint" style={{ marginBottom: '0.75rem' }}>
              {formatQty(releasing.quantity)} {unitOfMeasure} held for {releasing.orderId ? `${releasing.customerName}'s order` : `the job "${releasing.jobDescription}"`} becomes available to others.
            </p>
            <div className="form-group">
              <label className="form-label" htmlFor="release-reason">Reason</label>
              <input id="release-reason" className="form-input" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
            <div className="form-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setReleasing(null)}>Back</button>
              <button type="submit" className="btn btn-danger">Release</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
};
