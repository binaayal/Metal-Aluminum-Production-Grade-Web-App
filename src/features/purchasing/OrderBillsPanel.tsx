import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Plus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Modal } from '../../components/common/Modal';
import { ToastMessage } from '../../components/common/Toast';
import { formatETB, formatSantim, newIdempotencyKey, parseETB } from '../../api/money';
import { localDate } from '../../api/dates';
import { invalidateAfter } from '../../api/invalidation';
import * as financeApi from '../../api/finance';
import type { SupplierBill } from '../../api/finance';
import * as purchasingApi from '../../api/purchasing';
import type { PurchaseOrder } from '../../api/purchasing';
import { PayBillModal } from '../finance/BillsPage';

const BILL_BADGE: Record<SupplierBill['status'], string> = { open: 'badge-pending', overdue: 'badge-cancelled', paid: 'badge-completed', voided: 'badge-on_hold' };

const BillFromOrderModal: React.FC<{ order: PurchaseOrder; onClose: () => void; onDone: () => void }> = ({ order, onClose, onDone }) => {
  const cap = (order.status === 'closed' ? order.receivedValue.total : order.ordered.total) - order.billed;
  const suggested = Math.min(Math.max(order.receivedValue.total - order.billed, 0), Math.max(cap, 0));
  const [amountText, setAmountText] = useState(suggested > 0 ? formatSantim(suggested) : '');
  const [billDate, setBillDate] = useState(localDate(0));
  const [dueDate, setDueDate] = useState(localDate(30));
  const [reference, setReference] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey] = useState(newIdempotencyKey);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseETB(amountText);
    if (!amount) return setError('Enter the invoice amount including VAT, e.g. 4,600.00');
    if (amount > cap) return setError(`Only ${formatETB(Math.max(cap, 0))} of this order is left to bill.`);
    setSubmitting(true);
    setError('');
    try {
      await purchasingApi.billFromOrder(order.id, { amount, billDate, dueDate, reference: reference.trim() || undefined, idempotencyKey });
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.message);
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={`Bill for ${order.ref}`}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <p className="form-hint" style={{ marginBottom: '0.75rem' }}>
          Enter the supplier's invoice. Received and not yet billed: {formatETB(Math.max(order.receivedValue.total - order.billed, 0))}. Left to bill on the order: {formatETB(Math.max(cap, 0))}.
        </p>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="pob-amount">Amount incl. VAT (ETB)</label>
            <input id="pob-amount" className="form-input" inputMode="decimal" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="pob-ref">Invoice number</label>
            <input id="pob-ref" className="form-input" maxLength={120} value={reference} onChange={(e) => setReference(e.target.value)} />
          </div>
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="pob-date">Invoice date</label>
            <input id="pob-date" type="date" className="form-input" value={billDate} onChange={(e) => setBillDate(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="pob-due">Due date</label>
            <input id="pob-due" type="date" className="form-input" min={billDate} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </div>
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? 'Saving…' : 'Enter bill'}</button>
        </div>
      </form>
    </Modal>
  );
};

// Ordered → received → billed → paid for one order (owner, finance; the server enforces it too)
export const OrderBillsPanel: React.FC<{ order: PurchaseOrder; setToast: (t: ToastMessage) => void }> = ({ order, setToast }) => {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const [billing, setBilling] = useState(false);
  const [paying, setPaying] = useState<SupplierBill | null>(null);
  const { data: bills = [] } = useQuery({
    queryKey: ['finance', 'bills', 'po', order.id],
    queryFn: () => financeApi.getBills({ purchaseOrderId: order.id }),
    enabled: can('viewFinance')
  });
  if (!can('viewFinance') || order.status === 'draft') return null;

  const overBilled = order.billed > order.receivedValue.total;
  const cap = (order.status === 'closed' ? order.receivedValue.total : order.ordered.total) - order.billed;
  const done = (title: string) => () => {
    invalidateAfter(queryClient, 'purchasing');
    setToast({ id: Date.now().toString(), type: 'success', title, message: order.ref });
  };
  const stats: Array<[string, number, string?]> = [
    ['Ordered', order.status === 'closed' ? order.receivedValue.total : order.ordered.total],
    ['Received', order.receivedValue.total, '#34d399'],
    ['Billed', order.billed, overBilled ? '#fbbf24' : undefined],
    ['Paid', order.paid, '#34d399'],
    ['Still to pay', order.billed - order.paid, order.billed - order.paid > 0 ? '#f87171' : undefined]
  ];

  return (
    <>
      <div className="glass-panel no-print" style={{ padding: '1.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
          <h2 style={{ fontSize: '1.125rem', fontWeight: 600, margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <FileText size={18} color="#c084fc" /> Bills and payments
          </h2>
          {can('addMoney') && order.status !== 'cancelled' && cap > 0 && (
            <button className="btn btn-primary" style={{ fontSize: '0.8125rem' }} onClick={() => setBilling(true)}><Plus size={14} /> Bill from order</button>
          )}
        </div>
        <div className="stat-strip">
          {stats.map(([label, value, color]) => (
            <div key={label} className="stat-cell">
              <div className="form-hint">{label} <span style={{ opacity: 0.7 }}>incl. VAT</span></div>
              <div className="money" style={{ fontWeight: 700, fontSize: '1.0625rem', color: color ?? 'var(--text-main)' }}>{formatETB(value)}</div>
            </div>
          ))}
        </div>
        {overBilled && <div className="info-banner" style={{ marginTop: '0.75rem', marginBottom: 0 }}>Billed {formatETB(order.billed - order.receivedValue.total)} more than has been received. Check before paying.</div>}

        {bills.length > 0 && (
          <div className="data-table-container" style={{ marginTop: '1rem' }}>
            <table className="data-table responsive-table">
              <thead>
                <tr><th>Invoice</th><th>Date</th><th>Due</th><th style={{ textAlign: 'right' }}>Amount</th><th style={{ textAlign: 'right' }}>Left to pay</th><th>Status</th><th></th></tr>
              </thead>
              <tbody>
                {bills.map((b) => (
                  <tr key={b.id}>
                    <td data-label="Invoice" style={{ fontWeight: 600 }}>{b.reference ?? '—'}</td>
                    <td data-label="Date">{b.billDate}</td>
                    <td data-label="Due">{b.dueDate}</td>
                    <td data-label="Amount" className="money" style={{ textAlign: 'right' }}>{formatETB(b.amount)}</td>
                    <td data-label="Left to pay" className="money" style={{ textAlign: 'right' }}>{formatETB(b.remaining)}</td>
                    <td data-label="Status"><span className={`badge ${BILL_BADGE[b.status]}`}>{b.status}</span></td>
                    <td style={{ textAlign: 'right' }}>
                      {can('addMoney') && (b.status === 'open' || b.status === 'overdue') && (
                        <button className="btn btn-secondary" style={{ fontSize: '0.75rem', padding: '0.375rem 0.625rem' }} onClick={() => setPaying(b)}>Pay</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {billing && <BillFromOrderModal order={order} onClose={() => setBilling(false)} onDone={done('Bill entered')} />}
      {paying && <PayBillModal bill={paying} onClose={() => setPaying(null)} onDone={done('Payment recorded')} />}
    </>
  );
};
