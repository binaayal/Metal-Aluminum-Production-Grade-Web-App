import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Modal } from '../../components/common/Modal';
import { useAuth } from '../../context/AuthContext';
import { formatETB } from '../../api/money';
import { localDate } from '../../api/dates';
import * as ordersApi from '../../api/orders';
import * as financeApi from '../../api/finance';
import { formatQty } from '../../api/purchasing';
import type { Order } from '../../types/domain';

// Record the hand-over; the server fulfils the order in the same step
export const DeliveryModal: React.FC<{ order: Order; onClose: () => void; onDone: () => void }> = ({ order, onClose, onDone }) => {
  const { can } = useAuth();
  const [deliveredOn, setDeliveredOn] = useState(localDate(0));
  const [deliveredBy, setDeliveredBy] = useState('');
  const [receivedBy, setReceivedBy] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // Delivery takes the goods out of stock: warn now if some aren't there
  const { data: stock } = useQuery({ queryKey: ['order', order.id, 'stock'], queryFn: () => ordersApi.getOrderStock(order.id) });
  const missing = (stock?.lines ?? []).filter((l) => l.ordered > l.reserved + Math.max(0, l.availableNow));
  const { data: payments } = useQuery({
    queryKey: ['finance', 'order-payments', order.id],
    queryFn: () => financeApi.getOrderPayments(order.id),
    enabled: can('viewFinance')
  });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deliveredBy.trim()) return setError('Enter who delivered it.');
    setSubmitting(true);
    setError('');
    try {
      await ordersApi.recordDelivery(order.id, {
        deliveredOn,
        deliveredBy: deliveredBy.trim(),
        receivedBy: receivedBy.trim() || undefined,
        note: note.trim() || undefined,
        version: order.version
      });
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.statusCode === 409 ? 'Someone else changed this order. Close and reopen it to see the latest version.' : err.message);
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={`Deliver to ${order.customerName}`}>
      {error && <div className="form-error-banner">{error}</div>}
      {missing.length > 0 && (
        <div className="form-error-banner">
          Not in stock, so the delivery will be refused:{' '}
          {missing.map((l) => `${formatQty(l.ordered - l.reserved - Math.max(0, l.availableNow))} × ${l.finishedGoodName}`).join(', ')}. Log the production or correct the stock first.
        </div>
      )}
      {payments && payments.outstanding !== null && payments.outstanding > 0 && (
        <div className="info-banner">
          {formatETB(payments.outstanding)} is still owed. You can deliver now; the balance stays on Money Owed until it's paid.
        </div>
      )}
      <form onSubmit={submit}>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="del-date">Delivered on</label>
            <input id="del-date" type="date" className="form-input" max={localDate(0)} value={deliveredOn} onChange={(e) => setDeliveredOn(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="del-by">Delivered by</label>
            <input id="del-by" className="form-input" maxLength={120} placeholder="Driver or staff name" value={deliveredBy} onChange={(e) => setDeliveredBy(e.target.value)} />
          </div>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="del-received">Received by (optional)</label>
          <input id="del-received" className="form-input" maxLength={120} placeholder="Who signed for it at the customer" value={receivedBy} onChange={(e) => setReceivedBy(e.target.value)} />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="del-note">Note (optional)</label>
          <input id="del-note" className="form-input" placeholder="e.g. delivery note number, site" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? 'Saving…' : 'Record delivery and ship'}</button>
        </div>
      </form>
    </Modal>
  );
};
