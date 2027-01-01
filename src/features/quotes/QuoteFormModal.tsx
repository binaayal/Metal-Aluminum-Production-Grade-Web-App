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
import { t } from '../../i18n';
import { DateInput } from '../../components/common/DateInput';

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
    if (!customerId) return setError(t('quotes.form.chooseCustomer'));
    if (filled.length === 0) return setError(t('quotes.form.addProduct'));
    if (filled.some((l) => l.quantity < 1)) return setError(t('quotes.form.qtyMin'));
    if (filled.some((l) => parseETB(l.unitPriceText) === null)) return setError(t('quotes.form.priceRequired'));
    if (vatRateBp === null) return setError(t('orders.form.vatInvalid'));
    if (!Number.isInteger(depositPercent) || depositPercent < 0 || depositPercent > 100) return setError(t('orders.form.depositInvalid'));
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
      setError(err.statusCode === 409 ? t('quotes.form.conflict') : err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={quote ? t('quotes.form.editTitle', { ref: quote.ref }) : t('quotes.new')}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={submit}>
        <div className="form-group">
          <label className="form-label" htmlFor="quote-customer">{t('common.customer')}</label>
          {newCustomer ? (
            <div style={{ display: 'grid', gap: '0.5rem' }}>
              <input className="form-input" aria-label={t('quotes.form.newCustomerName')} placeholder={t('quotes.form.customerName')} value={newCustomer.name} onChange={(e) => setNewCustomer({ ...newCustomer, name: e.target.value })} />
              <input className="form-input" aria-label={t('quotes.form.newCustomerContact')} placeholder={t('quotes.form.phoneEmail')} value={newCustomer.contact} onChange={(e) => setNewCustomer({ ...newCustomer, contact: e.target.value })} />
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={addCustomer}>{t('quotes.form.saveCustomer')}</button>
                <button type="button" className="btn btn-ghost" onClick={() => setNewCustomer(null)}>{t('common.cancel')}</button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <select id="quote-customer" className="form-select" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                <option value="">{t('quotes.form.customerPick')}</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}{c.contactInfo ? ` (${c.contactInfo})` : ''}</option>
                ))}
              </select>
              <button type="button" className="btn btn-ghost" onClick={() => setNewCustomer({ name: '', contact: '' })}><Plus size={14} /> {t('quotes.form.newButton')}</button>
            </div>
          )}
        </div>

        <div className="form-group">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
            <span className="form-label" style={{ margin: 0 }}>{t('quotes.form.products')}</span>
            <button type="button" className="btn btn-ghost" style={{ fontSize: '0.75rem' }} onClick={() => setLines((ls) => [...ls, emptyLine()])}><Plus size={14} /> {t('quotes.form.addLine')}</button>
          </div>
          {lines.map((l, i) => (
            <div key={i} className="line-editor">
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <select className="form-select" style={{ flex: '2 1 180px' }} aria-label={t('quotes.form.productLine', { line: i + 1 })} value={l.finishedGoodId} onChange={(e) => setLine(i, { finishedGoodId: e.target.value })}>
                  <option value="">{t('quotes.form.productPick')}</option>
                  {(goods?.items ?? []).map((g) => (
                    <option key={g.id} value={g.id}>{g.name} ({g.unitOfMeasure})</option>
                  ))}
                </select>
                <input className="form-input" type="number" min="1" style={{ flex: '1 1 70px' }} aria-label={t('orders.form.qtyLine', { line: i + 1 })} value={l.quantity} onChange={(e) => setLine(i, { quantity: parseInt(e.target.value) || 0 })} />
                <input className="form-input" inputMode="decimal" style={{ flex: '1 1 110px' }} placeholder={t('common.unitPrice')} aria-label={t('quotes.form.unitPriceLine', { line: i + 1 })} value={l.unitPriceText} onChange={(e) => setLine(i, { unitPriceText: e.target.value })} />
                {lines.length > 1 && (
                  <button type="button" className="btn btn-danger" style={{ padding: '0.5rem' }} aria-label={t('production.run.removeLine', { line: i + 1 })} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
                )}
              </div>
              <input className="form-input" style={{ marginTop: '0.5rem', fontSize: '0.8125rem' }} placeholder={t('quotes.form.specPlaceholder')} aria-label={t('quotes.form.specLine', { line: i + 1 })} value={l.specNotes} onChange={(e) => setLine(i, { specNotes: e.target.value })} />
            </div>
          ))}
        </div>

        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="quote-valid">{t('quotes.col.validUntil')}</label>
            <DateInput id="quote-valid" className="form-input" min={localDate(0)} value={validUntil} onChange={(v) => setValidUntil(v)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="quote-vat">{t('orders.form.vat')}</label>
            <input id="quote-vat" className="form-input" inputMode="decimal" value={vatText} onChange={(e) => setVatText(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="quote-deposit">{t('quotes.form.deposit')}</label>
            <input id="quote-deposit" className="form-input" inputMode="numeric" value={depositText} onChange={(e) => setDepositText(e.target.value)} />
          </div>
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="quote-notes">{t('quotes.form.notes')}</label>
          <textarea id="quote-notes" className="form-input" rows={2} placeholder={t('quotes.form.notesPlaceholder')} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>

        <PricingSummary
          totals={documentTotals(
            filled.map((l) => ({ quantity: l.quantity, unitPrice: parseETB(l.unitPriceText) })),
            vatRateBp ?? 0,
            Number.isInteger(depositPercent) ? depositPercent : 0
          )}
        />

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? t('common.saving') : quote ? t('quotes.form.saveChanges') : t('quotes.form.saveDraft')}</button>
        </div>
      </form>
    </Modal>
  );
};
