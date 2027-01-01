import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { ArrowLeft, Ban, PackageCheck, Pencil, Printer, Send, XCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Modal } from '../../components/common/Modal';
import { ToastMessage } from '../../components/common/Toast';
import { formatETB } from '../../api/money';
import { bpToPercentText } from '../../api/pricing';
import { invalidateAfter } from '../../api/invalidation';
import * as purchasingApi from '../../api/purchasing';
import { formatQty, PO_STATUS_BADGE, PO_STATUS_LABEL } from '../../api/purchasing';
import { PurchaseOrderFormModal } from './PurchaseOrderFormModal';
import { ReceiveGoodsModal } from './ReceiveGoodsModal';
import { OrderBillsPanel } from './OrderBillsPanel';
import { t } from '../../i18n';
import { formatDate, formatDateBoth } from '../../i18n/format';

const ReasonModal: React.FC<{ title: string; hint: string; action: string; onClose: () => void; onSubmit: (reason: string) => Promise<void> }> = ({ title, hint, action, onClose, onSubmit }) => {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 3) return setError(t('purchasing.reason.sayWhy'));
    try {
      await onSubmit(reason.trim());
      onClose();
    } catch (err: any) {
      setError(err.message);
    }
  };
  return (
    <Modal isOpen onClose={onClose} title={title}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <p className="form-hint" style={{ marginBottom: '0.75rem' }}>{hint}</p>
        <div className="form-group">
          <label className="form-label" htmlFor="po-reason">{t('common.reason')}</label>
          <input id="po-reason" className="form-input" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>{t('common.back')}</button>
          <button type="submit" className="btn btn-danger">{action}</button>
        </div>
      </form>
    </Modal>
  );
};

