import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { percentTextToBp } from '../../api/pricing';
import * as inventoryApi from '../../api/inventory';
import * as recipesApi from '../../api/recipes';
import { scrapPercent, type Recipe } from '../../api/recipes';
import { formatQty, parseQty } from '../../api/purchasing';
import { t } from '../../i18n';

type Line = { materialId: string; quantityText: string; scrapText: string };

// Saving always makes a new version; jobs keep the version they started with
export const RecipeEditorModal: React.FC<{ productId: string; productName: string; current: Recipe | null; onClose: () => void; onSaved: (r: Recipe) => void }> = ({
  productId,
  productName,
  current,
  onClose,
  onSaved
}) => {
  const { data: items } = useQuery({ queryKey: ['inventory', 'all-items'], queryFn: () => inventoryApi.getInventoryItems({ limit: 500 }), staleTime: 30_000 });
  const [lines, setLines] = useState<Line[]>(
    current ? current.lines.map((l) => ({ materialId: l.materialId, quantityText: String(l.quantityPerUnit), scrapText: scrapPercent(l.scrapBp) })) : [{ materialId: '', quantityText: '', scrapText: '0' }]
  );
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const materials = (items?.items ?? []).filter((i) => i.id !== productId);
  const unitOf = (id: string) => materials.find((m) => m.id === id)?.unitOfMeasure;
  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const filled = lines.filter((l) => l.materialId);
    if (filled.length === 0) return setError(t('recipes.editor.addOne'));
    if (new Set(filled.map((l) => l.materialId)).size !== filled.length) return setError(t('recipes.editor.once'));
    for (const l of filled) {
      if (parseQty(l.quantityText) === null) return setError(t('recipes.editor.qtyInvalid'));
      const bp = percentTextToBp(l.scrapText || '0');
      if (bp === null) return setError(t('recipes.editor.scrapInvalid'));
    }
    setSubmitting(true);
    setError('');
    try {
      const saved = await recipesApi.saveRecipe({
        finishedGoodId: productId,
        replacesVersion: current?.version ?? null,
        notes: notes.trim() || undefined,
        lines: filled.map((l) => ({ materialId: l.materialId, quantityPerUnit: parseQty(l.quantityText)!, scrapBp: percentTextToBp(l.scrapText || '0')! }))
      });
      onSaved(saved);
      onClose();
    } catch (err: any) {
      setError(err.statusCode === 409 ? t('recipes.editor.conflict') : err.message);
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={current ? t('recipes.editor.titleNew', { product: productName }) : t('recipes.editor.titleCreate', { product: productName })}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <p className="form-hint" style={{ marginBottom: '0.75rem' }}>
          {t('recipes.editor.intro', { product: productName })}
          {current && t('recipes.editor.introVersion', { next: current.version + 1, current: current.version })}
        </p>
        {lines.map((l, i) => {
          const unit = unitOf(l.materialId);
          const q = parseQty(l.quantityText);
          const bp = percentTextToBp(l.scrapText || '0');
          return (
            <div key={i} className="line-editor">
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                <select className="form-select" style={{ flex: '2 1 180px' }} aria-label={t('production.run.materialLine', { line: i + 1 })} value={l.materialId} onChange={(e) => setLine(i, { materialId: e.target.value })}>
                  <option value="">{t('production.run.materialPick')}</option>
                  {materials.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.unitOfMeasure})</option>)}
                </select>
                <input className="form-input" inputMode="decimal" style={{ flex: '1 1 90px' }} placeholder={unit ? t('recipes.editor.perUnitUnit', { unit }) : t('recipes.perUnit')} aria-label={t('recipes.editor.qtyLine', { line: i + 1 })} value={l.quantityText} onChange={(e) => setLine(i, { quantityText: e.target.value })} />
                <input className="form-input" inputMode="decimal" style={{ flex: '0 1 90px' }} placeholder={t('recipes.editor.scrapPlaceholder')} aria-label={t('recipes.editor.scrapLine', { line: i + 1 })} value={l.scrapText} onChange={(e) => setLine(i, { scrapText: e.target.value })} />
                {lines.length > 1 && (
                  <button type="button" className="btn btn-danger" style={{ padding: '0.5rem' }} aria-label={t('production.run.removeLine', { line: i + 1 })} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
                )}
              </div>
              {q !== null && bp !== null && bp > 0 && (
                <div className="form-hint" style={{ marginTop: '0.375rem' }}>{t('recipes.editor.withScrap', { qty: formatQty(Math.round(q * (1 + bp / 10000) * 10000) / 10000), unit: unit ?? '' })}</div>
              )}
            </div>
          );
        })}
        <button type="button" className="btn btn-ghost" style={{ fontSize: '0.75rem', marginBottom: '1rem' }} onClick={() => setLines((ls) => [...ls, { materialId: '', quantityText: '', scrapText: '0' }])}>
          <Plus size={14} /> {t('production.run.addMaterial')}
        </button>
        <div className="form-group">
          <label className="form-label" htmlFor="recipe-notes">{t('recipes.editor.notes')}</label>
          <input id="recipe-notes" className="form-input" placeholder={t('recipes.editor.notesPlaceholder')} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? t('common.saving') : current ? t('recipes.editor.saveVersion', { version: current.version + 1 }) : t('recipes.editor.save')}</button>
        </div>
      </form>
    </Modal>
  );
};
