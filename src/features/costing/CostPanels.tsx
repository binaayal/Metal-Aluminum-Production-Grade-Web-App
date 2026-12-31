import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Coins, Percent } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Modal } from '../../components/common/Modal';
import { ToastMessage } from '../../components/common/Toast';
import { formatETB, formatSantim, parseETB } from '../../api/money';
import * as costingApi from '../../api/costing';
import { formatUnitCost } from '../../api/costing';
import { formatQty } from '../../api/purchasing';
import { labelMap, t, tc } from '../../i18n';

const Stat: React.FC<{ label: string; value: string; color?: string }> = ({ label, value, color }) => (
  <div className="stat-cell">
    <div className="form-hint">{label}</div>
    <div className="money" style={{ fontWeight: 700, fontSize: '1.0625rem', color: color ?? 'var(--text-main)' }}>{value}</div>
  </div>
);

const SOURCE_LABEL = labelMap<costingApi.CostSource>({ purchases: 'cost.source.purchases', standard: 'cost.source.standard' });

/** Job material cost (owner, finance). Material only: no labour or overheads. */
export const JobCostPanel: React.FC<{ jobId: string }> = ({ jobId }) => {
  const { can } = useAuth();
  const { data: c } = useQuery({ queryKey: ['finance', 'job-costs', jobId], queryFn: () => costingApi.getJobCosts(jobId), enabled: can('viewFinance') });
  if (!can('viewFinance') || !c || c.materials.length === 0) return null;
  return (
    <div className="glass-panel" style={{ padding: '1.5rem' }}>
      <h2 style={{ fontSize: '1.125rem', fontWeight: 600, margin: '0 0 1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <Coins size={18} color="#fbbf24" /> {t('cost.materialCost')}
      </h2>
      <div className="stat-strip" style={{ marginBottom: '1rem' }}>
        <Stat label={t('cost.materialCost')} value={formatETB(c.materialCost)} />
        <Stat label={t('cost.perGoodUnit')} value={c.costPerGoodUnit === null ? '—' : formatETB(c.costPerGoodUnit)} />
        <Stat label={t('cost.inRejected')} value={formatETB(c.rejectedCost)} color={c.rejectedCost ? '#f87171' : undefined} />
      </div>
      {!c.fullyCosted && (
        <div className="info-banner">{tc('cost.uncosted', c.uncostedLines)}</div>
      )}
      <div className="data-table-container">
        <table className="data-table responsive-table">
          <thead>
            <tr><th>{t('common.material')}</th><th style={{ textAlign: 'right' }}>{t('cost.used')}</th><th style={{ textAlign: 'right' }}>{t('cost.cost')}</th><th>{t('cost.pricedFrom')}</th></tr>
          </thead>
          <tbody>
            {c.materials.map((m) => (
              <tr key={m.materialId}>
                <td data-label={t('common.material')} style={{ fontWeight: 600 }}>{m.materialName}</td>
                <td data-label={t('cost.used')} style={{ textAlign: 'right' }}>{formatQty(m.quantity)} {m.unitOfMeasure}</td>
                <td data-label={t('cost.cost')} className="money" style={{ textAlign: 'right' }}>{formatETB(m.cost)}</td>
                <td data-label={t('cost.pricedFrom')} className="form-hint">
                  {m.sources.map((s) => SOURCE_LABEL[s]).join(', ') || '—'}
                  {m.uncostedLines > 0 && <span className="badge badge-cancelled" style={{ marginLeft: '0.375rem' }}>{t('cost.notCosted')}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="form-hint" style={{ marginTop: '0.75rem' }}>{t('cost.materialsOnly')}</p>
    </div>
  );
};

/** Item cost card (owner, finance); the owner can set a standard cost. */
export const ItemCostPanel: React.FC<{ itemId: string; unitOfMeasure: string; setToast: (t: ToastMessage) => void }> = ({ itemId, unitOfMeasure, setToast }) => {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const { data: c } = useQuery({ queryKey: ['finance', 'item-cost', itemId], queryFn: () => costingApi.getItemCost(itemId), enabled: can('viewFinance') });
  if (!can('viewFinance') || !c) return null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = text.trim() === '' ? null : parseETB(text);
    if (text.trim() !== '' && value === null) return setError(t('cost.stdInvalid'));
    try {
      await costingApi.setStandardCost(itemId, value);
      queryClient.invalidateQueries({ queryKey: ['finance', 'item-cost', itemId] });
      setToast({ id: Date.now().toString(), type: 'success', title: t('cost.stdSaved'), message: t('cost.stdSavedMessage') });
      setEditing(false);
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="glass-panel" style={{ padding: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
        <h2 style={{ fontSize: '1.125rem', fontWeight: 600, margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Coins size={18} color="#fbbf24" /> {t('cost.perUnitTitle', { unit: unitOfMeasure })}
        </h2>
        {can('manageOperations') && (
          <button className="btn btn-secondary" style={{ fontSize: '0.8125rem' }} onClick={() => { setText(c.standardCost === null ? '' : formatSantim(c.standardCost)); setError(''); setEditing(true); }}>
            {t('cost.setStandard')}
          </button>
        )}
      </div>
      <div className="stat-strip">
        <Stat label={t('cost.usedNow')} value={c.unitCost === null ? t('cost.notCosted') : formatUnitCost(c.unitCost)} color={c.unitCost === null ? '#f87171' : undefined} />
        <Stat label={t('cost.avgPurchase', { qty: formatQty(c.purchasedQuantity), unit: unitOfMeasure })} value={c.averagePurchaseCost === null ? '—' : formatUnitCost(c.averagePurchaseCost)} />
        <Stat label={t('cost.standard')} value={c.standardCost === null ? '—' : formatUnitCost(c.standardCost)} />
      </div>
      <p className="form-hint" style={{ marginTop: '0.75rem' }}>
        {t('cost.howHint')}
      </p>
      {editing && (
        <Modal isOpen onClose={() => setEditing(false)} title={t('cost.standard')}>
          {error && <div className="form-error-banner">{error}</div>}
          <form onSubmit={save}>
            <div className="form-group">
              <label className="form-label" htmlFor="std-cost">{t('cost.stdLabel', { currency: t('common.currency'), unit: unitOfMeasure })}</label>
              <input id="std-cost" className="form-input" inputMode="decimal" autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={t('cost.stdPlaceholder')} />
            </div>
            <div className="form-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setEditing(false)}>{t('common.cancel')}</button>
              <button type="submit" className="btn btn-primary">{t('common.save')}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};

/** Margin on a customer order (owner, finance). */
export const OrderMarginPanel: React.FC<{ orderId: string }> = ({ orderId }) => {
  const { can } = useAuth();
  const { data: m } = useQuery({ queryKey: ['finance', 'order-margin', orderId], queryFn: () => costingApi.getOrderMargin(orderId), enabled: can('viewFinance') });
  if (!can('viewFinance') || !m || m.jobs === 0) return null;
  return (
    <div className="glass-panel" style={{ padding: '1.5rem' }}>
      <h2 style={{ fontSize: '1.125rem', fontWeight: 600, margin: '0 0 1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <Percent size={18} color="#34d399" /> {t('cost.margin')}
      </h2>
      <div className="stat-strip">
        <Stat label={t('cost.revenue')} value={m.revenue === null ? t('cost.notPriced') : formatETB(m.revenue)} />
        <Stat label={tc('cost.materialCostJobs', m.jobs)} value={formatETB(m.materialCost)} />
        <Stat label={t('cost.margin')} value={m.margin === null ? '—' : formatETB(m.margin)} color={m.margin !== null && m.margin < 0 ? '#f87171' : '#34d399'} />
        <Stat label={t('cost.marginPercent')} value={m.marginPercent === null ? '—' : `${m.marginPercent}%`} />
      </div>
      {m.revenueSource === 'legacy' && <p className="form-hint" style={{ marginTop: '0.75rem' }}>{t('cost.legacyRevenue')}</p>}
      {!m.fullyCosted && <div className="info-banner" style={{ marginTop: '0.75rem', marginBottom: 0 }}>{tc('cost.marginUncosted', m.uncostedLines)}</div>}
      <p className="form-hint" style={{ marginTop: '0.75rem' }}>{t('cost.marginMaterialOnly')}</p>
    </div>
  );
};
