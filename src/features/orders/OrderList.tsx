import React, { useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useOutletContext } from 'react-router-dom';
import { Plus, Search, ShoppingBag } from 'lucide-react';
import * as ordersApi from '../../api/orders';
import { useAuth } from '../../context/AuthContext';
import { StatusBadge } from '../../components/common/Badge';
import { ToastMessage } from '../../components/common/Toast';
import { Pagination } from '../../components/common/Pagination';
import { DateRangeFilter } from '../../components/common/DateRangeFilter';
import { invalidateAfter } from '../../api/invalidation';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { OrderFormModal } from './OrderFormModal';
import { t, tc } from '../../i18n';
import { statusLabel } from '../../i18n/labels';
import { formatDate } from '../../i18n/format';

const ORDER_STATUSES = ['Received', 'In Production', 'Ready for Delivery', 'Fulfilled', 'Cancelled'] as const;

export const OrderList: React.FC = () => {
  const { isOwner } = useAuth();
  const queryClient = useQueryClient();
  const { setToast } = useOutletContext<{ setToast: (t: ToastMessage) => void }>();
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [created, setCreated] = useState({ from: '', to: '' });
  const [search, setSearch] = useState<string>('');
  const [page, setPage] = useState(0);
  const debouncedSearch = useDebouncedValue(search.trim());

  const [isOrderModalOpen, setIsOrderModalOpen] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['orders', statusFilter, debouncedSearch, created, page],
    queryFn: () => ordersApi.getOrders({ status: statusFilter, search: debouncedSearch, from: created.from, to: created.to, page }),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    refetchOnWindowFocus: false
  });

  const orders = data?.items || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {/* Header Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 700, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
            <ShoppingBag size={24} color="#38bdf8" /> {t('orders.title')}
          </h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem', marginTop: '0.25rem' }}>
            {t('orders.subtitle')}
          </p>
        </div>

        {isOwner && (
          <button onClick={() => setIsOrderModalOpen(true)} className="btn btn-primary">
            <Plus size={16} /> {t('orders.create')}
          </button>
        )}
      </div>

      {/* Filter & Search Bar */}
      <div className="glass-panel" style={{ padding: '1rem', display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flex: 1, minWidth: '260px' }}>
          <Search size={18} color="var(--text-muted)" />
          <input
            type="text"
            className="form-input"
            placeholder={t('orders.searchPlaceholder')}
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(0); }}
            style={{ width: '100%' }}
          />
        </div>

        <DateRangeFilter label={t('production.createdFilter')} from={created.from} to={created.to} onChange={(r) => { setCreated(r); setPage(0); }} />

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>{t('production.statusFilter')}</span>
          <select className="form-select" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(0); }} style={{ width: '180px' }}>
            <option value="all">{t('production.allStatuses')}</option>
            {ORDER_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
          </select>
        </div>
      </div>

      {/* Orders Table */}
      <div className="glass-panel" style={{ padding: '1rem' }}>
        {isLoading ? (
          <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>{t('orders.loadingList')}</div>
        ) : orders.length === 0 ? (
          <div style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-muted)' }}>{t('orders.none')}</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('orders.col.id')}</th>
                  <th>{t('orders.col.customer')}</th>
                  <th>{t('common.status')}</th>
                  <th>{t('orders.col.lines')}</th>
                  <th>{t('orders.col.requested')}</th>
                  <th>{t('orders.col.jobs')}</th>
                  <th>{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((ord) => (
                  <tr key={ord.id}>
                    <td style={{ fontFamily: 'var(--font-mono)', fontWeight: 600, fontSize: '0.8125rem' }}>
                      <Link to={`/orders/${ord.id}`} style={{ color: '#38bdf8' }}>
                        {ord.id}
                      </Link>
                    </td>
                    <td style={{ fontWeight: 600 }}>{ord.customerName}</td>
                    <td>
                      <StatusBadge status={ord.status} />
                    </td>
                    <td>
                      {tc('orders.lines', ord.lineItems?.length || 0)}
                    </td>
                    <td>{formatDate(ord.requestedDeliveryDate)}</td>
                    <td>{tc('orders.jobs', ord.linkedJobsCount || 0)}</td>
                    <td>
                      <Link to={`/orders/${ord.id}`} className="btn btn-secondary" style={{ fontSize: '0.75rem', padding: '0.375rem 0.625rem' }}>
                        {t('orders.view')}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={page} total={data?.total || 0} onPageChange={setPage} />
      </div>

      {/* Modal */}
      {isOrderModalOpen && (
        <OrderFormModal
          isOpen={isOrderModalOpen}
          onClose={() => setIsOrderModalOpen(false)}
          onSuccess={() => {
            invalidateAfter(queryClient, 'order');
            setToast({
              id: Date.now().toString(),
              type: 'success',
              title: t('orders.created.title'),
              message: t('orders.created.message')
            });
          }}
        />
      )}
    </div>
  );
};
