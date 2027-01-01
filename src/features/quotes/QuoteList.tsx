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
import { t } from '../../i18n';
import { statusLabel } from '../../i18n/labels';
import { formatDate } from '../../i18n/format';

const FILTERS = ['', 'draft', 'sent', 'accepted', 'rejected', 'expired'] as const;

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
          <h1 className="page-title"><FileText size={24} color="#38bdf8" /> {t('quotes.title')}</h1>
          <p className="page-subtitle">{t('quotes.subtitle')}</p>
        </div>
        {can('manageOperations') && (
          <div className="page-actions">
            <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={16} /> {t('quotes.new')}</button>
          </div>
        )}
      </div>

      <div className="tabs" role="tablist">
        {FILTERS.map((id) => (
          <button key={id} role="tab" aria-selected={status === id} className={`btn ${status === id ? 'btn-primary' : 'btn-ghost'}`} onClick={() => { setStatus(id); setPage(1); }}>
            {id ? statusLabel(id) : t('common.all')}
          </button>
        ))}
      </div>

      <div className="glass-panel" style={{ padding: '1rem' }}>
        {isLoading ? (
          <div className="empty-state">{t('common.loading')}</div>
        ) : quotes.length === 0 ? (
          <div className="empty-state">{status ? t('quotes.noneStatus', { status: statusLabel(status) }) : t('quotes.none')}</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table responsive-table">
              <thead>
                <tr><th>{t('quotes.col.quote')}</th><th>{t('common.customer')}</th><th>{t('common.created')}</th><th>{t('quotes.col.validUntil')}</th><th style={{ textAlign: 'right' }}>{t('quotes.col.total')}</th><th>{t('common.status')}</th></tr>
              </thead>
              <tbody>
                {quotes.map((q) => (
                  <tr key={q.id}>
                    <td data-label={t('quotes.col.quote')}><Link to={`/quotes/${q.id}`} style={{ fontWeight: 700, color: '#38bdf8' }}>{q.ref}</Link></td>
                    <td data-label={t('common.customer')} style={{ fontWeight: 600 }}>{q.customerName}</td>
                    <td data-label={t('common.created')}>{formatDate(q.createdAt)}</td>
                    <td data-label={t('quotes.col.validUntil')}>{formatDate(q.validUntil)}</td>
                    <td data-label={t('common.total')} style={{ textAlign: 'right' }} className="money">{formatETB(q.totals.total ?? 0)}</td>
                    <td data-label={t('common.status')}>
                      <span className={`badge ${QUOTE_BADGE[q.effectiveStatus]}`}>{statusLabel(q.effectiveStatus)}</span>
                      {q.orderId && <Link to={`/orders/${q.orderId}`} className="form-hint" style={{ marginLeft: '0.5rem' }}>{t('quotes.orderLink')}</Link>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && (
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1rem', alignItems: 'center' }}>
            <button className="btn btn-ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('quotes.previous')}</button>
            <span className="form-hint">{t('common.pagination.page', { page, count: pages })}</span>
            <button className="btn btn-ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>{t('common.pagination.next')}</button>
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
