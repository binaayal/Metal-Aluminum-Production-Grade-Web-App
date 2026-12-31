import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ListChecks, Plus, Trash2 } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { Job } from '../../types/domain';
import * as productionApi from '../../api/production';
import * as inventoryApi from '../../api/inventory';
import { formatQty, parseQty } from '../../api/purchasing';

interface Props {
  job: Job;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

type Row = { itemId: string; quantityText: string; planned: number | null };

/** Recipe amounts (scrap allowance included) for this many good units, to 4 decimals. */
const fromRecipe = (job: Job, goodUnits: number): Row[] =>
  (job.recipeLines ?? []).map((l) => {
    const planned = Math.round(l.quantityWithScrap * goodUnits * 10000) / 10000;
    return { itemId: l.materialId, quantityText: goodUnits > 0 ? String(planned) : '', planned };
  });

export const ProductionRunModal: React.FC<Props> = ({ job, isOpen, onClose, onSuccess }) => {
  const hasRecipe = (job.recipeLines?.length ?? 0) > 0;
  const [goodText, setGoodText] = useState('');
  const [rejectedText, setRejectedText] = useState('');
  const [rows, setRows] = useState<Row[]>(hasRecipe ? fromRecipe(job, 0) : [{ itemId: '', quantityText: '', planned: null }]);
  const [edited, setEdited] = useState(false); // once materials are typed in, stop overwriting them
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const { data: items } = useQuery({ queryKey: ['inventory', 'all-items'], queryFn: () => inventoryApi.getInventoryItems({ limit: 500 }), staleTime: 30_000 });
  const materials = (items?.items ?? []).filter((i) => i.itemType === 'raw_material' || job.recipeLines?.some((l) => l.materialId === i.id));
  const itemOf = (id: string) => materials.find((m) => m.id === id);

  const good = goodText.trim() === '' ? 0 : Number(goodText);
  const setGood = (text: string) => {
    setGoodText(text);
    const n = Number(text);
    if (hasRecipe && !edited && Number.isInteger(n) && n >= 0) setRows(fromRecipe(job, n));
  };
  const setRow = (i: number, patch: Partial<Row>) => {
    setEdited(true);
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const rejected = rejectedText.trim() === '' ? 0 : Number(rejectedText);
    if (!Number.isInteger(good) || good < 0) return setError('Good units must be a whole number (0 or more).');
    if (!Number.isInteger(rejected) || rejected < 0) return setError('Rejected units must be a whole number (0 or more).');
    const filled = rows.filter((r) => r.itemId && r.quantityText.trim());
    if (filled.some((r) => parseQty(r.quantityText) === null)) return setError('Material quantities must be more than zero, with at most 4 decimals.');
    if (new Set(filled.map((r) => r.itemId)).size !== filled.length) return setError('List each material once.');
    setSubmitting(true);
    setError('');
    try {
      await productionApi.logProductionRun(job.id, {
        quantityProduced: good,
        quantityRejected: rejected,
        materialsConsumed: filled.map((r) => ({ itemId: r.itemId, quantity: parseQty(r.quantityText)! }))
      });
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to log production run');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`Log production: ${job.description}`}>
      <div className="info-banner" style={{ color: 'var(--text-muted)', background: 'rgba(30, 41, 59, 0.7)' }}>
        Target {job.targetQuantity} · made so far {job.producedQuantity} good{job.rejectedQuantity ? `, ${job.rejectedQuantity} rejected` : ''}
        {hasRecipe ? ` · recipe version ${job.recipeVersion}` : ' · no recipe'}
      </div>
      {error && <div className="form-error-banner">{error}</div>}

      <form onSubmit={handleSubmit}>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="run-good">Good units made</label>
            <input id="run-good" className="form-input" inputMode="numeric" placeholder="0" value={goodText} onChange={(e) => setGood(e.target.value)} />
            <span className="form-hint">Added to {job.finishedGoodName ?? 'finished goods'} stock.</span>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="run-rejected">Rejected units</label>
            <input id="run-rejected" className="form-input" inputMode="numeric" placeholder="0" value={rejectedText} onChange={(e) => setRejectedText(e.target.value)} />
            <span className="form-hint">Made but scrapped: not added to stock.</span>
          </div>
        </div>

        <div className="form-group">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem', gap: '0.5rem', flexWrap: 'wrap' }}>
            <span className="form-label" style={{ margin: 0 }}>Materials actually used</span>
            <span style={{ display: 'flex', gap: '0.25rem' }}>
              {hasRecipe && (
                <button type="button" className="btn btn-ghost" style={{ fontSize: '0.75rem' }} onClick={() => { setRows(fromRecipe(job, Number.isInteger(good) ? good : 0)); setEdited(false); }}>
                  <ListChecks size={14} /> Fill from recipe
                </button>
              )}
              <button type="button" className="btn btn-ghost" style={{ fontSize: '0.75rem' }} onClick={() => { setEdited(true); setRows((rs) => [...rs, { itemId: '', quantityText: '', planned: null }]); }}>
                <Plus size={14} /> Add material
              </button>
            </span>
          </div>
          {hasRecipe && <p className="form-hint" style={{ marginTop: 0 }}>Filled in from the recipe for the good units. Change any number to what was really used.</p>}
          {rows.map((r, i) => {
            const item = itemOf(r.itemId);
            return (
              <div key={i} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginBottom: '0.5rem', flexWrap: 'wrap' }}>
                <select className="form-select" style={{ flex: '2 1 180px' }} aria-label={`Material, line ${i + 1}`} value={r.itemId} onChange={(e) => setRow(i, { itemId: e.target.value })}>
                  <option value="">-- Material --</option>
                  {materials.map((m) => <option key={m.id} value={m.id}>{m.name} (stock {formatQty(m.currentStock)} {m.unitOfMeasure})</option>)}
                </select>
                <input className="form-input" inputMode="decimal" style={{ flex: '1 1 90px' }} placeholder={item ? `Used (${item.unitOfMeasure})` : 'Used'} aria-label={`Quantity used, line ${i + 1}`} value={r.quantityText} onChange={(e) => setRow(i, { quantityText: e.target.value })} />
                {r.planned !== null && good > 0 && <span className="form-hint" style={{ flex: '0 0 auto' }}>plan {formatQty(r.planned)}</span>}
                <button type="button" className="btn btn-danger" style={{ padding: '0.5rem' }} aria-label={`Remove line ${i + 1}`} onClick={() => { setEdited(true); setRows((rs) => rs.filter((_, j) => j !== i)); }}>
                  <Trash2 size={14} />
                </button>
              </div>
            );
          })}
          <span className="form-hint">Materials are taken out of stock when you save.</span>
        </div>

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? 'Saving…' : 'Record production'}</button>
        </div>
      </form>
    </Modal>
  );
};
