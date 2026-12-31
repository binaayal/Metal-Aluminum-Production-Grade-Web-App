import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { FileText, Plus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatETB } from '../../api/money';
import { invalidateAfter } from '../../api/invalidation';
import { PAGE_SIZE } from '../../api/client';
import * as quotesApi from '../../api/quotes';
import { QUOTE_BADGE } from '../../api/quotes';
import { QuoteFormModal } from './QuoteFormModal';

const FILTERS = [
  ['', 'All'],
  ['draft', 'Draft'],
  ['sent', 'Sent'],
  ['accepted', 'Accepted'],
  ['rejected', 'Rejected'],
  ['expired', 'Expired']
] as const;

export const QuoteList: React.FC = () => {
  const { can } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const { data, isLoading } = useQuery({ queryKey: ['quotes', status, page], queryFn: () => quotesApi.getQuotes({ status, page }) });
  const quotes = data?.items ?? [];
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title"><FileText size={24} color="#38bdf8" /> Quotes</h1>
          <p className="page-subtitle">Price a job for a customer. When they accept, the quote becomes an order with the same prices.</p>
        </div>
        {can('manageOperations') && (
          <div className="page-actions">
            <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={16} /> New quote</button>
          </div>
        )}
      </div>

      <div className="tabs" role="tablist">
        {FILTERS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={status === id} className={`btn ${status === id ? 'btn-primary' : 'btn-ghost'}`} onClick={() => { setStatus(id); setPage(1); }}>
            {label}
          </button>
        ))}
      </div>

      <div className="glass-panel" style={{ padding: '1rem' }}>
        {isLoading ? (
          <div className="empty-state">Loading…</div>
        ) : quotes.length === 0 ? (
          <div className="empty-state">No quotes{status ? ` with status "${status}"` : ''} yet.</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table responsive-table">
              <thead>
                <tr><th>Quote</th><th>Customer</th><th>Created</th><th>Valid until</th><th style={{ textAlign: 'right' }}>Total incl. VAT</th><th>Status</th></tr>
              </thead>
              <tbody>
                {quotes.map((q) => (
                  <tr key={q.id}>
                    <td data-label="Quote"><Link to={`/quotes/${q.id}`} style={{ fontWeight: 700, color: '#38bdf8' }}>{q.ref}</Link></td>
                    <td data-label="Customer" style={{ fontWeight: 600 }}>{q.customerName}</td>
                    <td data-label="Created">{q.createdAt.slice(0, 10)}</td>
                    <td data-label="Valid until">{q.validUntil}</td>
                    <td data-label="Total" style={{ textAlign: 'right' }} className="money">{formatETB(q.totals.total ?? 0)}</td>
                    <td data-label="Status">
                      <span className={`badge ${QUOTE_BADGE[q.effectiveStatus]}`}>{q.effectiveStatus}</span>
                      {q.orderId && <Link to={`/orders/${q.orderId}`} className="form-hint" style={{ marginLeft: '0.5rem' }}>order</Link>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && (
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1rem', alignItems: 'center' }}>
            <button className="btn btn-ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
            <span className="form-hint">Page {page} of {pages}</span>
            <button className="btn btn-ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        )}
      </div>

      {creating && (
        <QuoteFormModal
          onClose={() => setCreating(false)}
          onSaved={(q) => {
            invalidateAfter(queryClient, 'order');
            navigate(`/quotes/${q.id}`);
          }}
        />
      )}
    </div>
  );
};
