import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Modal } from '../../components/common/Modal';
import { DateInput } from '../../components/common/DateInput';
import { localDate } from '../../api/dates';
import { CreateJobInput, CreateJobSchema } from '../../schemas/validation';
import * as productionApi from '../../api/production';
import * as inventoryApi from '../../api/inventory';
import * as ordersApi from '../../api/orders';
import { t, tMaybe } from '../../i18n';
import { statusLabel } from '../../i18n/labels';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export const JobFormModal: React.FC<Props> = ({ isOpen, onClose, onSuccess }) => {
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState('');

  const { data: inventoryData } = useQuery({
    queryKey: ['inventory', 'finished-goods'],
    queryFn: () => inventoryApi.getInventoryItems({ type: 'finished_good' }),
    staleTime: 30_000
  });

  const { data: ordersData } = useQuery({
    queryKey: ['orders', 'active'],
    queryFn: () => ordersApi.getOrders(),
    staleTime: 30_000
  });

  const finishedGoods = inventoryData?.items || [];
  const activeOrders = ordersData?.items || [];

  const {
    register,
    control,
    handleSubmit,
    formState: { errors }
  } = useForm<CreateJobInput>({
    resolver: zodResolver(CreateJobSchema),
    defaultValues: {
      description: '',
      targetQuantity: 100,
      targetCompletionDate: localDate(7)
    }
  });

  const onSubmit = async (data: CreateJobInput) => {
    setSubmitting(true);
    setServerError('');
    try {
      // Unselected <select> options submit "" — backend expects a UUID or null
      await productionApi.createJob({
        ...data,
        orderId: data.orderId || null,
        finishedGoodId: data.finishedGoodId || null
      });
      onSuccess();
      onClose();
    } catch (err: any) {
      setServerError(err.message || t('production.form.failed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('production.form.title')}>
      {serverError && (
        <div style={{ padding: '0.75rem', backgroundColor: 'rgba(244,63,94,0.15)', color: '#f87171', borderRadius: 'var(--radius-md)', marginBottom: '1rem', fontSize: '0.8125rem' }}>
          {serverError}
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)}>
        <div className="form-group">
          <label className="form-label">{t('production.form.description')}</label>
          <input
            type="text"
            className="form-input"
            placeholder={t('production.form.descriptionPlaceholder')}
            {...register('description')}
          />
          {errors.description && <span className="form-error">{tMaybe(errors.description.message)}</span>}
        </div>

        <div className="form-row">
          <div className="form-group">
            <label className="form-label">{t('production.form.targetQuantity')}</label>
            <input
              type="number"
              className="form-input"
              {...register('targetQuantity', { valueAsNumber: true })}
            />
            {errors.targetQuantity && <span className="form-error">{tMaybe(errors.targetQuantity.message)}</span>}
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="job-target-date">{t('production.form.targetDate')}</label>
            <Controller
              name="targetCompletionDate"
              control={control}
              render={({ field }) => <DateInput id="job-target-date" value={field.value ?? ''} onChange={field.onChange} />}
            />
            {errors.targetCompletionDate && <span className="form-error">{tMaybe(errors.targetCompletionDate.message)}</span>}
          </div>
        </div>

        <div className="form-group">
          <label className="form-label">{t('production.form.finishedGood')}</label>
          <select className="form-select" {...register('finishedGoodId')}>
            <option value="">{t('production.form.finishedGoodNone')}</option>
            {finishedGoods.map((fg) => (
              <option key={fg.id} value={fg.id}>
                {fg.name} ({fg.unitOfMeasure})
              </option>
            ))}
          </select>
        </div>

        <div className="form-group">
          <label className="form-label">{t('production.form.order')}</label>
          <select className="form-select" {...register('orderId')}>
            <option value="">{t('production.form.orderNone')}</option>
            {activeOrders.map((o) => (
              <option key={o.id} value={o.id}>
                {t('production.form.orderOption', { id: o.id, customer: o.customerName ?? '', status: statusLabel(o.status) })}
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.5rem' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? t('production.form.creating') : t('production.form.submit')}
          </button>
        </div>
      </form>
    </Modal>
  );
};