export const PurchaseOrderDetail: React.FC = () => {
  const { orderId } = useParams<{ orderId: string }>();
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const { setToast } = useOutletContext<{ setToast: (t: ToastMessage) => void }>();
  const [editing, setEditing] = useState(false);
  const [closing, setClosing] = useState<'cancel' | 'close' | null>(null);
  const [receiving, setReceiving] = useState(false);
  const { data: po, isLoading, error } = useQuery({ queryKey: ['purchasing', 'order', orderId], queryFn: () => purchasingApi.getPurchaseOrder(orderId!), enabled: !!orderId });

  if (isLoading) return <div className="empty-state">{t('common.loading')}</div>;
  if (error || !po) return <div className="empty-state">{t('purchasing.detail.notFound')} <Link to="/purchasing">{t('purchasing.detail.back')}</Link></div>;

  const manage = can('manageOperations');
  const refresh = () => invalidateAfter(queryClient, 'purchasing');
  const run = (title: string, action: () => Promise<unknown>) => async () => {
    try {
      await action();
      refresh();
      setToast({ id: Date.now().toString(), type: 'success', title, message: po.ref });
    } catch (err: any) {
      setToast({ id: Date.now().toString(), type: 'error', title: t('common.notSaved'), message: err.message });
    }
  };
  const isOpen = po.status === 'sent' || po.status === 'partially_received';

  return (
    <div className="page">
      <div className="page-header no-print">
        <div>
          <Link to="/purchasing" className="btn btn-ghost" style={{ padding: '0.25rem 0.5rem', marginBottom: '0.5rem' }}><ArrowLeft size={14} /> {t('purchasing.title')}</Link>
          <h1 className="page-title">
            {po.ref} <span className={`badge ${PO_STATUS_BADGE[po.status]}`}>{PO_STATUS_LABEL[po.status]}</span>
          </h1>
          <p className="page-subtitle">
            {t('purchasing.detail.createdBy', { supplier: po.supplierName, name: po.createdByName, date: formatDate(po.createdAt) })}
            {po.sentAt && t('purchasing.detail.sentBy', { date: formatDate(po.sentAt), name: po.sentByName ?? '' })}
          </p>
        </div>
        <div className="page-actions">
          {can('logProduction') && (po.status === 'sent' || po.status === 'partially_received') && (
            <button className="btn btn-primary" onClick={() => setReceiving(true)}><PackageCheck size={16} /> {t('purchasing.detail.receive')}</button>
          )}
          <button className="btn btn-secondary" onClick={() => window.print()}><Printer size={16} /> {t('quotes.detail.print')}</button>
          {manage && po.status === 'draft' && (
            <>
              <button className="btn btn-secondary" onClick={() => setEditing(true)}><Pencil size={16} /> {t('common.edit')}</button>
              <button className="btn btn-primary" onClick={run(t('quotes.detail.markedSent'), () => purchasingApi.sendPurchaseOrder(po.id))}><Send size={16} /> {t('quotes.detail.markSent')}</button>
            </>
          )}
          {manage && (po.status === 'draft' || po.status === 'sent') && (
            <button className="btn btn-ghost" onClick={() => setClosing('cancel')}><XCircle size={16} /> {t('purchasing.detail.cancelOrder')}</button>
          )}
          {manage && po.status === 'partially_received' && (
            <button className="btn btn-ghost" onClick={() => setClosing('close')}><Ban size={16} /> {t('purchasing.detail.closeShort')}</button>
          )}
        </div>
      </div>

      {po.closeReason && (
        <div className="info-banner no-print">
          {t(po.status === 'cancelled' ? 'purchasing.detail.cancelledBy' : 'purchasing.detail.closedBy', { name: po.closedByName ?? '', date: formatDate(po.closedAt), reason: po.closeReason })}
        </div>
      )}

      {/* The order the supplier receives; printing shows only this */}
      <div className="glass-panel print-doc" style={{ padding: '2rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap', marginBottom: '1.5rem' }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: '1.25rem', letterSpacing: '-0.01em' }}>{t('shell.brand')}</div>
            <div className="form-hint">{t('purchasing.doc.title')}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontWeight: 800, fontSize: '1.25rem' }}>{po.ref}</div>
            <div className="form-hint">{t('quotes.doc.date', { date: formatDateBoth(po.orderDate) })}</div>
            {po.expectedDate && <div className="form-hint">{t('purchasing.doc.deliverBy', { date: formatDateBoth(po.expectedDate) })}</div>}
          </div>
        </div>
        <div style={{ marginBottom: '1.5rem' }}>
          <div className="form-hint">{t('common.supplier')}</div>
          <div style={{ fontWeight: 700, fontSize: '1.0625rem' }}>{po.supplierName}</div>
          <div className="form-hint no-print">{t('purchasing.doc.for', { category: po.categoryName, subcategory: po.subcategoryName })}</div>
        </div>

        <div className="data-table-container">
          <table className="data-table responsive-table">
            <thead>
              <tr>
                <th>#</th>
                <th>{t('common.item')}</th>
                <th>{t('quotes.doc.specification')}</th>
                <th style={{ textAlign: 'right' }}>{t('common.qty')}</th>
                <th style={{ textAlign: 'right' }}>{t('common.unitPrice')}</th>
                <th style={{ textAlign: 'right' }}>{t('common.amount')}</th>
                {po.status !== 'draft' && <th className="no-print" style={{ textAlign: 'right' }}>{t('purchasing.col.received')}</th>}
                {isOpen && <th className="no-print" style={{ textAlign: 'right' }}>{t('purchasing.doc.stillToCome')}</th>}
              </tr>
            </thead>
            <tbody>
              {po.lines.map((l, i) => (
                <tr key={l.id}>
                  <td data-label="#">{i + 1}</td>
                  <td data-label={t('common.item')} style={{ fontWeight: 600 }}>{l.itemName}</td>
                  <td data-label={t('quotes.doc.specification')}>{l.notes ?? '—'}</td>
                  <td data-label={t('common.qty')} style={{ textAlign: 'right' }}>{formatQty(l.quantity)} {l.unitOfMeasure}</td>
                  <td data-label={t('common.unitPrice')} className="money" style={{ textAlign: 'right' }}>{formatETB(l.unitPrice)}</td>
                  <td data-label={t('common.amount')} className="money" style={{ textAlign: 'right', fontWeight: 600 }}>{formatETB(l.lineTotal)}</td>
                  {po.status !== 'draft' && <td data-label={t('purchasing.col.received')} className="no-print" style={{ textAlign: 'right' }}>{formatQty(l.received)}</td>}
                  {isOpen && <td data-label={t('purchasing.doc.stillToCome')} className="no-print" style={{ textAlign: 'right', color: l.outstanding ? '#fbbf24' : undefined }}>{formatQty(l.outstanding)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <dl className="pricing-summary" style={{ marginTop: '1.25rem' }}>
          <dt>{t('pricing.subtotal')}</dt>
          <dd className="money">{formatETB(po.ordered.subtotal)}</dd>
          <dt>{t('pricing.vat', { rate: bpToPercentText(po.vatRateBp) })}</dt>
          <dd className="money">{formatETB(po.ordered.vat)}</dd>
          <dt>{t('pricing.total')}</dt>
          <dd className="money" style={{ fontWeight: 800 }}>{formatETB(po.ordered.total)}</dd>
        </dl>
        {po.notes && <div style={{ marginTop: '1.5rem', fontSize: '0.875rem', whiteSpace: 'pre-wrap' }}>{po.notes}</div>}
        <div style={{ marginTop: '1rem', fontSize: '0.875rem' }}>{t('purchasing.doc.quoteRef', { ref: po.ref })}</div>
      </div>

      <OrderBillsPanel order={po} setToast={setToast} />

      {po.receipts.length > 0 && (
        <div className="glass-panel no-print" style={{ padding: '1.5rem' }}>
          <h2 style={{ fontSize: '1.125rem', fontWeight: 600, margin: '0 0 1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <PackageCheck size={18} color="#34d399" /> {t('purchasing.deliveries.title')}
          </h2>
          <div className="data-table-container">
            <table className="data-table responsive-table">
              <thead>
                <tr><th>{t('purchasing.deliveries.note')}</th><th>{t('purchasing.col.received')}</th><th>{t('purchasing.deliveries.items')}</th><th>{t('purchasing.deliveries.delivery')}</th><th style={{ textAlign: 'right' }}>{t('purchasing.deliveries.value')}</th></tr>
              </thead>
              <tbody>
                {po.receipts.map((r) => (
                  <tr key={r.id}>
                    <td data-label={t('purchasing.deliveries.note')} style={{ fontWeight: 700 }}>{r.ref}</td>
                    <td data-label={t('purchasing.col.received')}>
                      {formatDate(r.receivedOn)}
                      <div className="form-hint">{t('purchasing.deliveries.by', { name: r.receivedByName })}</div>
                    </td>
                    <td data-label={t('purchasing.deliveries.items')}>
                      {r.lines.map((l) => (
                        <div key={l.purchaseOrderLineId}>{formatQty(l.quantity)} {l.unitOfMeasure} {l.itemName}</div>
                      ))}
                    </td>
                    <td data-label={t('purchasing.deliveries.delivery')}>
                      {[r.deliveryNote && t('purchasing.deliveries.deliveryNote', { note: r.deliveryNote }), r.deliveredBy].filter(Boolean).join(' · ') || '—'}
                      {r.notes && <div className="form-hint">{r.notes}</div>}
                    </td>
                    <td data-label={t('purchasing.deliveries.valueShort')} className="money" style={{ textAlign: 'right' }}>{formatETB(r.lines.reduce((s, l) => s + l.value, 0))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {receiving && (
        <ReceiveGoodsModal
          order={po}
          onClose={() => setReceiving(false)}
          onDone={() => {
            refresh();
            setToast({ id: Date.now().toString(), type: 'success', title: t('purchasing.received.title'), message: t('purchasing.received.message') });
          }}
        />
      )}
      {editing && <PurchaseOrderFormModal order={po} onClose={() => setEditing(false)} onSaved={refresh} />}
      {closing === 'cancel' && (
        <ReasonModal
          title={t('purchasing.cancel.title', { ref: po.ref })}
          hint={t('purchasing.cancel.hint')}
          action={t('purchasing.detail.cancelOrder')}
          onClose={() => setClosing(null)}
          onSubmit={(reason) => run(t('purchasing.cancel.done'), () => purchasingApi.cancelPurchaseOrder(po.id, reason))()}
        />
      )}
      {closing === 'close' && (
        <ReasonModal
          title={t('purchasing.close.title', { ref: po.ref })}
          hint={t('purchasing.close.hint')}
          action={t('purchasing.detail.closeShort')}
          onClose={() => setClosing(null)}
          onSubmit={(reason) => run(t('purchasing.close.done'), () => purchasingApi.closePurchaseOrder(po.id, reason))()}
        />
      )}
    </div>
  );
};

