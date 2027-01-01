import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Boxes, Plus } from 'lucide-react';
import * as inventoryApi from '../../api/inventory';
import { invalidateAfter } from '../../api/invalidation';
import { useAuth } from '../../context/AuthContext';
import { ToastMessage } from '../../components/common/Toast';
import { MovementFormModal } from './MovementFormModal';
import { ItemCostPanel } from '../costing/CostPanels';
import { ReservationsPanel } from './ReservationsPanel';
import { t } from '../../i18n';
import { ITEM_TYPE_LABELS, MOVEMENT_LABELS } from '../../i18n/labels';
import { formatDateTime } from '../../i18n/format';

export const ItemDetail: React.FC = () => {
  const { itemId } = useParams<{ itemId: string }>();
  const navigate = useNavigate();
  const { can } = useAuth();
  const { setToast } = useOutletContext<{ setToast: (t: ToastMessage) => void }>();
  const [isMovementModalOpen, setIsMovementModalOpen] = useState(false);
  const queryClient = useQueryClient();

  const { data: item, isLoading: itemLoading } = useQuery({
    queryKey: ['inventory-item', itemId],
    queryFn: () => inventoryApi.getInventoryItem(itemId || ''),
    enabled: !!itemId,
    staleTime: 30_000
  });

  const { data: movementsData, isLoading: movementsLoading } = useQuery({
    queryKey: ['stock-movements', itemId],
    queryFn: () => inventoryApi.getItemMovements(itemId!),
    enabled: !!itemId,
    staleTime: 30_000
  });

  if (itemLoading) {
    return <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>{t('inventory.detail.loading')}</div>;
  }

  if (!item) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center' }}>
        <h2 style={{ color: 'var(--accent-rose)' }}>{t('inventory.detail.notFound')}</h2>
        <Link to="/inventory" className="btn btn-secondary" style={{ marginTop: '1rem' }}>
          {t('inventory.detail.backToCatalog')}
        </Link>
      </div>
    );
  }

  const movements = movementsData?.items || [];
  const isLow = inventoryApi.isLowStock(item);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {/* Top Navigation Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <button onClick={() => navigate('/inventory')} className="btn btn-ghost" style={{ gap: '0.375rem' }}>
          <ArrowLeft size={16} /> {t('inventory.detail.back')}
        </button>
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--text-dim)' }}>{t('inventory.detail.id', { id: item.id })}</span>
      </div>

      {/* Main Item Card */}
      <div className="glass-panel" style={{ padding: '1.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <h1 style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--text-main)' }}>{item.name}</h1>
              <span
                style={{
                  padding: '0.2rem 0.5rem',
                  borderRadius: '4px',
                  backgroundColor: item.itemType === 'raw_material' ? 'rgba(56, 189, 248, 0.15)' : 'rgba(168, 85, 247, 0.15)',
                  color: item.itemType === 'raw_material' ? '#38bdf8' : '#c084fc',
                  fontSize: '0.75rem',
                  fontWeight: 600
                }}
              >
                {ITEM_TYPE_LABELS[item.itemType]}
              </span>
            </div>

            <div style={{ display: 'flex', gap: '2rem', marginTop: '1rem', flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>{t('inventory.detail.stock')}</div>
                <div style={{ fontSize: '1.75rem', fontWeight: 800, color: isLow ? '#f87171' : '#34d399' }}>
                  {item.currentStock} <span style={{ fontSize: '1rem', fontWeight: 500 }}>{item.unitOfMeasure}</span>
                </div>
              </div>

              {(item.reservedStock ?? 0) > 0 && (
                <>
                  <div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>{t('inventory.detail.reserved')}</div>
                    <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#c084fc' }}>
                      {item.reservedStock} <span style={{ fontSize: '1rem', fontWeight: 500 }}>{item.unitOfMeasure}</span>
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>{t('inventory.detail.available')}</div>
                    <div style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--text-main)' }}>
                      {item.availableStock} <span style={{ fontSize: '1rem', fontWeight: 500 }}>{item.unitOfMeasure}</span>
                    </div>
                  </div>
                </>
              )}

              <div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>{t('inventory.detail.threshold')}</div>
                <div style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--text-main)' }}>
                  {item.lowStockThreshold} <span style={{ fontSize: '1rem', fontWeight: 500 }}>{item.unitOfMeasure}</span>
                </div>
              </div>
            </div>
          </div>

          {can('logProduction') && (
            <button onClick={() => setIsMovementModalOpen(true)} className="btn btn-primary">
              <Plus size={16} /> {t('inventory.detail.recordMovement')}
            </button>
          )}
        </div>

        {isLow && (
          <div style={{ marginTop: '1.25rem', padding: '0.75rem 1rem', backgroundColor: 'rgba(244, 63, 94, 0.15)', border: '1px solid rgba(244, 63, 94, 0.3)', borderRadius: 'var(--radius-md)', color: '#f87171', display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.875rem' }}>
            <AlertTriangle size={18} />
            <strong>{t('inventory.detail.lowAlert')}</strong> {t('inventory.detail.lowAlertText', { stock: item.currentStock, threshold: item.lowStockThreshold })}
          </div>
        )}
      </div>

      <ReservationsPanel itemId={item.id} unitOfMeasure={item.unitOfMeasure} setToast={setToast} />

      <ItemCostPanel itemId={item.id} unitOfMeasure={item.unitOfMeasure} setToast={setToast} />

      {/* Movement Audit Trail Table */}
      <div className="glass-panel" style={{ padding: '1.5rem' }}>
        <h2 style={{ fontSize: '1.125rem', fontWeight: 600, color: 'var(--text-main)', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Boxes size={18} color="#38bdf8" /> {t('inventory.detail.trail')}
        </h2>

        {movementsLoading ? (
          <div style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--text-muted)' }}>{t('inventory.detail.loadingMovements')}</div>
        ) : movements.length === 0 ? (
          <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>{t('inventory.detail.noMovements')}</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('inventory.detail.col.time')}</th>
                  <th>{t('inventory.detail.col.by')}</th>
                  <th>{t('inventory.detail.col.type')}</th>
                  <th>{t('inventory.detail.col.delta')}</th>
                  <th>{t('common.reference')}</th>
                  <th>{t('common.notes')}</th>
                </tr>
              </thead>
              <tbody>
                {movements.map((m) => {
                  const isPositive = m.quantity > 0;
                  return (
                    <tr key={m.id}>
                      <td>{formatDateTime(m.recordedAt)}</td>
                      <td>{m.recordedByName || m.recordedBy}</td>
                      <td>
                        <span
                          style={{
                            padding: '0.2rem 0.5rem',
                            borderRadius: '4px',
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            textTransform: 'uppercase',
                            backgroundColor:
                              m.movementType === 'receipt'
                                ? 'rgba(16, 185, 129, 0.15)'
                                : m.movementType === 'consumption'
                                ? 'rgba(244, 63, 94, 0.15)'
                                : 'rgba(56, 189, 248, 0.15)',
                            color:
                              m.movementType === 'receipt'
                                ? '#34d399'
                                : m.movementType === 'consumption'
                                ? '#f87171'
                                : '#38bdf8'
                          }}
                        >
                          {MOVEMENT_LABELS[m.movementType]}
                        </span>
                      </td>
                      <td style={{ fontWeight: 700, color: isPositive ? '#34d399' : '#f87171' }}>
                        {isPositive ? `+${m.quantity}` : m.quantity} {item.unitOfMeasure}
                      </td>
                      <td style={{ fontFamily: 'var(--font-mono)', fontSize: '0.75rem' }}>
                        {m.referenceType ? `${m.referenceType}:${m.referenceId || ''}` : t('inventory.detail.manual')}
                      </td>
                      <td style={{ color: 'var(--text-muted)' }}>{m.notes || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Movement Modal */}
      {isMovementModalOpen && (
        <MovementFormModal
          defaultItemId={item.id}
          isOpen={isMovementModalOpen}
          onClose={() => setIsMovementModalOpen(false)}
          onSuccess={() => {
            invalidateAfter(queryClient, 'stockMovement');
            setToast({
              id: Date.now().toString(),
              type: 'success',
              title: t('inventory.movementRecorded'),
              message: t('inventory.movementSavedMessage')
            });
          }}
        />
      )}
    </div>
  );
};
