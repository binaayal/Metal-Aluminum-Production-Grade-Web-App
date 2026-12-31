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
    if (!supplierId) return setError('Choose the supplier.');
    if (!categoryId || !subcategoryId) return setError('Choose what this purchase is for (category and subcategory).');
    if (filled.length === 0) return setError('Add at least one item.');
    if (filled.some((l) => parseQty(l.quantityText) === null)) return setError('Every quantity must be more than zero, with at most 4 decimals.');
    if (filled.some((l) => parseETB(l.unitPriceText) === null)) return setError('Every line needs a unit price excluding VAT, e.g. 1,250.00.');
    if (vatRateBp === null) return setError('Enter the VAT rate as a percentage, e.g. 15 (or 0 if exempt).');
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
      setError(err.statusCode === 409 ? 'Someone else changed this order. Close and reopen it to see the latest version.' : err.message);
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={order ? `Edit ${order.ref}` : 'New purchase order'}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <div className="form-group">
          <label className="form-label" htmlFor="po-supplier">Supplier</label>
          <select id="po-supplier" className="form-select" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">-- Choose supplier --</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          {suppliers.length === 0 && <span className="form-hint">Add suppliers under Bills &amp; Suppliers first.</span>}
        </div>
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="po-category">Category</label>
            <select id="po-category" className="form-select" value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setSubcategoryId(''); }}>
              <option value="">-- Category --</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="po-subcategory">Subcategory</label>
            <select id="po-subcategory" className="form-select" value={subcategoryId} disabled={!category} onChange={(e) => setSubcategoryId(e.target.value)}>
              <option value="">-- Subcategory --</option>
              {(category?.subcategories ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        </div>

        <div className="form-group">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
            <span className="form-label" style={{ margin: 0 }}>Items (prices excluding VAT)</span>
            <button type="button" className="btn btn-ghost" style={{ fontSize: '0.75rem' }} onClick={() => setLines((ls) => [...ls, emptyLine()])}><Plus size={14} /> Add line</button>
          </div>
          {lines.map((l, i) => {
            const unit = itemById.get(l.itemId)?.unitOfMeasure;
            return (
              <div key={i} className="line-editor">
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <select className="form-select" style={{ flex: '2 1 180px' }} aria-label={`Item, line ${i + 1}`} value={l.itemId} onChange={(e) => setLine(i, { itemId: e.target.value })}>
                    <option value="">-- Item --</option>
                    {(items?.items ?? []).map((it) => <option key={it.id} value={it.id}>{it.name} ({it.unitOfMeasure})</option>)}
                  </select>
                  <input className="form-input" inputMode="decimal" style={{ flex: '1 1 80px' }} placeholder={unit ? `Qty (${unit})` : 'Qty'} aria-label={`Quantity, line ${i + 1}`} value={l.quantityText} onChange={(e) => setLine(i, { quantityText: e.target.value })} />
                  <input className="form-input" inputMode="decimal" style={{ flex: '1 1 110px' }} placeholder={unit ? `Price per ${unit}` : 'Unit price'} aria-label={`Unit price, line ${i + 1}`} value={l.unitPriceText} onChange={(e) => setLine(i, { unitPriceText: e.target.value })} />
                  {lines.length > 1 && (
                    <button type="button" className="btn btn-danger" style={{ padding: '0.5rem' }} aria-label={`Remove line ${i + 1}`} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
                  )}
                </div>
                <input className="form-input" style={{ marginTop: '0.5rem', fontSize: '0.8125rem' }} placeholder="Specification (thickness, grade, colour…)" aria-label={`Specification, line ${i + 1}`} value={l.notes} onChange={(e) => setLine(i, { notes: e.target.value })} />
              </div>
            );
          })}
        </div>

        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="po-date">Order date</label>
            <input id="po-date" type="date" className="form-input" max={localDate(0)} value={orderDate} onChange={(e) => setOrderDate(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="po-expected">Expected delivery</label>
            <input id="po-expected" type="date" className="form-input" min={orderDate} value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="po-vat">VAT %</label>
            <input id="po-vat" className="form-input" inputMode="decimal" value={vatText} onChange={(e) => setVatText(e.target.value)} />
          </div>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="po-notes">Notes for the supplier (optional)</label>
          <textarea id="po-notes" className="form-input" rows={2} placeholder="e.g. Deliver to the back gate, mornings only." value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>

        {subtotal !== null && vatRateBp !== null && (
          <dl className="pricing-summary">
            <dt>Subtotal (excl. VAT)</dt>
            <dd className="money">{formatETB(subtotal)}</dd>
            <dt>VAT {bpToPercentText(vatRateBp)}%</dt>
            <dd className="money">{formatETB(vatOf(subtotal, vatRateBp))}</dd>
            <dt>Total (incl. VAT)</dt>
            <dd className="money" style={{ fontWeight: 800 }}>{formatETB(subtotal + vatOf(subtotal, vatRateBp))}</dd>
          </dl>
        )}

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? 'Saving…' : order ? 'Save changes' : 'Save draft'}</button>
        </div>
      </form>
    </Modal>
  );
};
