import React, { useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Boxes, Plus, Search } from 'lucide-react';
import * as inventoryApi from '../../api/inventory';
import { useAuth } from '../../context/AuthContext';
import { ToastMessage } from '../../components/common/Toast';
import { Pagination } from '../../components/common/Pagination';
import { invalidateAfter } from '../../api/invalidation';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { InventoryFormModal } from './InventoryFormModal';
import { MovementFormModal } from './MovementFormModal';
import { t } from '../../i18n';
import { ITEM_TYPE_LABELS } from '../../i18n/labels';

export const ItemList: React.FC = () => {
  const { isOwner, can } = useAuth();
  const { setToast } = useOutletContext<{ setToast: (t: ToastMessage) => void }>();
  const [typeFilter, setTypeFilter] = useState<string>('all');
  // ?lowStock=1 (dashboard "View all" link) opens the list pre-filtered to low stock
  const [searchParams] = useSearchParams();
  const [belowThreshold, setBelowThreshold] = useState<boolean>(searchParams.get('lowStock') === '1');
  const [search, setSearch] = useState<string>('');
  const [page, setPage] = useState(0);
  const queryClient = useQueryClient();
  const debouncedSearch = useDebouncedValue(search.trim());

  const [isItemModalOpen, setIsItemModalOpen] = useState(false);
  const [movementModalItemId, setMovementModalItemId] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['inventory', typeFilter, belowThreshold, debouncedSearch, page],
    queryFn: () => inventoryApi.getInventoryItems({ type: typeFilter, belowThreshold, search: debouncedSearch, page }),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    refetchOnWindowFocus: false
  });

  const items = data?.items || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {/* Header Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 700, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
            <Boxes size={24} color="#38bdf8" /> {t('inventory.title')}
          </h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem', marginTop: '0.25rem' }}>
            {t('inventory.subtitle')}
          </p>
        </div>

        {can('logProduction') && (
          <div style={{ display: 'flex', gap: '0.75rem' }}>
            <button onClick={() => setMovementModalItemId('general')} className="btn btn-secondary">
              <Plus size={16} /> {t('inventory.recordMovement')}
            </button>
            {isOwner && (
              <button onClick={() => setIsItemModalOpen(true)} className="btn btn-primary">
                <Plus size={16} /> {t('inventory.addItem')}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Filter & Search Bar */}
      <div className="glass-panel" style={{ padding: '1rem', display: 'flex', flexWrap: 'wrap', gap: '1rem', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flex: 1, minWidth: '260px' }}>
          <Search size={18} color="var(--text-muted)" />
          <input
            type="text"
            className="form-input"
            placeholder={t('inventory.searchPlaceholder')}
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(0); }}
            style={{ width: '100%' }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>{t('inventory.typeFilter')}</span>
            <select className="form-select" value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(0); }} style={{ width: '160px' }}>
              <option value="all">{t('inventory.allTypes')}</option>
              <option value="raw_material">{t('inventory.rawMaterials')}</option>
              <option value="finished_good">{t('inventory.finishedGoods')}</option>
            </select>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', fontSize: '0.8125rem', color: 'var(--text-muted)', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={belowThreshold}
              onChange={(e) => { setBelowThreshold(e.target.checked); setPage(0); }}
            />
            {t('inventory.lowOnly')}
          </label>
        </div>
      </div>

      {/* Inventory Items Table */}
      <div className="glass-panel" style={{ padding: '1rem' }}>
        {isLoading ? (
          <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>{t('inventory.loadingList')}</div>
        ) : items.length === 0 ? (
          <div style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-muted)' }}>{t('inventory.noneMatch')}</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('inventory.col.name')}</th>
                  <th>{t('inventory.col.category')}</th>
                  <th>{t('inventory.col.stock')}</th>
                  <th>{t('inventory.col.threshold')}</th>
                  <th>{t('inventory.col.status')}</th>
                  <th>{t('inventory.col.audit')}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const isLow = inventoryApi.isLowStock(item);
                  return (
                    <tr key={item.id}>
                      <td style={{ fontWeight: 600 }}>
                        <Link to={`/inventory/${item.id}`} style={{ color: 'var(--text-main)' }}>
                          {item.name}
                        </Link>
                      </td>
                      <td style={{ textTransform: 'capitalize' }}>
                        <span
                          style={{
                            padding: '0.2rem 0.5rem',
                            borderRadius: '4px',
                            backgroundColor: item.itemType === 'raw_material' ? 'rgba(56, 189, 248, 0.1)' : 'rgba(168, 85, 247, 0.1)',
                            color: item.itemType === 'raw_material' ? '#38bdf8' : '#c084fc',
                            fontSize: '0.75rem',
                            fontWeight: 600
                          }}
                        >
                          {ITEM_TYPE_LABELS[item.itemType]}
                        </span>
                      </td>
                      <td style={{ fontWeight: 700, fontSize: '1rem', color: isLow ? '#f87171' : 'var(--text-main)' }}>
                        {item.currentStock} {item.unitOfMeasure}
                        {(item.reservedStock ?? 0) > 0 && (
                          <div className="form-hint" style={{ fontWeight: 400 }}>{t('inventory.reservedAvailable', { reserved: item.reservedStock ?? 0, available: item.availableStock ?? 0 })}</div>
                        )}
                      </td>
                      <td>
                        {item.lowStockThreshold} {item.unitOfMeasure}
                      </td>
                      <td>
                        {isLow ? (
                          <span className="badge badge-cancelled" style={{ gap: '0.25rem' }}>
                            <AlertTriangle size={12} /> {t('inventory.lowAlert')}
                          </span>
                        ) : (
                          <span className="badge badge-completed">{t('inventory.optimal')}</span>
                        )}
                      </td>
                      <td>
                        <Link to={`/inventory/${item.id}`} className="btn btn-secondary" style={{ fontSize: '0.75rem', padding: '0.375rem 0.625rem' }}>
                          {t('inventory.movementLog')}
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

      {/* Modals */}
      {isItemModalOpen && (
        <InventoryFormModal
          isOpen={isItemModalOpen}
          onClose={() => setIsItemModalOpen(false)}
          onSuccess={() => {
            invalidateAfter(queryClient, 'inventoryItem');
            setToast({
              id: Date.now().toString(),
              type: 'success',
              title: t('inventory.created.title'),
              message: t('inventory.created.message')
            });
          }}
        />
      )}

      {movementModalItemId && (
        <MovementFormModal
          defaultItemId={movementModalItemId === 'general' ? undefined : movementModalItemId}
          isOpen={!!movementModalItemId}
          onClose={() => setMovementModalItemId(null)}
          onSuccess={() => {
            invalidateAfter(queryClient, 'stockMovement');
            setToast({
              id: Date.now().toString(),
              type: 'success',
              title: t('inventory.movementRecorded'),
              message: t('inventory.movementRecordedMessage')
            });
          }}
        />
      )}
    </div>
  );
};
