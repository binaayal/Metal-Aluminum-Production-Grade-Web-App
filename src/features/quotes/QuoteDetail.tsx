import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { ArrowLeft, Check, Pencil, Printer, Send, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Modal } from '../../components/common/Modal';
import { ToastMessage } from '../../components/common/Toast';
import { PricingSummary } from '../../components/common/PricingSummary';
import { formatETB } from '../../api/money';
import { localDate } from '../../api/dates';
import { invalidateAfter } from '../../api/invalidation';
import * as quotesApi from '../../api/quotes';
import { QUOTE_BADGE, type Quote } from '../../api/quotes';
import { QuoteFormModal } from './QuoteFormModal';

const AcceptModal: React.FC<{ quote: Quote; onClose: () => void; onAccepted: (orderId: string) => void }> = ({ quote, onClose, onAccepted }) => {
  const [date, setDate] = useState(localDate(14));
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const { order } = await quotesApi.acceptQuote(quote.id, date);
      onAccepted(order.id);
    } catch (err: any) {
      setError(err.message);
      setSubmitting(false);
    }
  };
  return (
    <Modal isOpen onClose={onClose} title={`Customer accepted ${quote.ref}`}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <p className="form-hint" style={{ marginBottom: '1rem' }}>
          This creates an order for {quote.customerName} with the quoted lines and prices ({formatETB(quote.totals.total ?? 0)} incl. VAT).
          {quote.depositPercent > 0 && ` A ${quote.depositPercent}% deposit (${formatETB(quote.totals.depositRequired ?? 0)}) is due before production starts.`}
        </p>
        <div className="form-group">
          <label className="form-label" htmlFor="accept-delivery">Requested delivery date</label>
          <input id="accept-delivery" type="date" className="form-input" min={localDate(0)} value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? 'Creating order…' : 'Create order'}</button>
        </div>
      </form>
    </Modal>
  );
};

