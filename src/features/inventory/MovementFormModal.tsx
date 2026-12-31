import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Modal } from '../../components/common/Modal';
import { MovementType } from '../../types/domain';
import * as inventoryApi from '../../api/inventory';
import { t } from '../../i18n';

interface Props {
  defaultItemId?: string;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export const MovementFormModal: React.FC<Props> = ({ defaultItemId, isOpen, onClose, onSuccess }) => {
  const [itemId, setItemId] = useState<string>(defaultItemId || '');
  const [movementType, setMovementType] = useState<MovementType>('receipt');
  const [rawQuantity, setRawQuantity] = useState<number>(10);
  const [notes, setNotes] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const { data: inventoryData } = useQuery({
    queryKey: ['inventory', 'all'],
    queryFn: () => inventoryApi.getInventoryItems(),
    staleTime: 30_000
  });

  const items = inventoryData?.items || [];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemId) {
      setError(t('inventory.movement.selectItem'));
      return;
    }
    setSubmitting(true);
    setError('');

    // Enforce SIGN CONVENTIONS matching DB CHECK constraints (§3.1)
    let finalQuantity = Math.abs(rawQuantity);
    if (movementType === 'consumption' || movementType === 'shipment') {
      finalQuantity = -finalQuantity;
    } else if (movementType === 'adjustment') {
      // adjustment uses raw quantity as typed
      finalQuantity = rawQuantity;
    }

    try {
      await inventoryApi.recordMovement({
        itemId,
        movementType,
        quantity: finalQuantity,
        notes
      });
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err.message || t('inventory.movement.failed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('inventory.movement.title')}>
      {error && (
        <div style={{ padding: '0.75rem', backgroundColor: 'rgba(244,63,94,0.15)', color: '#f87171', borderRadius: 'var(--radius-md)', marginBottom: '1rem', fontSize: '0.8125rem' }}>
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit}>
        <div className="form-group">
          <label className="form-label">{t('inventory.movement.item')}</label>
          <select className="form-select" value={itemId} onChange={(e) => setItemId(e.target.value)} required>
            <option value="">{t('inventory.movement.itemPick')}</option>
            {items.map((item) => (
              <option key={item.id} value={item.id}>
                {t('inventory.movement.itemOption', { name: item.name, stock: item.currentStock, unit: item.unitOfMeasure })}
              </option>
            ))}
          </select>
        </div>

        <div className="form-row">
          <div className="form-group">
            <label className="form-label">{t('inventory.movement.type')}</label>
            <select
              className="form-select"
              value={movementType}
              onChange={(e) => setMovementType(e.target.value as MovementType)}
            >
              <option value="receipt">{t('inventory.movement.typeReceipt')}</option>
              <option value="consumption">{t('inventory.movement.typeConsumption')}</option>
              <option value="shipment">{t('inventory.movement.typeShipment')}</option>
              <option value="adjustment">{t('inventory.movement.typeAdjustment')}</option>
            </select>
          </div>

          <div className="form-group">
            <label className="form-label">
              {t('inventory.movement.quantity')} {movementType === 'consumption' || movementType === 'shipment' ? t('inventory.movement.deducted') : ''}
            </label>
            <input
              type="number"
              step="any"
              required
              className="form-input"
              value={rawQuantity}
              onChange={(e) => setRawQuantity(parseFloat(e.target.value) || 0)}
            />
          </div>
        </div>

        <div className="form-group">
          <label className="form-label">{t('inventory.movement.notes')}</label>
          <input
            type="text"
            className="form-input"
            placeholder={t('inventory.movement.notesPlaceholder')}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <div style={{ padding: '0.75rem', backgroundColor: 'rgba(56, 189, 248, 0.1)', border: '1px solid rgba(56, 189, 248, 0.25)', borderRadius: 'var(--radius-md)', fontSize: '0.75rem', color: '#38bdf8', marginBottom: '1rem' }}>
          <strong>{t('inventory.movement.noteLabel')}</strong> {t('inventory.movement.noteText')}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? t('inventory.movement.recording') : t('inventory.movement.submit')}
          </button>
        </div>
      </form>
    </Modal>
  );
};
