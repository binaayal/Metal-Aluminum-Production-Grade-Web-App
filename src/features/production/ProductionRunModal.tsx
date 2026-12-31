import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ListChecks, Plus, Trash2 } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { Job } from '../../types/domain';
import * as productionApi from '../../api/production';
import * as inventoryApi from '../../api/inventory';
import { formatQty, parseQty } from '../../api/purchasing';
import { t } from '../../i18n';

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
    if (!Number.isInteger(good) || good < 0) return setError(t('production.run.goodWhole'));
    if (!Number.isInteger(rejected) || rejected < 0) return setError(t('production.run.rejectedWhole'));
    const filled = rows.filter((r) => r.itemId && r.quantityText.trim());
    if (filled.some((r) => parseQty(r.quantityText) === null)) return setError(t('production.run.qtyInvalid'));
    if (new Set(filled.map((r) => r.itemId)).size !== filled.length) return setError(t('production.run.listOnce'));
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
      setError(err.message || t('production.run.failed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('production.run.title', { description: job.description })}>
      <div className="info-banner" style={{ color: 'var(--text-muted)', background: 'rgba(30, 41, 59, 0.7)' }}>
        {t('production.run.summary', { target: job.targetQuantity, produced: job.producedQuantity })}{job.rejectedQuantity ? t('production.run.summaryRejected', { count: job.rejectedQuantity }) : ''}
        {hasRecipe ? t('production.run.summaryRecipe', { version: job.recipeVersion ?? '' }) : t('production.run.summaryNoRecipe')}
      </div>
      {error && <div className="form-error-banner">{error}</div>}

      <form onSubmit={handleSubmit}>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="run-good">{t('production.run.good')}</label>
            <input id="run-good" className="form-input" inputMode="numeric" placeholder="0" value={goodText} onChange={(e) => setGood(e.target.value)} />
            <span className="form-hint">{t('production.run.goodHint', { name: job.finishedGoodName ?? t('production.run.finishedGoods') })}</span>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="run-rejected">{t('production.run.rejected')}</label>
            <input id="run-rejected" className="form-input" inputMode="numeric" placeholder="0" value={rejectedText} onChange={(e) => setRejectedText(e.target.value)} />
            <span className="form-hint">{t('production.run.rejectedHint')}</span>
          </div>
        </div>

        <div className="form-group">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem', gap: '0.5rem', flexWrap: 'wrap' }}>
            <span className="form-label" style={{ margin: 0 }}>{t('production.run.materialsUsed')}</span>
            <span style={{ display: 'flex', gap: '0.25rem' }}>
              {hasRecipe && (
                <button type="button" className="btn btn-ghost" style={{ fontSize: '0.75rem' }} onClick={() => { setRows(fromRecipe(job, Number.isInteger(good) ? good : 0)); setEdited(false); }}>
                  <ListChecks size={14} /> {t('production.run.fillFromRecipe')}
                </button>
              )}
              <button type="button" className="btn btn-ghost" style={{ fontSize: '0.75rem' }} onClick={() => { setEdited(true); setRows((rs) => [...rs, { itemId: '', quantityText: '', planned: null }]); }}>
                <Plus size={14} /> {t('production.run.addMaterial')}
              </button>
            </span>
          </div>
          {hasRecipe && <p className="form-hint" style={{ marginTop: 0 }}>{t('production.run.filledHint')}</p>}
          {rows.map((r, i) => {
            const item = itemOf(r.itemId);
            return (
              <div key={i} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginBottom: '0.5rem', flexWrap: 'wrap' }}>
                <select className="form-select" style={{ flex: '2 1 180px' }} aria-label={t('production.run.materialLine', { line: i + 1 })} value={r.itemId} onChange={(e) => setRow(i, { itemId: e.target.value })}>
                  <option value="">{t('production.run.materialPick')}</option>
                  {materials.map((m) => <option key={m.id} value={m.id}>{t('production.run.materialOption', { name: m.name, stock: formatQty(m.currentStock), unit: m.unitOfMeasure })}</option>)}
                </select>
                <input className="form-input" inputMode="decimal" style={{ flex: '1 1 90px' }} placeholder={item ? t('production.run.usedUnit', { unit: item.unitOfMeasure }) : t('production.run.used')} aria-label={t('production.run.qtyLine', { line: i + 1 })} value={r.quantityText} onChange={(e) => setRow(i, { quantityText: e.target.value })} />
                {r.planned !== null && good > 0 && <span className="form-hint" style={{ flex: '0 0 auto' }}>{t('production.run.plan', { qty: formatQty(r.planned) })}</span>}
                <button type="button" className="btn btn-danger" style={{ padding: '0.5rem' }} aria-label={t('production.run.removeLine', { line: i + 1 })} onClick={() => { setEdited(true); setRows((rs) => rs.filter((_, j) => j !== i)); }}>
                  <Trash2 size={14} />
                </button>
              </div>
            );
          })}
          <span className="form-hint">{t('production.run.stockHint')}</span>
        </div>

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? t('common.saving') : t('production.run.submit')}</button>
        </div>
      </form>
    </Modal>
  );
};