export const QuoteDetail: React.FC = () => {
  const { quoteId } = useParams<{ quoteId: string }>();
  const { can } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { setToast } = useOutletContext<{ setToast: (t: ToastMessage) => void }>();
  const [editing, setEditing] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const { data: quote, isLoading, error } = useQuery({ queryKey: ['quote', quoteId], queryFn: () => quotesApi.getQuote(quoteId!), enabled: !!quoteId });

  if (isLoading) return <div className="empty-state">Loading…</div>;
  if (error || !quote) return <div className="empty-state">Quote not found. <Link to="/quotes">Back to quotes</Link></div>;

  const canEdit = can('manageOperations');
  const open = quote.effectiveStatus === 'draft' || quote.effectiveStatus === 'sent';
  const run = (title: string, action: () => Promise<unknown>) => async () => {
    try {
      await action();
      invalidateAfter(queryClient, 'order');
      setToast({ id: Date.now().toString(), type: 'success', title, message: quote.ref });
    } catch (err: any) {
      setToast({ id: Date.now().toString(), type: 'error', title: 'Not saved', message: err.message });
    }
  };

  return (
    <div className="page">
      <div className="page-header no-print">
        <div>
          <Link to="/quotes" className="btn btn-ghost" style={{ padding: '0.25rem 0.5rem', marginBottom: '0.5rem' }}><ArrowLeft size={14} /> Quotes</Link>
          <h1 className="page-title">
            {quote.ref} <span className={`badge ${QUOTE_BADGE[quote.effectiveStatus]}`}>{quote.effectiveStatus}</span>
          </h1>
          <p className="page-subtitle">
            Created by {quote.createdByName} on {quote.createdAt.slice(0, 10)}
            {quote.sentAt && ` · sent ${quote.sentAt.slice(0, 10)}`}
            {quote.decidedAt && ` · ${quote.status} ${quote.decidedAt.slice(0, 10)} by ${quote.decidedByName}`}
          </p>
        </div>
        <div className="page-actions">
          <button className="btn btn-secondary" onClick={() => window.print()}><Printer size={16} /> Print / PDF</button>
          {canEdit && quote.effectiveStatus === 'draft' && (
            <>
              <button className="btn btn-secondary" onClick={() => setEditing(true)}><Pencil size={16} /> Edit</button>
              <button className="btn btn-secondary" onClick={run('Marked as sent', () => quotesApi.sendQuote(quote.id))}><Send size={16} /> Mark sent</button>
            </>
          )}
          {canEdit && open && (
            <>
              <button className="btn btn-primary" onClick={() => setAccepting(true)}><Check size={16} /> Accepted</button>
              <button className="btn btn-ghost" onClick={run('Quote rejected', () => quotesApi.rejectQuote(quote.id))}><X size={16} /> Rejected</button>
            </>
          )}
          {canEdit && quote.effectiveStatus === 'expired' && (
            <button className="btn btn-ghost" onClick={run('Quote rejected', () => quotesApi.rejectQuote(quote.id))}><X size={16} /> Close as rejected</button>
          )}
          {quote.orderId && <Link className="btn btn-primary" to={`/orders/${quote.orderId}`}>Open order</Link>}
        </div>
      </div>

      {quote.effectiveStatus === 'expired' && (
        <div className="form-error-banner no-print">This quote expired on {quote.validUntil}. Prices may have changed: create a new quote to continue.</div>
      )}

      {/* The document the customer receives; printing shows only this */}
      <div className="glass-panel print-doc" style={{ padding: '2rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap', marginBottom: '1.5rem' }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: '1.25rem', letterSpacing: '-0.01em' }}>METAL &amp; ALUMINUM WORKS</div>
            <div className="form-hint">Quotation</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontWeight: 800, fontSize: '1.25rem' }}>{quote.ref}</div>
            <div className="form-hint">Date: {(quote.sentAt ?? quote.createdAt).slice(0, 10)}</div>
            <div className="form-hint">Valid until: {quote.validUntil}</div>
          </div>
        </div>

        <div style={{ marginBottom: '1.5rem' }}>
          <div className="form-hint">Prepared for</div>
          <div style={{ fontWeight: 700, fontSize: '1.0625rem' }}>{quote.customerName}</div>
        </div>

        <div className="data-table-container">
          <table className="data-table responsive-table">
            <thead>
              <tr><th>#</th><th>Product</th><th>Specification</th><th style={{ textAlign: 'right' }}>Qty</th><th style={{ textAlign: 'right' }}>Unit price</th><th style={{ textAlign: 'right' }}>Amount</th></tr>
            </thead>
            <tbody>
              {quote.lines.map((l, i) => (
                <tr key={l.id}>
                  <td data-label="#">{i + 1}</td>
                  <td data-label="Product" style={{ fontWeight: 600 }}>{l.finishedGoodName}</td>
                  <td data-label="Specification">{l.specNotes ?? '—'}</td>
                  <td data-label="Qty" style={{ textAlign: 'right' }}>{l.quantity}</td>
                  <td data-label="Unit price" style={{ textAlign: 'right' }} className="money">{formatETB(l.unitPrice)}</td>
                  <td data-label="Amount" style={{ textAlign: 'right', fontWeight: 600 }} className="money">{formatETB(l.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{ marginTop: '1.25rem' }}>
          <PricingSummary totals={quote.totals} />
        </div>

        <div style={{ marginTop: '1.5rem', fontSize: '0.875rem', display: 'grid', gap: '0.375rem' }}>
          <div>Prices are in Ethiopian birr and exclude VAT; VAT is shown separately.</div>
          {quote.depositPercent > 0 && (
            <div>A deposit of {quote.depositPercent}% ({formatETB(quote.totals.depositRequired ?? 0)}) is required before production starts. The balance is due on delivery.</div>
          )}
          <div>This quotation is valid until {quote.validUntil}.</div>
          {quote.notes && <div style={{ whiteSpace: 'pre-wrap', marginTop: '0.5rem' }}>{quote.notes}</div>}
        </div>
      </div>

      {editing && <QuoteFormModal quote={quote} onClose={() => setEditing(false)} onSaved={() => invalidateAfter(queryClient, 'order')} />}
      {accepting && (
        <AcceptModal
          quote={quote}
          onClose={() => setAccepting(false)}
          onAccepted={(orderId) => {
            invalidateAfter(queryClient, 'order');
            setToast({ id: Date.now().toString(), type: 'success', title: 'Order created', message: `From ${quote.ref}` });
            navigate(`/orders/${orderId}`);
          }}
        />
      )}
    </div>
  );
};
