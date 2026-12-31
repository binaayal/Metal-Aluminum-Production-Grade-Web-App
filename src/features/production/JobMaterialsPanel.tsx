import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ToastMessage } from '../../components/common/Toast';
import { invalidateAfter } from '../../api/invalidation';
import * as ordersApi from '../../api/orders';
import { formatQty } from '../../api/purchasing';
import type { Job } from '../../types/domain';
import { t, tc } from '../../i18n';

// Materials held for the units this job still has to make
export const JobMaterialsPanel: React.FC<{ job: Job; setToast: (t: ToastMessage) => void }> = ({ job, setToast }) => {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const hasRecipe = (job.recipeLines?.length ?? 0) > 0;
  const { data: m } = useQuery({ queryKey: ['job', job.id, 'materials'], queryFn: () => ordersApi.getJobMaterials(job.id), enabled: hasRecipe });
  if (!hasRecipe || !m) return null;
  const open = job.status !== 'Completed' && job.status !== 'Cancelled';

  const reserve = async () => {
    try {
      const after = await ordersApi.reserveJobMaterials(job.id);
      invalidateAfter(queryClient, 'job');
      invalidateAfter(queryClient, 'stockMovement');
      setToast({ id: Date.now().toString(), type: after.fullyReserved ? 'success' : 'info', title: after.fullyReserved ? t('production.materials.reserved') : t('production.materials.partly'), message: after.fullyReserved ? t('production.materials.reservedMessage') : t('production.materials.partlyMessage') });
    } catch (err: any) {
      setToast({ id: Date.now().toString(), type: 'error', title: t('production.materials.notReserved'), message: err.message });
    }
  };

  return (
    <div className="glass-panel" style={{ padding: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
        <h2 style={{ fontSize: '1.125rem', fontWeight: 600, margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Lock size={18} color="#c084fc" /> {t('production.materials.title')}
        </h2>
        {can('manageOperations') && open && !m.fullyReserved && (
          <button className="btn btn-primary" style={{ fontSize: '0.8125rem' }} onClick={reserve}><Lock size={14} /> {t('production.materials.reserve')}</button>
        )}
      </div>
      <p className="form-hint" style={{ marginTop: 0 }}>{tc('production.materials.hint', m.remainingUnits)}</p>
      <div className="data-table-container">
        <table className="data-table responsive-table">
          <thead>
            <tr><th>{t('common.material')}</th><th style={{ textAlign: 'right' }}>{t('production.materials.needed')}</th><th style={{ textAlign: 'right' }}>{t('production.materials.held')}</th><th style={{ textAlign: 'right' }}>{t('production.materials.short')}</th></tr>
          </thead>
          <tbody>
            {m.materials.map((x) => (
              <tr key={x.materialId}>
                <td data-label={t('common.material')} style={{ fontWeight: 600 }}><Link to={`/inventory/${x.materialId}`} style={{ color: 'var(--text-main)' }}>{x.materialName}</Link></td>
                <td data-label={t('production.materials.needed')} style={{ textAlign: 'right' }}>{formatQty(x.needed)} {x.unitOfMeasure}</td>
                <td data-label={t('production.materials.held')} style={{ textAlign: 'right', fontWeight: 600 }}>{formatQty(x.held)}</td>
                <td data-label={t('production.materials.short')} style={{ textAlign: 'right', color: x.short > 0 ? '#f87171' : undefined }}>{formatQty(x.short)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!m.fullyReserved && open && (
        <p className="form-hint" style={{ marginTop: '0.75rem' }}>
          {t('production.materials.orderShortBefore')}<Link to="/purchasing" style={{ color: '#38bdf8' }}>{t('nav.purchasing')}</Link>{t('production.materials.orderShortAfter')}
        </p>
      )}
    </div>
  );
};
