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

const ReasonModal: React.FC<{ title: string; hint: string; action: string; onClose: () => void; onSubmit: (reason: string) => Promise<void> }> = ({ title, hint, action, onClose, onSubmit }) => {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 3) return setError('Say why, so others understand later.');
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
          <label className="form-label" htmlFor="po-reason">Reason</label>
          <input id="po-reason" className="form-input" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Back</button>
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

  if (isLoading) return <div className="empty-state">Loading…</div>;
  if (error || !po) return <div className="empty-state">Purchase order not found. <Link to="/purchasing">Back to purchasing</Link></div>;

  const manage = can('manageOperations');
  const refresh = () => invalidateAfter(queryClient, 'purchasing');
  const run = (title: string, action: () => Promise<unknown>) => async () => {
    try {
      await action();
      refresh();
      setToast({ id: Date.now().toString(), type: 'success', title, message: po.ref });
    } catch (err: any) {
      setToast({ id: Date.now().toString(), type: 'error', title: 'Not saved', message: err.message });
    }
  };
  const isOpen = po.status === 'sent' || po.status === 'partially_received';

  return (
    <div className="page">
      <div className="page-header no-print">
        <div>
          <Link to="/purchasing" className="btn btn-ghost" style={{ padding: '0.25rem 0.5rem', marginBottom: '0.5rem' }}><ArrowLeft size={14} /> Purchasing</Link>
          <h1 className="page-title">
            {po.ref} <span className={`badge ${PO_STATUS_BADGE[po.status]}`}>{PO_STATUS_LABEL[po.status]}</span>
          </h1>
          <p className="page-subtitle">
            {po.supplierName} · created by {po.createdByName} on {po.createdAt.slice(0, 10)}
            {po.sentAt && ` · sent ${po.sentAt.slice(0, 10)} by ${po.sentByName}`}
          </p>
        </div>
        <div className="page-actions">
          {can('logProduction') && (po.status === 'sent' || po.status === 'partially_received') && (
            <button className="btn btn-primary" onClick={() => setReceiving(true)}><PackageCheck size={16} /> Receive goods</button>
          )}
          <button className="btn btn-secondary" onClick={() => window.print()}><Printer size={16} /> Print / PDF</button>
          {manage && po.status === 'draft' && (
            <>
              <button className="btn btn-secondary" onClick={() => setEditing(true)}><Pencil size={16} /> Edit</button>
              <button className="btn btn-primary" onClick={run('Marked as sent', () => purchasingApi.sendPurchaseOrder(po.id))}><Send size={16} /> Mark sent</button>
            </>
          )}
          {manage && (po.status === 'draft' || po.status === 'sent') && (
            <button className="btn btn-ghost" onClick={() => setClosing('cancel')}><XCircle size={16} /> Cancel order</button>
          )}
          {manage && po.status === 'partially_received' && (
            <button className="btn btn-ghost" onClick={() => setClosing('close')}><Ban size={16} /> Close short</button>
          )}
        </div>
      </div>

      {po.closeReason && (
        <div className="info-banner no-print">
          {po.status === 'cancelled' ? 'Cancelled' : 'Closed short'} by {po.closedByName} on {po.closedAt?.slice(0, 10)}: {po.closeReason}
        </div>
      )}

      {/* The order the supplier receives; printing shows only this */}
      <div className="glass-panel print-doc" style={{ padding: '2rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap', marginBottom: '1.5rem' }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: '1.25rem', letterSpacing: '-0.01em' }}>METAL &amp; ALUMINUM WORKS</div>
            <div className="form-hint">Purchase order</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontWeight: 800, fontSize: '1.25rem' }}>{po.ref}</div>
            <div className="form-hint">Date: {po.orderDate}</div>
            {po.expectedDate && <div className="form-hint">Deliver by: {po.expectedDate}</div>}
          </div>
        </div>
        <div style={{ marginBottom: '1.5rem' }}>
          <div className="form-hint">Supplier</div>
          <div style={{ fontWeight: 700, fontSize: '1.0625rem' }}>{po.supplierName}</div>
          <div className="form-hint no-print">For: {po.categoryName} / {po.subcategoryName}</div>
        </div>

        <div className="data-table-container">
          <table className="data-table responsive-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Item</th>
                <th>Specification</th>
                <th style={{ textAlign: 'right' }}>Qty</th>
                <th style={{ textAlign: 'right' }}>Unit price</th>
                <th style={{ textAlign: 'right' }}>Amount</th>
                {po.status !== 'draft' && <th className="no-print" style={{ textAlign: 'right' }}>Received</th>}
                {isOpen && <th className="no-print" style={{ textAlign: 'right' }}>Still to come</th>}
              </tr>
            </thead>
            <tbody>
              {po.lines.map((l, i) => (
                <tr key={l.id}>
                  <td data-label="#">{i + 1}</td>
                  <td data-label="Item" style={{ fontWeight: 600 }}>{l.itemName}</td>
                  <td data-label="Specification">{l.notes ?? '—'}</td>
                  <td data-label="Qty" style={{ textAlign: 'right' }}>{formatQty(l.quantity)} {l.unitOfMeasure}</td>
                  <td data-label="Unit price" className="money" style={{ textAlign: 'right' }}>{formatETB(l.unitPrice)}</td>
                  <td data-label="Amount" className="money" style={{ textAlign: 'right', fontWeight: 600 }}>{formatETB(l.lineTotal)}</td>
                  {po.status !== 'draft' && <td data-label="Received" className="no-print" style={{ textAlign: 'right' }}>{formatQty(l.received)}</td>}
                  {isOpen && <td data-label="Still to come" className="no-print" style={{ textAlign: 'right', color: l.outstanding ? '#fbbf24' : undefined }}>{formatQty(l.outstanding)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <dl className="pricing-summary" style={{ marginTop: '1.25rem' }}>
          <dt>Subtotal (excl. VAT)</dt>
          <dd className="money">{formatETB(po.ordered.subtotal)}</dd>
          <dt>VAT {bpToPercentText(po.vatRateBp)}%</dt>
          <dd className="money">{formatETB(po.ordered.vat)}</dd>
          <dt>Total (incl. VAT)</dt>
          <dd className="money" style={{ fontWeight: 800 }}>{formatETB(po.ordered.total)}</dd>
        </dl>
        {po.notes && <div style={{ marginTop: '1.5rem', fontSize: '0.875rem', whiteSpace: 'pre-wrap' }}>{po.notes}</div>}
        <div style={{ marginTop: '1rem', fontSize: '0.875rem' }}>Please quote {po.ref} on your delivery note and invoice.</div>
      </div>

      <OrderBillsPanel order={po} setToast={setToast} />

      {po.receipts.length > 0 && (
        <div className="glass-panel no-print" style={{ padding: '1.5rem' }}>
          <h2 style={{ fontSize: '1.125rem', fontWeight: 600, margin: '0 0 1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <PackageCheck size={18} color="#34d399" /> Deliveries received
          </h2>
          <div className="data-table-container">
            <table className="data-table responsive-table">
              <thead>
                <tr><th>Note</th><th>Received</th><th>Items</th><th>Delivery</th><th style={{ textAlign: 'right' }}>Value excl. VAT</th></tr>
              </thead>
              <tbody>
                {po.receipts.map((r) => (
                  <tr key={r.id}>
                    <td data-label="Note" style={{ fontWeight: 700 }}>{r.ref}</td>
                    <td data-label="Received">
                      {r.receivedOn}
                      <div className="form-hint">by {r.receivedByName}</div>
                    </td>
                    <td data-label="Items">
                      {r.lines.map((l) => (
                        <div key={l.purchaseOrderLineId}>{formatQty(l.quantity)} {l.unitOfMeasure} {l.itemName}</div>
                      ))}
                    </td>
                    <td data-label="Delivery">
                      {[r.deliveryNote && `Delivery note ${r.deliveryNote}`, r.deliveredBy].filter(Boolean).join(' · ') || '—'}
                      {r.notes && <div className="form-hint">{r.notes}</div>}
                    </td>
                    <td data-label="Value" className="money" style={{ textAlign: 'right' }}>{formatETB(r.lines.reduce((s, l) => s + l.value, 0))}</td>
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
            setToast({ id: Date.now().toString(), type: 'success', title: 'Goods received', message: 'Stock updated.' });
          }}
        />
      )}
      {editing && <PurchaseOrderFormModal order={po} onClose={() => setEditing(false)} onSaved={refresh} />}
      {closing === 'cancel' && (
        <ReasonModal
          title={`Cancel ${po.ref}`}
          hint="Nothing has arrived on this order. Cancelling removes it from the budget commitment."
          action="Cancel order"
          onClose={() => setClosing(null)}
          onSubmit={(reason) => run('Order cancelled', () => purchasingApi.cancelPurchaseOrder(po.id, reason))()}
        />
      )}
      {closing === 'close' && (
        <ReasonModal
          title={`Close ${po.ref} short`}
          hint="What hasn't arrived is no longer expected. The order keeps what was received."
          action="Close short"
          onClose={() => setClosing(null)}
          onSubmit={(reason) => run('Order closed short', () => purchasingApi.closePurchaseOrder(po.id, reason))()}
        />
      )}
    </div>
  );
};

