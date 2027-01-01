import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Boxes, CheckCircle2, Hammer, Lock } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Modal } from '../../components/common/Modal';
import { ToastMessage } from '../../components/common/Toast';
import { invalidateAfter } from '../../api/invalidation';
import * as ordersApi from '../../api/orders';
import type { OrderStockLine } from '../../api/orders';
import { formatQty } from '../../api/purchasing';
import type { Order } from '../../types/domain';
import { t } from '../../i18n';
import { statusLabel } from '../../i18n/labels';
import { DateInput } from '../../components/common/DateInput';

const MakeJobModal: React.FC<{ order: Order; line: OrderStockLine; onClose: () => void; onDone: (msg: string, jobId: string, short: boolean) => void }> = ({ order, line, onClose, onDone }) => {
  const [qty, setQty] = useState(String(Math.max(1, Math.ceil(line.toMake))));
  const [date, setDate] = useState(order.requestedDeliveryDate);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const quantity = Number(qty);
    if (!Number.isInteger(quantity) || quantity <= 0) return setError(t('orders.make.wholeNumber'));
    setSubmitting(true);
    try {
      const { job, materials } = await ordersApi.createJobForLine(order.id, { orderLineItemId: line.orderLineItemId, quantity, targetCompletionDate: date });
      const short = materials?.materials.filter((m) => m.short > 0) ?? [];
      onDone(
        !materials
          ? t('orders.make.noRecipe')
          : short.length === 0
            ? t('orders.make.allReserved')
            : t('orders.make.short', { list: short.map((m) => `${formatQty(m.short)} ${m.unitOfMeasure} ${m.materialName}`).join(', ') }),
        job.id,
        short.length > 0
      );
      onClose();
    } catch (err: any) {
      setError(err.message);
      setSubmitting(false);
    }
  };
  return (
    <Modal isOpen onClose={onClose} title={t('orders.make.title', { product: line.finishedGoodName })}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <p className="form-hint" style={{ marginBottom: '0.75rem' }}>
          {t('orders.make.hint')}
        </p>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="make-qty">{t('orders.make.units')}</label>
            <input id="make-qty" className="form-input" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="make-date">{t('orders.make.finishBy')}</label>
            <DateInput id="make-date" className="form-input" value={date} onChange={(v) => setDate(v)} />
          </div>
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? t('common.creating') : t('orders.make.submit')}</button>
        </div>
      </form>
    </Modal>
  );
};

// Stock check → reserve → job, for one customer order
export const OrderStockPanel: React.FC<{ order: Order; setToast: (t: ToastMessage) => void }> = ({ order, setToast }) => {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const [making, setMaking] = useState<OrderStockLine | null>(null);
  const [busy, setBusy] = useState(false);
  const { data: s } = useQuery({ queryKey: ['order', order.id, 'stock'], queryFn: () => ordersApi.getOrderStock(order.id) });
  if (!s) return null;
  const open = order.status !== 'Fulfilled' && order.status !== 'Cancelled';
  const manage = can('manageOperations') && open;
  const canReserve = s.lines.some((l) => l.reservableNow > 0);
  const refresh = () => {
    invalidateAfter(queryClient, 'order');
    invalidateAfter(queryClient, 'stockMovement');
  };

  const reserve = async () => {
    setBusy(true);
    try {
      const after = await ordersApi.reserveOrderStock(order.id);
      refresh();
      setToast({ id: Date.now().toString(), type: 'success', title: after.ready ? t('orders.stock.ready') : t('orders.stock.reserved'), message: after.ready ? t('orders.stock.readyMessage') : t('orders.stock.reservedMessage') });
    } catch (err: any) {
      setToast({ id: Date.now().toString(), type: 'error', title: t('production.materials.notReserved'), message: err.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="glass-panel" style={{ padding: '1.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
          <h2 style={{ fontSize: '1.125rem', fontWeight: 600, margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Boxes size={18} color="#38bdf8" /> {t('orders.stock.title')}
            {s.ready && <span className="badge badge-completed" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}><CheckCircle2 size={12} /> {t('orders.stock.readyBadge')}</span>}
          </h2>
          {manage && canReserve && (
            <button className="btn btn-primary" style={{ fontSize: '0.8125rem' }} disabled={busy} onClick={reserve}><Lock size={14} /> {t('orders.stock.reserve')}</button>
          )}
        </div>
        <div className="data-table-container">
          <table className="data-table responsive-table">
            <thead>
              <tr>
                <th>{t('common.product')}</th>
                <th style={{ textAlign: 'right' }}>{t('orders.stock.ordered')}</th>
                <th style={{ textAlign: 'right' }}>{t('orders.stock.held')}</th>
                <th style={{ textAlign: 'right' }}>{t('orders.stock.free')}</th>
                <th style={{ textAlign: 'right' }}>{t('orders.stock.notInStock')}</th>
                <th style={{ textAlign: 'right' }}>{t('orders.stock.beingMade')}</th>
                <th style={{ textAlign: 'right' }}>{t('orders.stock.toMake')}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {s.lines.map((l) => (
                <tr key={l.orderLineItemId}>
                  <td data-label={t('common.product')} style={{ fontWeight: 600 }}>{l.finishedGoodName}</td>
                  <td data-label={t('orders.stock.ordered')} style={{ textAlign: 'right' }}>{formatQty(l.ordered)}</td>
                  <td data-label={t('orders.stock.heldShort')} style={{ textAlign: 'right', fontWeight: 600, color: l.stillNeeded === 0 ? '#34d399' : undefined }}>{formatQty(l.reserved)}</td>
                  <td data-label={t('orders.stock.free')} style={{ textAlign: 'right' }}>{formatQty(Math.max(0, l.availableNow))}</td>
                  <td data-label={t('orders.stock.notInStock')} style={{ textAlign: 'right' }}>{formatQty(l.shortfall)}</td>
                  <td data-label={t('orders.stock.beingMade')} style={{ textAlign: 'right' }}>{formatQty(l.inProduction)}</td>
                  <td data-label={t('orders.stock.toMake')} style={{ textAlign: 'right', fontWeight: 600, color: l.toMake > 0 ? '#f87171' : undefined }}>{formatQty(l.toMake)}</td>
                  <td style={{ textAlign: 'right' }}>
                    {/* Only offered when neither stock nor running jobs cover the line */}
                    {manage && l.toMake > 0 && (
                      <button className="btn btn-secondary" style={{ fontSize: '0.75rem', padding: '0.375rem 0.625rem' }} onClick={() => setMaking(l)}>
                        <Hammer size={12} /> {t('orders.stock.make', { qty: formatQty(Math.ceil(l.toMake)) })}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {s.jobs.length > 0 && (
          <p className="form-hint" style={{ marginTop: '0.75rem' }}>
            {t('orders.stock.jobs')}{s.jobs.map((j, i) => (
              <React.Fragment key={j.id}>{i > 0 && ', '}<Link to={`/production/${j.id}`} style={{ color: '#38bdf8' }}>{j.description}</Link> ({j.producedQuantity}/{j.targetQuantity}, {statusLabel(j.status)})</React.Fragment>
            ))}
          </p>
        )}
        {open && !s.ready && <p className="form-hint" style={{ marginTop: '0.5rem' }}>{t('orders.stock.autoHold')}</p>}
      </div>
      {making && (
        <MakeJobModal
          order={order}
          line={making}
          onClose={() => setMaking(null)}
          onDone={(msg, _jobId, short) => {
            refresh();
            setToast({ id: Date.now().toString(), type: short ? 'info' : 'success', title: t('orders.make.started'), message: msg });
          }}
        />
      )}
    </>
  );
};
