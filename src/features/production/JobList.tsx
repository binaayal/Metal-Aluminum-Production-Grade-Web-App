import React, { useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useOutletContext } from 'react-router-dom';
import { Hammer, Plus, Search } from 'lucide-react';
import * as productionApi from '../../api/production';
import { useAuth } from '../../context/AuthContext';
import { StatusBadge } from '../../components/common/Badge';
import { ToastMessage } from '../../components/common/Toast';
import { Pagination } from '../../components/common/Pagination';
import { DateRangeFilter } from '../../components/common/DateRangeFilter';
import { invalidateAfter } from '../../api/invalidation';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { JobFormModal } from './JobFormModal';
import { t } from '../../i18n';
import { statusLabel } from '../../i18n/labels';
import { formatDate } from '../../i18n/format';

const JOB_STATUSES = ['Pending', 'In Progress', 'On Hold', 'Completed', 'Cancelled'] as const;

export const JobList: React.FC = () => {
  const { isOwner } = useAuth();
  const { setToast } = useOutletContext<{ setToast: (t: ToastMessage) => void }>();
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [created, setCreated] = useState({ from: '', to: '' });
  const [search, setSearch] = useState<string>('');
  const [page, setPage] = useState(0);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const queryClient = useQueryClient();
  const debouncedSearch = useDebouncedValue(search.trim());

  const { data, isLoading } = useQuery({
    queryKey: ['jobs', statusFilter, debouncedSearch, created, page],
    queryFn: () => productionApi.getJobs({ status: statusFilter, search: debouncedSearch, from: created.from, to: created.to, page }),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    refetchOnWindowFocus: false
  });

  const jobs = data?.items || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {/* Header Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 700, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
            <Hammer size={24} color="#38bdf8" /> {t('production.title')}
          </h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem', marginTop: '0.25rem' }}>
            {t('production.subtitle')}
          </p>
        </div>

        {/* Owner Create Action */}
        {isOwner && (
          <button onClick={() => setIsCreateModalOpen(true)} className="btn btn-primary">
            <Plus size={16} /> {t('production.create')}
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
            placeholder={t('production.searchPlaceholder')}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            style={{ width: '100%' }}
          />
        </div>

        <DateRangeFilter label={t('production.createdFilter')} from={created.from} to={created.to} onChange={(r) => { setCreated(r); setPage(0); }} />

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>{t('production.statusFilter')}</span>
          <select className="form-select" value={statusFilter} onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(0);
          }} style={{ width: '160px' }}>
            <option value="all">{t('production.allStatuses')}</option>
            {JOB_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
          </select>
        </div>
      </div>

      {/* Jobs Table */}
      <div className="glass-panel" style={{ padding: '1rem' }}>
        {isLoading ? (
          <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>{t('production.loadingList')}</div>
        ) : jobs.length === 0 ? (
          <div style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-muted)' }}>{t('production.noneMatch')}</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('production.col.id')}</th>
                  <th>{t('common.description')}</th>
                  <th>{t('common.status')}</th>
                  <th>{t('production.col.progress')}</th>
                  <th>{t('production.col.customerOrder')}</th>
                  <th>{t('production.col.targetCompletion')}</th>
                  <th>{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => {
                  const percent = Math.min(100, Math.round((job.producedQuantity / job.targetQuantity) * 100));
                  return (
                    <tr key={job.id}>
                      <td style={{ fontFamily: 'var(--font-mono)', fontWeight: 600, fontSize: '0.8125rem' }}>{job.id}</td>
                      <td style={{ fontWeight: 600 }}>
                        <Link to={`/production/${job.id}`} style={{ color: 'var(--text-main)' }}>
                          {job.description}
                        </Link>
                        {job.finishedGoodName && (
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t('production.output', { name: job.finishedGoodName })}</div>
                        )}
                      </td>
                      <td>
                        <StatusBadge status={job.status} />
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <div style={{ flex: 1, height: '6px', backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: '3px', overflow: 'hidden', minWidth: '80px' }}>
                            <div
                              style={{
                                width: `${percent}%`,
                                height: '100%',
                                backgroundColor: percent >= 100 ? '#34d399' : '#38bdf8',
                                transition: 'width 0.3s ease'
                              }}
                            />
                          </div>
                          <span style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                            {job.producedQuantity} / {job.targetQuantity} ({percent}%)
                          </span>
                        </div>
                      </td>
                      <td>
                        {job.customerName ? (
                          <span>{job.customerName}</span>
                        ) : (
                          <span style={{ color: 'var(--text-dim)', fontStyle: 'italic' }}>{t('production.speculative')}</span>
                        )}
                      </td>
                      <td>{formatDate(job.targetCompletionDate)}</td>
                      <td>
                        <Link to={`/production/${job.id}`} className="btn btn-secondary" style={{ fontSize: '0.75rem', padding: '0.375rem 0.625rem' }}>
                          {t('production.detailsRuns')}
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={page} total={data?.total || 0} onPageChange={setPage} />
      </div>

      {/* Modal */}
      {isCreateModalOpen && (
        <JobFormModal
          isOpen={isCreateModalOpen}
          onClose={() => setIsCreateModalOpen(false)}
          onSuccess={() => {
            invalidateAfter(queryClient, 'job');
            setToast({
              id: Date.now().toString(),
              type: 'success',
              title: t('production.created.title'),
              message: t('production.created.message')
            });
          }}
        />
      )}
    </div>
  );
};
