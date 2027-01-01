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
import { t } from '../../i18n';
import { DateInput } from '../../components/common/DateInput';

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
    if (!deliveredBy.trim()) return setError(t('orders.delivery.whoDelivered'));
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
      setError(err.statusCode === 409 ? t('orders.conflict') : err.message);
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={t('orders.delivery.title', { customer: order.customerName ?? '' })}>
      {error && <div className="form-error-banner">{error}</div>}
      {missing.length > 0 && (
        <div className="form-error-banner">
          {t('orders.delivery.notInStock', { list: missing.map((l) => `${formatQty(l.ordered - l.reserved - Math.max(0, l.availableNow))} × ${l.finishedGoodName}`).join(', ') })}
        </div>
      )}
      {payments && payments.outstanding !== null && payments.outstanding > 0 && (
        <div className="info-banner">
          {t('orders.delivery.stillOwed', { amount: formatETB(payments.outstanding) })}
        </div>
      )}
      <form onSubmit={submit}>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="del-date">{t('orders.delivery.on')}</label>
            <DateInput id="del-date" className="form-input" max={localDate(0)} value={deliveredOn} onChange={(v) => setDeliveredOn(v)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="del-by">{t('orders.delivery.by')}</label>
            <input id="del-by" className="form-input" maxLength={120} placeholder={t('orders.delivery.byPlaceholder')} value={deliveredBy} onChange={(e) => setDeliveredBy(e.target.value)} />
          </div>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="del-received">{t('orders.delivery.received')}</label>
          <input id="del-received" className="form-input" maxLength={120} placeholder={t('orders.delivery.receivedPlaceholder')} value={receivedBy} onChange={(e) => setReceivedBy(e.target.value)} />
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="del-note">{t('orders.delivery.note')}</label>
          <input id="del-note" className="form-input" placeholder={t('orders.delivery.notePlaceholder')} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? t('common.saving') : t('orders.delivery.submit')}</button>
        </div>
      </form>
    </Modal>
  );
};
