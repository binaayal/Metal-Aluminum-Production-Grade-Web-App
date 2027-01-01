import React, { useState } from 'react';
import { Modal } from '../../components/common/Modal';
import { localDate } from '../../api/dates';
import { newIdempotencyKey } from '../../api/money';
import * as purchasingApi from '../../api/purchasing';
import { formatQty, parseQty, type PurchaseOrder } from '../../api/purchasing';
import { t } from '../../i18n';
import { DateInput } from '../../components/common/DateInput';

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
    if (entered.length === 0) return setError(t('purchasing.receive.enterOne'));
    for (const l of entered) {
      const q = parseQty(qty[l.id]);
      if (q === null) return setError(t('purchasing.receive.qtyInvalid', { item: l.itemName }));
      if (q > l.outstanding) return setError(t('purchasing.receive.tooMuch', { qty: formatQty(l.outstanding), unit: l.unitOfMeasure, item: l.itemName }));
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
    <Modal isOpen onClose={onClose} title={t('purchasing.receive.title', { ref: order.ref })}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <p className="form-hint" style={{ marginBottom: '0.75rem' }}>{t('purchasing.receive.hint')}</p>
        {open.map((l) => (
          <div className="form-group" key={l.id}>
            <label className="form-label" htmlFor={`recv-${l.id}`}>
              {l.itemName} <span className="form-hint">{t('purchasing.receive.stillExpected', { qty: formatQty(l.outstanding), unit: l.unitOfMeasure })}</span>
            </label>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <input id={`recv-${l.id}`} className="form-input" inputMode="decimal" placeholder={t('purchasing.receive.qtyPlaceholder', { unit: l.unitOfMeasure })} value={qty[l.id] ?? ''} onChange={(e) => setQty((q) => ({ ...q, [l.id]: e.target.value }))} />
              <button type="button" className="btn btn-ghost" style={{ fontSize: '0.75rem', whiteSpace: 'nowrap' }} onClick={() => setQty((q) => ({ ...q, [l.id]: String(l.outstanding) }))}>
                {t('purchasing.receive.all')}
              </button>
            </div>
          </div>
        ))}
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="recv-date">{t('purchasing.receive.on')}</label>
            <DateInput id="recv-date" className="form-input" min={order.orderDate} max={localDate(0)} value={receivedOn} onChange={(v) => setReceivedOn(v)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="recv-note">{t('purchasing.receive.noteNo')}</label>
            <input id="recv-note" className="form-input" maxLength={120} value={deliveryNote} onChange={(e) => setDeliveryNote(e.target.value)} />
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="recv-by">{t('purchasing.receive.by')}</label>
            <input id="recv-by" className="form-input" maxLength={120} placeholder={t('purchasing.receive.byPlaceholder')} value={deliveredBy} onChange={(e) => setDeliveredBy(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="recv-notes">{t('purchasing.receive.notes')}</label>
            <input id="recv-notes" className="form-input" placeholder={t('purchasing.receive.notesPlaceholder')} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? t('common.saving') : t('purchasing.receive.submit')}</button>
        </div>
      </form>
    </Modal>
  );
};
