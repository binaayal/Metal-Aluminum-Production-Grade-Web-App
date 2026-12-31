import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Modal } from '../../components/common/Modal';
import { CreateInventoryItemInput, CreateInventoryItemSchema } from '../../schemas/validation';
import * as inventoryApi from '../../api/inventory';
import { t, tMaybe } from '../../i18n';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export const InventoryFormModal: React.FC<Props> = ({ isOpen, onClose, onSuccess }) => {
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState('');

  const {
    register,
    handleSubmit,
    formState: { errors }
  } = useForm<CreateInventoryItemInput>({
    resolver: zodResolver(CreateInventoryItemSchema),
    defaultValues: {
      name: '',
      itemType: 'raw_material',
      unitOfMeasure: 'sheets',
      lowStockThreshold: 10
    }
  });

  const onSubmit = async (data: CreateInventoryItemInput) => {
    setSubmitting(true);
    setServerError('');
    try {
      await inventoryApi.createInventoryItem(data);
      onSuccess();
      onClose();
    } catch (err: any) {
      setServerError(err.message || t('inventory.form.failed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('inventory.form.title')}>
      {serverError && (
        <div style={{ padding: '0.75rem', backgroundColor: 'rgba(244,63,94,0.15)', color: '#f87171', borderRadius: 'var(--radius-md)', marginBottom: '1rem', fontSize: '0.8125rem' }}>
          {serverError}
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)}>
        <div className="form-group">
          <label className="form-label">{t('inventory.form.name')}</label>
          <input
            type="text"
            className="form-input"
            placeholder={t('inventory.form.namePlaceholder')}
            {...register('name')}
          />
          {errors.name && <span className="form-error">{tMaybe(errors.name.message)}</span>}
        </div>

        <div className="form-row">
          <div className="form-group">
            <label className="form-label">{t('inventory.form.type')}</label>
            <select className="form-select" {...register('itemType')}>
              <option value="raw_material">{t('inventory.form.typeRaw')}</option>
              <option value="finished_good">{t('inventory.form.typeFinished')}</option>
            </select>
          </div>

          <div className="form-group">
            <label className="form-label">{t('inventory.form.unit')}</label>
            <input
              type="text"
              className="form-input"
              placeholder={t('inventory.form.unitPlaceholder')}
              {...register('unitOfMeasure')}
            />
            {errors.unitOfMeasure && <span className="form-error">{tMaybe(errors.unitOfMeasure.message)}</span>}
          </div>
        </div>

        <div className="form-group">
          <label className="form-label">{t('inventory.form.threshold')}</label>
          <input
            type="number"
            min="0"
            className="form-input"
            {...register('lowStockThreshold', { valueAsNumber: true })}
          />
          <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
            {t('inventory.form.thresholdHint')}
          </span>
          {errors.lowStockThreshold && <span className="form-error">{tMaybe(errors.lowStockThreshold.message)}</span>}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.5rem' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? t('inventory.form.adding') : t('inventory.form.submit')}
          </button>
        </div>
      </form>
    </Modal>
  );
};
