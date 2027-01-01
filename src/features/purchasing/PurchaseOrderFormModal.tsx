import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { formatETB, formatSantim, parseETB } from '../../api/money';
import { bpToPercentText, DEFAULT_VAT_RATE_BP, percentTextToBp, quantityTimesPrice, vatOf } from '../../api/pricing';
import { localDate } from '../../api/dates';
import * as financeApi from '../../api/finance';
import * as inventoryApi from '../../api/inventory';
import * as purchasingApi from '../../api/purchasing';
import { parseQty, type PurchaseOrder } from '../../api/purchasing';
import { t } from '../../i18n';
import { DateInput } from '../../components/common/DateInput';

type Line = { itemId: string; quantityText: string; unitPriceText: string; notes: string };
const emptyLine = (): Line => ({ itemId: '', quantityText: '', unitPriceText: '', notes: '' });

// Create a purchase order, or edit a draft (a sent order is what the supplier has)
export const PurchaseOrderFormModal: React.FC<{ order?: PurchaseOrder; onClose: () => void; onSaved: (o: PurchaseOrder) => void }> = ({ order, onClose, onSaved }) => {
  const { data: suppliers = [] } = useQuery({ queryKey: ['finance', 'suppliers'], queryFn: () => financeApi.getSuppliers() });
  const { data: categories = [] } = useQuery({ queryKey: ['finance', 'categories'], queryFn: () => financeApi.getCategories() });
  const { data: items } = useQuery({ queryKey: ['inventory', 'all-items'], queryFn: () => inventoryApi.getInventoryItems({ limit: 500 }), staleTime: 30_000 });
  const [supplierId, setSupplierId] = useState(order?.supplierId ?? '');
  const [categoryId, setCategoryId] = useState(order?.categoryId ?? '');
  const [subcategoryId, setSubcategoryId] = useState(order?.subcategoryId ?? '');
  const [orderDate, setOrderDate] = useState(order?.orderDate ?? localDate(0));
  const [expectedDate, setExpectedDate] = useState(order?.expectedDate ?? localDate(7));
  const [vatText, setVatText] = useState(bpToPercentText(order?.vatRateBp ?? DEFAULT_VAT_RATE_BP));
  const [notes, setNotes] = useState(order?.notes ?? '');
  const [lines, setLines] = useState<Line[]>(
    order ? order.lines.map((l) => ({ itemId: l.itemId, quantityText: String(l.quantity), unitPriceText: formatSantim(l.unitPrice), notes: l.notes ?? '' })) : [emptyLine()]
  );
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const category = categories.find((c) => c.id === categoryId);
  const itemById = useMemo(() => new Map((items?.items ?? []).map((i) => [i.id, i])), [items]);

  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const filled = lines.filter((l) => l.itemId);
  const vatRateBp = percentTextToBp(vatText);
  const priced = filled.map((l) => {
    const q = parseQty(l.quantityText);
    const p = l.unitPriceText.trim() ? parseETB(l.unitPriceText) : null;
    return q !== null && p !== null ? quantityTimesPrice(q, p) : null;
  });
  const subtotal = priced.every((p) => p !== null) && priced.length > 0 ? priced.reduce((s, p) => s + p!, 0) : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplierId) return setError(t('purchasing.form.chooseSupplier'));
    if (!categoryId || !subcategoryId) return setError(t('purchasing.form.chooseCategory'));
    if (filled.length === 0) return setError(t('purchasing.form.addItem'));
    if (filled.some((l) => parseQty(l.quantityText) === null)) return setError(t('recipes.editor.qtyInvalid'));
    if (filled.some((l) => parseETB(l.unitPriceText) === null)) return setError(t('purchasing.form.priceRequired'));
    if (vatRateBp === null) return setError(t('orders.form.vatInvalid'));
    const input = {
      supplierId,
      categoryId,
      subcategoryId,
      orderDate,
      expectedDate: expectedDate || (order ? null : undefined),
      vatRateBp,
      notes: notes.trim() || (order ? null : undefined),
      lines: filled.map((l) => ({ itemId: l.itemId, quantity: parseQty(l.quantityText)!, unitPrice: parseETB(l.unitPriceText)!, notes: l.notes.trim() || undefined }))
    };
    setSubmitting(true);
    setError('');
    try {
      onSaved(order ? await purchasingApi.updatePurchaseOrder(order.id, { ...input, version: order.version }) : await purchasingApi.createPurchaseOrder(input));
      onClose();
    } catch (err: any) {
      setError(err.statusCode === 409 ? t('orders.conflict') : err.message);
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={order ? t('quotes.form.editTitle', { ref: order.ref }) : t('purchasing.new')}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <div className="form-group">
          <label className="form-label" htmlFor="po-supplier">{t('common.supplier')}</label>
          <select id="po-supplier" className="form-select" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">{t('purchasing.form.supplierPick')}</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          {suppliers.length === 0 && <span className="form-hint">{t('purchasing.form.noSuppliers')}</span>}
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="po-category">{t('common.category')}</label>
            <select id="po-category" className="form-select" value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setSubcategoryId(''); }}>
              <option value="">{t('purchasing.form.categoryPick')}</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="po-subcategory">{t('common.subcategory')}</label>
            <select id="po-subcategory" className="form-select" value={subcategoryId} disabled={!category} onChange={(e) => setSubcategoryId(e.target.value)}>
              <option value="">{t('purchasing.form.subcategoryPick')}</option>
              {(category?.subcategories ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        </div>

        <div className="form-group">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
            <span className="form-label" style={{ margin: 0 }}>{t('purchasing.form.items')}</span>
            <button type="button" className="btn btn-ghost" style={{ fontSize: '0.75rem' }} onClick={() => setLines((ls) => [...ls, emptyLine()])}><Plus size={14} /> {t('quotes.form.addLine')}</button>
          </div>
          {lines.map((l, i) => {
            const unit = itemById.get(l.itemId)?.unitOfMeasure;
            return (
              <div key={i} className="line-editor">
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <select className="form-select" style={{ flex: '2 1 180px' }} aria-label={t('purchasing.form.itemLine', { line: i + 1 })} value={l.itemId} onChange={(e) => setLine(i, { itemId: e.target.value })}>
                    <option value="">{t('purchasing.form.itemPick')}</option>
                    {(items?.items ?? []).map((it) => <option key={it.id} value={it.id}>{it.name} ({it.unitOfMeasure})</option>)}
                  </select>
                  <input className="form-input" inputMode="decimal" style={{ flex: '1 1 80px' }} placeholder={unit ? t('purchasing.form.qtyUnit', { unit }) : t('common.qty')} aria-label={t('orders.form.qtyLine', { line: i + 1 })} value={l.quantityText} onChange={(e) => setLine(i, { quantityText: e.target.value })} />
                  <input className="form-input" inputMode="decimal" style={{ flex: '1 1 110px' }} placeholder={unit ? t('purchasing.form.pricePer', { unit }) : t('common.unitPrice')} aria-label={t('quotes.form.unitPriceLine', { line: i + 1 })} value={l.unitPriceText} onChange={(e) => setLine(i, { unitPriceText: e.target.value })} />
                  {lines.length > 1 && (
                    <button type="button" className="btn btn-danger" style={{ padding: '0.5rem' }} aria-label={t('production.run.removeLine', { line: i + 1 })} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
                  )}
                </div>
                <input className="form-input" style={{ marginTop: '0.5rem', fontSize: '0.8125rem' }} placeholder={t('purchasing.form.specPlaceholder')} aria-label={t('quotes.form.specLine', { line: i + 1 })} value={l.notes} onChange={(e) => setLine(i, { notes: e.target.value })} />
              </div>
            );
          })}
        </div>

        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="po-date">{t('purchasing.form.orderDate')}</label>
            <DateInput id="po-date" className="form-input" max={localDate(0)} value={orderDate} onChange={(v) => setOrderDate(v)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="po-expected">{t('purchasing.form.expected')}</label>
            <DateInput id="po-expected" className="form-input" min={orderDate} value={expectedDate} onChange={(v) => setExpectedDate(v)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="po-vat">{t('orders.form.vat')}</label>
            <input id="po-vat" className="form-input" inputMode="decimal" value={vatText} onChange={(e) => setVatText(e.target.value)} />
          </div>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="po-notes">{t('purchasing.form.notes')}</label>
          <textarea id="po-notes" className="form-input" rows={2} placeholder={t('purchasing.form.notesPlaceholder')} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>

        {subtotal !== null && vatRateBp !== null && (
          <dl className="pricing-summary">
            <dt>{t('pricing.subtotal')}</dt>
            <dd className="money">{formatETB(subtotal)}</dd>
            <dt>{t('pricing.vat', { rate: bpToPercentText(vatRateBp) })}</dt>
            <dd className="money">{formatETB(vatOf(subtotal, vatRateBp))}</dd>
            <dt>{t('pricing.total')}</dt>
            <dd className="money" style={{ fontWeight: 800 }}>{formatETB(subtotal + vatOf(subtotal, vatRateBp))}</dd>
          </dl>
        )}

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? t('common.saving') : order ? t('quotes.form.saveChanges') : t('quotes.form.saveDraft')}</button>
        </div>
      </form>
    </Modal>
  );
};
