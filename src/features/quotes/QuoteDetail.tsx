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
import { t } from '../../i18n';
import { statusLabel } from '../../i18n/labels';
import { formatDate, formatDateBoth } from '../../i18n/format';
import { DateInput } from '../../components/common/DateInput';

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
    <Modal isOpen onClose={onClose} title={t('quotes.accept.title', { ref: quote.ref })}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <p className="form-hint" style={{ marginBottom: '1rem' }}>
          {t('quotes.accept.creates', { customer: quote.customerName, total: formatETB(quote.totals.total ?? 0) })}
          {quote.depositPercent > 0 && t('quotes.accept.deposit', { percent: quote.depositPercent, amount: formatETB(quote.totals.depositRequired ?? 0) })}
        </p>
        <div className="form-group">
          <label className="form-label" htmlFor="accept-delivery">{t('quotes.accept.delivery')}</label>
          <DateInput id="accept-delivery" className="form-input" min={localDate(0)} value={date} onChange={(v) => setDate(v)} required />
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? t('quotes.accept.creating') : t('quotes.accept.submit')}</button>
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

  if (isLoading) return <div className="empty-state">{t('common.loading')}</div>;
  if (error || !quote) return <div className="empty-state">{t('quotes.detail.notFound')} <Link to="/quotes">{t('quotes.detail.back')}</Link></div>;

  const canEdit = can('manageOperations');
  const open = quote.effectiveStatus === 'draft' || quote.effectiveStatus === 'sent';
  const run = (title: string, action: () => Promise<unknown>) => async () => {
    try {
      await action();
      invalidateAfter(queryClient, 'order');
      setToast({ id: Date.now().toString(), type: 'success', title, message: quote.ref });
    } catch (err: any) {
      setToast({ id: Date.now().toString(), type: 'error', title: t('common.notSaved'), message: err.message });
    }
  };

  return (
    <div className="page">
      <div className="page-header no-print">
        <div>
          <Link to="/quotes" className="btn btn-ghost" style={{ padding: '0.25rem 0.5rem', marginBottom: '0.5rem' }}><ArrowLeft size={14} /> {t('quotes.title')}</Link>
          <h1 className="page-title">
            {quote.ref} <span className={`badge ${QUOTE_BADGE[quote.effectiveStatus]}`}>{statusLabel(quote.effectiveStatus)}</span>
          </h1>
          <p className="page-subtitle">
            {t('quotes.detail.createdBy', { name: quote.createdByName, date: formatDate(quote.createdAt) })}
            {quote.sentAt && t('quotes.detail.sent', { date: formatDate(quote.sentAt) })}
            {quote.decidedAt && t('quotes.detail.decided', { status: statusLabel(quote.status), date: formatDate(quote.decidedAt), name: quote.decidedByName ?? '' })}
          </p>
        </div>
        <div className="page-actions">
          <button className="btn btn-secondary" onClick={() => window.print()}><Printer size={16} /> {t('quotes.detail.print')}</button>
          {canEdit && quote.effectiveStatus === 'draft' && (
            <>
              <button className="btn btn-secondary" onClick={() => setEditing(true)}><Pencil size={16} /> {t('common.edit')}</button>
              <button className="btn btn-secondary" onClick={run(t('quotes.detail.markedSent'), () => quotesApi.sendQuote(quote.id))}><Send size={16} /> {t('quotes.detail.markSent')}</button>
            </>
          )}
          {canEdit && open && (
            <>
              <button className="btn btn-primary" onClick={() => setAccepting(true)}><Check size={16} /> {t('quotes.detail.accepted')}</button>
              <button className="btn btn-ghost" onClick={run(t('quotes.detail.rejectedToast'), () => quotesApi.rejectQuote(quote.id))}><X size={16} /> {t('quotes.detail.rejected')}</button>
            </>
          )}
          {canEdit && quote.effectiveStatus === 'expired' && (
            <button className="btn btn-ghost" onClick={run(t('quotes.detail.rejectedToast'), () => quotesApi.rejectQuote(quote.id))}><X size={16} /> {t('quotes.detail.closeRejected')}</button>
          )}
          {quote.orderId && <Link className="btn btn-primary" to={`/orders/${quote.orderId}`}>{t('quotes.detail.openOrder')}</Link>}
        </div>
      </div>

      {quote.effectiveStatus === 'expired' && (
        <div className="form-error-banner no-print">{t('quotes.detail.expired', { date: formatDate(quote.validUntil) })}</div>
      )}

      {/* The document the customer receives; printing shows only this */}
      <div className="glass-panel print-doc" style={{ padding: '2rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap', marginBottom: '1.5rem' }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: '1.25rem', letterSpacing: '-0.01em' }}>{t('shell.brand')}</div>
            <div className="form-hint">{t('quotes.doc.quotation')}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontWeight: 800, fontSize: '1.25rem' }}>{quote.ref}</div>
            <div className="form-hint">{t('quotes.doc.date', { date: formatDateBoth(quote.sentAt ?? quote.createdAt) })}</div>
            <div className="form-hint">{t('quotes.doc.validUntil', { date: formatDateBoth(quote.validUntil) })}</div>
          </div>
        </div>

        <div style={{ marginBottom: '1.5rem' }}>
          <div className="form-hint">{t('quotes.doc.preparedFor')}</div>
          <div style={{ fontWeight: 700, fontSize: '1.0625rem' }}>{quote.customerName}</div>
        </div>

        <div className="data-table-container">
          <table className="data-table responsive-table">
            <thead>
              <tr><th>#</th><th>{t('common.product')}</th><th>{t('quotes.doc.specification')}</th><th style={{ textAlign: 'right' }}>{t('common.qty')}</th><th style={{ textAlign: 'right' }}>{t('common.unitPrice')}</th><th style={{ textAlign: 'right' }}>{t('common.amount')}</th></tr>
            </thead>
            <tbody>
              {quote.lines.map((l, i) => (
                <tr key={l.id}>
                  <td data-label="#">{i + 1}</td>
                  <td data-label={t('common.product')} style={{ fontWeight: 600 }}>{l.finishedGoodName}</td>
                  <td data-label={t('quotes.doc.specification')}>{l.specNotes ?? '—'}</td>
                  <td data-label={t('common.qty')} style={{ textAlign: 'right' }}>{l.quantity}</td>
                  <td data-label={t('common.unitPrice')} style={{ textAlign: 'right' }} className="money">{formatETB(l.unitPrice)}</td>
                  <td data-label={t('common.amount')} style={{ textAlign: 'right', fontWeight: 600 }} className="money">{formatETB(l.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{ marginTop: '1.25rem' }}>
          <PricingSummary totals={quote.totals} />
        </div>

        <div style={{ marginTop: '1.5rem', fontSize: '0.875rem', display: 'grid', gap: '0.375rem' }}>
          <div>{t('quotes.doc.pricesNote')}</div>
          {quote.depositPercent > 0 && (
            <div>{t('quotes.doc.depositNote', { percent: quote.depositPercent, amount: formatETB(quote.totals.depositRequired ?? 0) })}</div>
          )}
          <div>{t('quotes.doc.validNote', { date: formatDateBoth(quote.validUntil) })}</div>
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
            setToast({ id: Date.now().toString(), type: 'success', title: t('quotes.orderCreated'), message: t('quotes.orderFrom', { ref: quote.ref }) });
            navigate(`/orders/${orderId}`);
          }}
        />
      )}
    </div>
  );
};
