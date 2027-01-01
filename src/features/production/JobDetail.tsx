import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, CheckCircle, Clock, Hammer, ListChecks, Plus, XCircle } from 'lucide-react';
import { formatQty } from '../../api/purchasing';
import { JobCostPanel } from '../costing/CostPanels';
import { JobMaterialsPanel } from './JobMaterialsPanel';
import * as productionApi from '../../api/production';
import { invalidateAfter } from '../../api/invalidation';
import { useAuth } from '../../context/AuthContext';
import { StatusBadge } from '../../components/common/Badge';
import { ToastMessage } from '../../components/common/Toast';
import { StatusTimeline } from '../../components/common/StatusTimeline';
import { ProductionRunModal } from './ProductionRunModal';
import { JobStatus } from '../../types/domain';
import { t } from '../../i18n';
import { statusLabel } from '../../i18n/labels';
import { formatDate, formatDateTime } from '../../i18n/format';

export const JobDetail: React.FC = () => {
  const { jobId } = useParams<{ jobId: string }>();
  const navigate = useNavigate();
  const { isOwner, can } = useAuth();
  const { setToast } = useOutletContext<{ setToast: (t: ToastMessage) => void }>();

  const [isRunModalOpen, setIsRunModalOpen] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const queryClient = useQueryClient();

  const { data: job, isLoading } = useQuery({
    queryKey: ['job', jobId],
    queryFn: () => productionApi.getJob(jobId || ''),
    enabled: !!jobId,
    staleTime: 30_000,
    refetchOnWindowFocus: false
  });

  const handleStatusChange = async (newStatus: JobStatus) => {
    if (!job) return;
    setUpdatingStatus(true);
    try {
      await productionApi.updateJob(job.id, {
        status: newStatus,
        version: job.version // Optimistic locking version check
      });
      invalidateAfter(queryClient, 'job');
      setToast({
        id: Date.now().toString(),
        type: 'success',
        title: t('production.detail.statusUpdated'),
        message: t('production.detail.statusUpdatedMessage', { status: statusLabel(newStatus) })
      });
    } catch (err: any) {
      setToast({
        id: Date.now().toString(),
        type: 'error',
        title: t('production.detail.updateConflict'),
        message: err.message || t('production.detail.updateFailed')
      });
      // Someone else changed it — load the latest version so a retry can succeed
      if (err.statusCode === 409) invalidateAfter(queryClient, 'job');
    } finally {
      setUpdatingStatus(false);
    }
  };

  if (isLoading) {
    return <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>{t('production.detail.loading')}</div>;
  }

  if (!job) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center' }}>
        <h2 style={{ color: 'var(--accent-rose)' }}>{t('production.detail.notFound')}</h2>
        <Link to="/production" className="btn btn-secondary" style={{ marginTop: '1rem' }}>
          {t('production.detail.backToList')}
        </Link>
      </div>
    );
  }

  const percent = Math.min(100, Math.round((job.producedQuantity / job.targetQuantity) * 100));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {/* Top Action Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <button onClick={() => navigate('/production')} className="btn btn-ghost" style={{ gap: '0.375rem' }}>
          <ArrowLeft size={16} /> {t('production.detail.back')}
        </button>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>{t('production.detail.version', { version: job.version })}</span>
          <StatusBadge status={job.status} />
        </div>
      </div>

      {/* Main Header Panel */}
      <div className="glass-panel" style={{ padding: '1.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{t('production.detail.jobId', { id: job.id })}</div>
            <h1 style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--text-main)', marginTop: '0.25rem' }}>{job.description}</h1>
            <div style={{ display: 'flex', gap: '1.5rem', marginTop: '0.75rem', fontSize: '0.875rem', color: 'var(--text-muted)' }}>
              <div>
                <span style={{ color: 'var(--text-dim)' }}>{t('production.detail.outputGood')}</span>
                <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{job.finishedGoodName || t('production.detail.notCatalogued')}</span>
              </div>
              {job.finishedGoodId && (
                <div>
                  <span style={{ color: 'var(--text-dim)' }}>{t('production.detail.recipe')}</span>
                  {job.recipeVersion ? (
                    <Link to={`/recipes/${job.finishedGoodId}`} style={{ fontWeight: 600, color: '#38bdf8' }}>{t('production.detail.recipeVersion', { version: job.recipeVersion })}</Link>
                  ) : (
                    <span className="form-hint">{t('production.detail.recipeNone')}</span>
                  )}
                </div>
              )}
              <div>
                <span style={{ color: 'var(--text-dim)' }}>{t('production.detail.customer')}</span>
                <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{job.customerName || t('production.speculative')}</span>
              </div>
              <div>
                <span style={{ color: 'var(--text-dim)' }}>{t('production.detail.targetDate')}</span>
                <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{formatDate(job.targetCompletionDate)}</span>
              </div>
              {job.status === 'Completed' && (
                <div>
                  <span style={{ color: 'var(--text-dim)' }}>{t('production.detail.completed')}</span>
                  <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>
                    {job.completedAt ? formatDateTime(job.completedAt) : t('production.detail.dateNotRecorded')}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Owner Lifecycle Actions */}
          {can('logProduction') && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', alignItems: 'flex-end' }}>
              <button onClick={() => setIsRunModalOpen(true)} className="btn btn-primary">
                <Plus size={16} /> {t('production.detail.logRun')}
              </button>

              {isOwner && <div style={{ display: 'flex', gap: '0.375rem', marginTop: '0.25rem' }}>
                {job.status === 'Pending' && (
                  <button onClick={() => handleStatusChange('In Progress')} disabled={updatingStatus} className="btn btn-secondary" style={{ fontSize: '0.75rem' }}>
                    {t('production.detail.start')}
                  </button>
                )}
                {job.status === 'In Progress' && (
                  <>
                    <button onClick={() => handleStatusChange('On Hold')} disabled={updatingStatus} className="btn btn-secondary" style={{ fontSize: '0.75rem', color: '#fb923c' }}>
                      {t('production.detail.hold')}
                    </button>
                    <button onClick={() => handleStatusChange('Completed')} disabled={updatingStatus} className="btn btn-secondary" style={{ fontSize: '0.75rem', color: '#34d399' }}>
                      {t('production.detail.complete')}
                    </button>
                  </>
                )}
                {job.status === 'On Hold' && (
                  <button onClick={() => handleStatusChange('In Progress')} disabled={updatingStatus} className="btn btn-secondary" style={{ fontSize: '0.75rem' }}>
                    {t('production.detail.resume')}
                  </button>
                )}
                {job.status !== 'Cancelled' && job.status !== 'Completed' && (
                  <button onClick={() => handleStatusChange('Cancelled')} disabled={updatingStatus} className="btn btn-danger" style={{ fontSize: '0.75rem' }}>
                    {t('production.detail.cancel')}
                  </button>
                )}
              </div>}
            </div>
          )}
        </div>

        {/* Progress Bar Container */}
        <div style={{ marginTop: '1.5rem', paddingTop: '1.25rem', borderTop: '1px solid var(--border-color)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem', fontSize: '0.875rem' }}>
            <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>{t('production.detail.progress')}</span>
            <span style={{ fontWeight: 700, color: percent >= 100 ? '#34d399' : '#38bdf8' }}>
              {t('production.detail.progressUnits', { produced: job.producedQuantity, target: job.targetQuantity, percent })}
            </span>
          </div>
          <div style={{ height: '12px', backgroundColor: 'rgba(15, 23, 42, 0.8)', borderRadius: '6px', overflow: 'hidden', border: '1px solid var(--border-color)' }}>
            <div
              style={{
                width: `${percent}%`,
                height: '100%',
                background: percent >= 100 ? 'linear-gradient(90deg, #10b981, #34d399)' : 'linear-gradient(90deg, #3b82f6, #38bdf8)',
                transition: 'width 0.4s ease'
              }}
            />
          </div>
        </div>
      </div>

      {/* Planned against actual (recipe jobs) */}
      {(job.materialPlan || (job.rejectedQuantity ?? 0) > 0) && (
        <div className="glass-panel" style={{ padding: '1.5rem' }}>
          <h2 style={{ fontSize: '1.125rem', fontWeight: 600, color: 'var(--text-main)', margin: '0 0 1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <ListChecks size={18} color="#38bdf8" /> {t('production.plan.title')}
          </h2>
          <div className="stat-strip" style={{ marginBottom: '1rem' }}>
            <div className="stat-cell"><div className="form-hint">{t('production.plan.good')}</div><div style={{ fontWeight: 700, fontSize: '1.0625rem' }}>{t('production.plan.goodOf', { produced: job.producedQuantity, target: job.targetQuantity })}</div></div>
            <div className="stat-cell"><div className="form-hint">{t('production.plan.rejected')}</div><div style={{ fontWeight: 700, fontSize: '1.0625rem', color: job.rejectedQuantity ? '#f87171' : undefined }}>{job.rejectedQuantity ?? 0}</div></div>
            <div className="stat-cell"><div className="form-hint">{t('production.plan.scrapRate')}</div><div style={{ fontWeight: 700, fontSize: '1.0625rem' }}>{job.scrapRate == null ? '—' : `${(job.scrapRate * 100).toFixed(1)}%`}</div></div>
          </div>
          {job.materialPlan && job.materialPlan.length > 0 && (
            <div className="data-table-container">
              <table className="data-table responsive-table">
                <thead>
                  <tr>
                    <th>{t('common.material')}</th>
                    <th style={{ textAlign: 'right' }}>{t('production.plan.perUnit')}</th>
                    <th style={{ textAlign: 'right' }}>{t('production.plan.forTarget')}</th>
                    <th style={{ textAlign: 'right' }}>{t('production.plan.forMade')}</th>
                    <th style={{ textAlign: 'right' }}>{t('production.plan.used')}</th>
                    <th style={{ textAlign: 'right' }}>{t('production.plan.difference')}</th>
                  </tr>
                </thead>
                <tbody>
                  {job.materialPlan.map((p) => (
                    <tr key={p.materialId}>
                      <td data-label={t('common.material')} style={{ fontWeight: 600 }}>
                        {p.materialName}
                        {p.plannedPerUnit === 0 && <div className="form-hint">{t('production.plan.notInRecipe')}</div>}
                      </td>
                      <td data-label={t('production.plan.perUnitShort')} style={{ textAlign: 'right' }}>{formatQty(p.plannedPerUnit)} {p.unitOfMeasure}</td>
                      <td data-label={t('production.plan.forTarget')} style={{ textAlign: 'right' }}>{formatQty(p.plannedForTarget)}</td>
                      <td data-label={t('production.plan.forMadeShort')} style={{ textAlign: 'right' }}>{formatQty(p.plannedForMade)}</td>
                      <td data-label={t('production.plan.usedShort')} style={{ textAlign: 'right', fontWeight: 600 }}>{formatQty(p.actual)}</td>
                      <td data-label={t('production.plan.difference')} style={{ textAlign: 'right' }}>
                        <span className={p.flagged ? 'badge badge-cancelled' : ''} style={p.flagged ? undefined : { color: 'var(--text-muted)' }}>
                          {p.variance > 0 ? '+' : ''}{formatQty(p.variance)}
                          {p.variancePercent !== null && ` (${p.variancePercent > 0 ? '+' : ''}${p.variancePercent}%)`}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {job.materialPlan && <p className="form-hint" style={{ marginTop: '0.75rem' }}>{t('production.plan.hint')}</p>}
        </div>
      )}

      <JobMaterialsPanel job={job} setToast={setToast} />

      <JobCostPanel jobId={job.id} />

      {/* Production Run Log History */}
      <div className="glass-panel" style={{ padding: '1.5rem' }}>
        <h2 style={{ fontSize: '1.125rem', fontWeight: 600, color: 'var(--text-main)', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Hammer size={18} color="#38bdf8" /> {t('production.runs.title')}
        </h2>

        {!job.productionRuns || job.productionRuns.length === 0 ? (
          <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
            {t('production.runs.none')} {can('logProduction') ? t('production.runs.noneHint') : ''}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {job.productionRuns.map((run) => (
              <div
                key={run.id}
                style={{
                  backgroundColor: 'rgba(15, 23, 42, 0.6)',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-md)',
                  padding: '1rem'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <div>
                    <span style={{ fontWeight: 700, fontSize: '0.875rem', color: '#38bdf8' }}>
                      {t('production.runs.good', { count: run.quantityProduced })}
                    </span>
                    {(run.quantityRejected ?? 0) > 0 && <span style={{ fontWeight: 700, fontSize: '0.875rem', color: '#f87171', marginLeft: '0.5rem' }}>{t('production.runs.rejected', { count: run.quantityRejected ?? 0 })}</span>}
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginLeft: '1rem' }}>
                      {t('production.runs.loggedBy', { name: run.loggedByName || run.loggedBy, date: formatDateTime(run.runDate) })}
                    </span>
                  </div>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--text-dim)' }}>{run.id}</span>
                </div>

                <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                  <div style={{ fontWeight: 600, color: 'var(--text-main)', marginBottom: '0.25rem' }}>{t('production.runs.consumed')}</div>
                  {run.materialsConsumed && run.materialsConsumed.length > 0 ? (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                      {run.materialsConsumed.map((m) => (
                        <span
                          key={m.id}
                          style={{
                            backgroundColor: 'rgba(244, 63, 94, 0.1)',
                            border: '1px solid rgba(244, 63, 94, 0.25)',
                            color: '#f87171',
                            padding: '0.2rem 0.5rem',
                            borderRadius: 'var(--radius-sm)',
                            fontSize: '0.75rem'
                          }}
                        >
                          {m.itemName || t('common.material')}: {formatQty(m.quantityConsumed)} {m.unitOfMeasure}
                          {m.plannedQuantity != null && t('production.runs.plan', { qty: formatQty(m.plannedQuantity) })}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span style={{ fontStyle: 'italic', color: 'var(--text-dim)' }}>{t('production.runs.noMaterials')}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <StatusTimeline events={job.statusHistory || []} currentStatus={job.status} />

      {/* Production Run Modal */}
      {isRunModalOpen && (
        <ProductionRunModal
          job={job}
          isOpen={isRunModalOpen}
          onClose={() => setIsRunModalOpen(false)}
          onSuccess={() => {
            invalidateAfter(queryClient, 'productionRun');
            setToast({
              id: Date.now().toString(),
              type: 'success',
              title: t('production.runs.logged.title'),
              message: t('production.runs.logged.message')
            });
          }}
        />
      )}
    </div>
  );
};
