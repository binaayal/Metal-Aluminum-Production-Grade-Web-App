import React, { useState } from 'react';
import { Modal } from '../../components/common/Modal';
import { localDate } from '../../api/dates';
import { newIdempotencyKey } from '../../api/money';
import * as purchasingApi from '../../api/purchasing';
import { formatQty, parseQty, type PurchaseOrder } from '../../api/purchasing';

// Record what arrived in one delivery; stock goes up in the same step
export const ReceiveGoodsModal: React.FC<{ order: PurchaseOrder; onClose: () => void; onDone: () => void }> = ({ order, onClose, onDone }) => {
  const open = order.lines.filter((l) => l.outstanding > 0);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [receivedOn, setReceivedOn] = useState(localDate(0));
  const [deliveredBy, setDeliveredBy] = useState('');
  const [deliveryNote, setDeliveryNote] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey] = useState(newIdempotencyKey);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const entered = open.filter((l) => qty[l.id]?.trim());
    if (entered.length === 0) return setError('Enter the quantity that arrived for at least one item.');
    for (const l of entered) {
      const q = parseQty(qty[l.id]);
      if (q === null) return setError(`Enter a quantity for ${l.itemName} greater than zero, with at most 4 decimals.`);
      if (q > l.outstanding) return setError(`Only ${formatQty(l.outstanding)} ${l.unitOfMeasure} of ${l.itemName} is still expected.`);
    }
    setSubmitting(true);
    setError('');
    try {
      await purchasingApi.receiveGoods(order.id, {
        receivedOn,
        deliveredBy: deliveredBy.trim() || undefined,
        deliveryNote: deliveryNote.trim() || undefined,
        notes: notes.trim() || undefined,
        lines: entered.map((l) => ({ purchaseOrderLineId: l.id, quantity: parseQty(qty[l.id])! })),
        idempotencyKey
      });
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={`Receive goods on ${order.ref}`}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <p className="form-hint" style={{ marginBottom: '0.75rem' }}>Count what actually arrived. Leave a line empty if none of it came. Stock is updated when you save.</p>
        {open.map((l) => (
          <div className="form-group" key={l.id}>
            <label className="form-label" htmlFor={`recv-${l.id}`}>
              {l.itemName} <span className="form-hint">({formatQty(l.outstanding)} {l.unitOfMeasure} still expected)</span>
            </label>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <input id={`recv-${l.id}`} className="form-input" inputMode="decimal" placeholder={`Quantity (${l.unitOfMeasure})`} value={qty[l.id] ?? ''} onChange={(e) => setQty((q) => ({ ...q, [l.id]: e.target.value }))} />
              <button type="button" className="btn btn-ghost" style={{ fontSize: '0.75rem', whiteSpace: 'nowrap' }} onClick={() => setQty((q) => ({ ...q, [l.id]: String(l.outstanding) }))}>
                All of it
              </button>
            </div>
          </div>
        ))}
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="recv-date">Received on</label>
            <input id="recv-date" type="date" className="form-input" min={order.orderDate} max={localDate(0)} value={receivedOn} onChange={(e) => setReceivedOn(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="recv-note">Delivery note no. (optional)</label>
            <input id="recv-note" className="form-input" maxLength={120} value={deliveryNote} onChange={(e) => setDeliveryNote(e.target.value)} />
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="recv-by">Delivered by (optional)</label>
            <input id="recv-by" className="form-input" maxLength={120} placeholder="Driver or vehicle" value={deliveredBy} onChange={(e) => setDeliveredBy(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="recv-notes">Notes (optional)</label>
            <input id="recv-notes" className="form-input" placeholder="e.g. 2 sheets scratched" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? 'Saving…' : 'Receive into stock'}</button>
        </div>
      </form>
    </Modal>
  );
};
