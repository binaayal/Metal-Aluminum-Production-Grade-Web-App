import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { PricingSummary } from '../../components/common/PricingSummary';
import { formatSantim, parseETB } from '../../api/money';
import { bpToPercentText, DEFAULT_DEPOSIT_PERCENT, DEFAULT_VAT_RATE_BP, documentTotals, percentTextToBp } from '../../api/pricing';
import { localDate } from '../../api/dates';
import * as ordersApi from '../../api/orders';
import * as inventoryApi from '../../api/inventory';
import * as quotesApi from '../../api/quotes';
import type { Quote } from '../../api/quotes';

type Line = { finishedGoodId: string; quantity: number; unitPriceText: string; specNotes: string };

const emptyLine = (): Line => ({ finishedGoodId: '', quantity: 1, unitPriceText: '', specNotes: '' });

// Create a quote, or edit a draft (sent quotes are fixed: they are what the customer saw)
export const QuoteFormModal: React.FC<{ quote?: Quote; onClose: () => void; onSaved: (q: Quote) => void }> = ({ quote, onClose, onSaved }) => {
  const queryClient = useQueryClient();
  const [customerId, setCustomerId] = useState(quote?.customerId ?? '');
  const [newCustomer, setNewCustomer] = useState<{ name: string; contact: string } | null>(null);
  const [lines, setLines] = useState<Line[]>(
    quote ? quote.lines.map((l) => ({ finishedGoodId: l.finishedGoodId, quantity: l.quantity, unitPriceText: formatSantim(l.unitPrice), specNotes: l.specNotes ?? '' })) : [emptyLine()]
  );
  const [validUntil, setValidUntil] = useState(quote?.validUntil ?? localDate(14));
  const [vatText, setVatText] = useState(bpToPercentText(quote?.vatRateBp ?? DEFAULT_VAT_RATE_BP));
  const [depositText, setDepositText] = useState(String(quote?.depositPercent ?? DEFAULT_DEPOSIT_PERCENT));
  const [notes, setNotes] = useState(quote?.notes ?? '');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const { data: customers = [] } = useQuery({ queryKey: ['customers'], queryFn: () => ordersApi.getCustomers(), staleTime: 30_000 });
  const { data: goods } = useQuery({
    queryKey: ['inventory', 'finished-goods'],
    queryFn: () => inventoryApi.getInventoryItems({ type: 'finished_good' }),
    staleTime: 30_000
  });

  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const filled = lines.filter((l) => l.finishedGoodId);
  const vatRateBp = percentTextToBp(vatText);
  const depositPercent = Number(depositText);

  const addCustomer = async () => {
    if (!newCustomer?.name.trim()) return;
    try {
      const created = await ordersApi.createCustomer({ name: newCustomer.name.trim(), contactInfo: newCustomer.contact.trim() });
      await queryClient.invalidateQueries({ queryKey: ['customers'] });
      setCustomerId(created.id);
      setNewCustomer(null);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId) return setError('Choose the customer.');
    if (filled.length === 0) return setError('Add at least one product.');
    if (filled.some((l) => l.quantity < 1)) return setError('Every quantity must be at least 1.');
    if (filled.some((l) => parseETB(l.unitPriceText) === null)) return setError('Every line needs a unit price, e.g. 1,250.00 (excluding VAT).');
    if (vatRateBp === null) return setError('Enter the VAT rate as a percentage, e.g. 15 (or 0 if exempt).');
    if (!Number.isInteger(depositPercent) || depositPercent < 0 || depositPercent > 100) return setError('Enter a deposit between 0 and 100%.');
    const input = {
      customerId,
      validUntil,
      vatRateBp,
      depositPercent,
      notes: notes.trim() || (quote ? null : undefined),
      lines: filled.map((l) => ({ finishedGoodId: l.finishedGoodId, quantity: l.quantity, unitPrice: parseETB(l.unitPriceText)!, specNotes: l.specNotes.trim() || undefined }))
    };
    setSubmitting(true);
    setError('');
    try {
      onSaved(quote ? await quotesApi.updateQuote(quote.id, { ...input, version: quote.version }) : await quotesApi.createQuote(input));
      onClose();
    } catch (err: any) {
      setError(err.statusCode === 409 ? 'Someone else changed this quote. Close and reopen it to see the latest version.' : err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={quote ? `Edit ${quote.ref}` : 'New quote'}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <div className="form-group">
          <label className="form-label" htmlFor="quote-customer">Customer</label>
          {newCustomer ? (
            <div style={{ display: 'grid', gap: '0.5rem' }}>
              <input className="form-input" aria-label="New customer name" placeholder="Customer name" value={newCustomer.name} onChange={(e) => setNewCustomer({ ...newCustomer, name: e.target.value })} />
              <input className="form-input" aria-label="New customer contact" placeholder="Phone or email" value={newCustomer.contact} onChange={(e) => setNewCustomer({ ...newCustomer, contact: e.target.value })} />
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={addCustomer}>Save customer</button>
                <button type="button" className="btn btn-ghost" onClick={() => setNewCustomer(null)}>Cancel</button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <select id="quote-customer" className="form-select" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                <option value="">-- Choose customer --</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}{c.contactInfo ? ` (${c.contactInfo})` : ''}</option>
                ))}
              </select>
              <button type="button" className="btn btn-ghost" onClick={() => setNewCustomer({ name: '', contact: '' })}><Plus size={14} /> New</button>
            </div>
          )}
        </div>

        <div className="form-group">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
            <span className="form-label" style={{ margin: 0 }}>Products (prices excluding VAT)</span>
            <button type="button" className="btn btn-ghost" style={{ fontSize: '0.75rem' }} onClick={() => setLines((ls) => [...ls, emptyLine()])}><Plus size={14} /> Add line</button>
          </div>
          {lines.map((l, i) => (
            <div key={i} className="line-editor">
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <select className="form-select" style={{ flex: '2 1 180px' }} aria-label={`Product, line ${i + 1}`} value={l.finishedGoodId} onChange={(e) => setLine(i, { finishedGoodId: e.target.value })}>
                  <option value="">-- Product --</option>
                  {(goods?.items ?? []).map((g) => (
                    <option key={g.id} value={g.id}>{g.name} ({g.unitOfMeasure})</option>
                  ))}
                </select>
                <input className="form-input" type="number" min="1" style={{ flex: '1 1 70px' }} aria-label={`Quantity, line ${i + 1}`} value={l.quantity} onChange={(e) => setLine(i, { quantity: parseInt(e.target.value) || 0 })} />
                <input className="form-input" inputMode="decimal" style={{ flex: '1 1 110px' }} placeholder="Unit price" aria-label={`Unit price, line ${i + 1}`} value={l.unitPriceText} onChange={(e) => setLine(i, { unitPriceText: e.target.value })} />
                {lines.length > 1 && (
                  <button type="button" className="btn btn-danger" style={{ padding: '0.5rem' }} aria-label={`Remove line ${i + 1}`} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
                )}
              </div>
              <input className="form-input" style={{ marginTop: '0.5rem', fontSize: '0.8125rem' }} placeholder="Specification (size, finish, colour…)" aria-label={`Specification, line ${i + 1}`} value={l.specNotes} onChange={(e) => setLine(i, { specNotes: e.target.value })} />
            </div>
          ))}
        </div>

        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="quote-valid">Valid until</label>
            <input id="quote-valid" type="date" className="form-input" min={localDate(0)} value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="quote-vat">VAT %</label>
            <input id="quote-vat" className="form-input" inputMode="decimal" value={vatText} onChange={(e) => setVatText(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="quote-deposit">Deposit %</label>
            <input id="quote-deposit" className="form-input" inputMode="numeric" value={depositText} onChange={(e) => setDepositText(e.target.value)} />
          </div>
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="quote-notes">Notes for the customer (optional)</label>
          <textarea id="quote-notes" className="form-input" rows={2} placeholder="e.g. Installation not included. Delivery within Addis Ababa." value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>

        <PricingSummary
          totals={documentTotals(
            filled.map((l) => ({ quantity: l.quantity, unitPrice: parseETB(l.unitPriceText) })),
            vatRateBp ?? 0,
            Number.isInteger(depositPercent) ? depositPercent : 0
          )}
        />

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? 'Saving…' : quote ? 'Save changes' : 'Save draft'}</button>
        </div>
      </form>
    </Modal>
  );
};
