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

const Stat: React.FC<{ label: string; value: string; color?: string }> = ({ label, value, color }) => (
  <div className="stat-cell">
    <div className="form-hint">{label}</div>
    <div className="money" style={{ fontWeight: 700, fontSize: '1.0625rem', color: color ?? 'var(--text-main)' }}>{value}</div>
  </div>
);

const SOURCE_LABEL: Record<costingApi.CostSource, string> = { purchases: 'average purchase price', standard: 'standard cost' };

/** Job material cost (owner, finance). Material only: no labour or overheads. */
export const JobCostPanel: React.FC<{ jobId: string }> = ({ jobId }) => {
  const { can } = useAuth();
  const { data: c } = useQuery({ queryKey: ['finance', 'job-costs', jobId], queryFn: () => costingApi.getJobCosts(jobId), enabled: can('viewFinance') });
  if (!can('viewFinance') || !c || c.materials.length === 0) return null;
  return (
    <div className="glass-panel" style={{ padding: '1.5rem' }}>
      <h2 style={{ fontSize: '1.125rem', fontWeight: 600, margin: '0 0 1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <Coins size={18} color="#fbbf24" /> Material cost
      </h2>
      <div className="stat-strip" style={{ marginBottom: '1rem' }}>
        <Stat label="Material cost" value={formatETB(c.materialCost)} />
        <Stat label="Per good unit" value={c.costPerGoodUnit === null ? '—' : formatETB(c.costPerGoodUnit)} />
        <Stat label="In rejected units" value={formatETB(c.rejectedCost)} color={c.rejectedCost ? '#f87171' : undefined} />
      </div>
      {!c.fullyCosted && (
        <div className="info-banner">{c.uncostedLines} material line{c.uncostedLines === 1 ? ' has' : 's have'} no cost: the material had no purchase price or standard cost when it was used. The totals are too low.</div>
      )}
      <div className="data-table-container">
        <table className="data-table responsive-table">
          <thead>
            <tr><th>Material</th><th style={{ textAlign: 'right' }}>Used</th><th style={{ textAlign: 'right' }}>Cost</th><th>Priced from</th></tr>
          </thead>
          <tbody>
            {c.materials.map((m) => (
              <tr key={m.materialId}>
                <td data-label="Material" style={{ fontWeight: 600 }}>{m.materialName}</td>
                <td data-label="Used" style={{ textAlign: 'right' }}>{formatQty(m.quantity)} {m.unitOfMeasure}</td>
                <td data-label="Cost" className="money" style={{ textAlign: 'right' }}>{formatETB(m.cost)}</td>
                <td data-label="Priced from" className="form-hint">
                  {m.sources.map((s) => SOURCE_LABEL[s]).join(', ') || '—'}
                  {m.uncostedLines > 0 && <span className="badge badge-cancelled" style={{ marginLeft: '0.375rem' }}>not costed</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="form-hint" style={{ marginTop: '0.75rem' }}>Materials only (no labour or overheads), at the cost when each run was logged.</p>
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
    if (text.trim() !== '' && value === null) return setError('Enter an amount per unit, e.g. 125.50, or leave empty to clear it.');
    try {
      await costingApi.setStandardCost(itemId, value);
      queryClient.invalidateQueries({ queryKey: ['finance', 'item-cost', itemId] });
      setToast({ id: Date.now().toString(), type: 'success', title: 'Standard cost saved', message: 'Used for runs logged from now on.' });
      setEditing(false);
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="glass-panel" style={{ padding: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
        <h2 style={{ fontSize: '1.125rem', fontWeight: 600, margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Coins size={18} color="#fbbf24" /> Cost per {unitOfMeasure}
        </h2>
        {can('manageOperations') && (
          <button className="btn btn-secondary" style={{ fontSize: '0.8125rem' }} onClick={() => { setText(c.standardCost === null ? '' : formatSantim(c.standardCost)); setError(''); setEditing(true); }}>
            Set standard cost
          </button>
        )}
      </div>
      <div className="stat-strip">
        <Stat label="Used for costing now" value={c.unitCost === null ? 'not costed' : formatUnitCost(c.unitCost)} color={c.unitCost === null ? '#f87171' : undefined} />
        <Stat label={`Average purchase price (${formatQty(c.purchasedQuantity)} ${unitOfMeasure} bought)`} value={c.averagePurchaseCost === null ? '—' : formatUnitCost(c.averagePurchaseCost)} />
        <Stat label="Standard cost" value={c.standardCost === null ? '—' : formatUnitCost(c.standardCost)} />
      </div>
      <p className="form-hint" style={{ marginTop: '0.75rem' }}>
        Costing uses the average price paid on goods received (excl. VAT); the standard cost only when nothing has been bought through purchasing.
      </p>
      {editing && (
        <Modal isOpen onClose={() => setEditing(false)} title="Standard cost">
          {error && <div className="form-error-banner">{error}</div>}
          <form onSubmit={save}>
            <div className="form-group">
              <label className="form-label" htmlFor="std-cost">ETB per {unitOfMeasure}, excl. VAT</label>
              <input id="std-cost" className="form-input" inputMode="decimal" autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Leave empty to clear" />
            </div>
            <div className="form-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setEditing(false)}>Cancel</button>
              <button type="submit" className="btn btn-primary">Save</button>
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
        <Percent size={18} color="#34d399" /> Margin
      </h2>
      <div className="stat-strip">
        <Stat label="Revenue excl. VAT" value={m.revenue === null ? 'not priced' : formatETB(m.revenue)} />
        <Stat label={`Material cost (${m.jobs} job${m.jobs === 1 ? '' : 's'})`} value={formatETB(m.materialCost)} />
        <Stat label="Margin" value={m.margin === null ? '—' : formatETB(m.margin)} color={m.margin !== null && m.margin < 0 ? '#f87171' : '#34d399'} />
        <Stat label="Margin %" value={m.marginPercent === null ? '—' : `${m.marginPercent}%`} />
      </div>
      {m.revenueSource === 'legacy' && <p className="form-hint" style={{ marginTop: '0.75rem' }}>Revenue is the single agreed price; VAT isn't broken out on this order.</p>}
      {!m.fullyCosted && <div className="info-banner" style={{ marginTop: '0.75rem', marginBottom: 0 }}>{m.uncostedLines} material line{m.uncostedLines === 1 ? ' has' : 's have'} no cost, so the margin looks better than it is.</div>}
      <p className="form-hint" style={{ marginTop: '0.75rem' }}>Material cost only; labour and overheads aren't included yet.</p>
    </div>
  );
};
