import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { DateInput } from '../../components/common/DateInput';
import { localDate } from '../../api/dates';
import * as ordersApi from '../../api/orders';
import { parseETB } from '../../api/money';
import { bpToPercentText, DEFAULT_DEPOSIT_PERCENT, DEFAULT_VAT_RATE_BP, documentTotals, percentTextToBp } from '../../api/pricing';
import { PricingSummary } from '../../components/common/PricingSummary';
import * as inventoryApi from '../../api/inventory';
import { t } from '../../i18n';
import { ORDER_SOURCES, type OrderSource } from '../../types/domain';
import { ORDER_SOURCE_NAMES } from '../../i18n/labels';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export const OrderFormModal: React.FC<Props> = ({ isOpen, onClose, onSuccess }) => {
  const queryClient = useQueryClient();
  const [customerId, setCustomerId] = useState<string>('');
  const [vatText, setVatText] = useState(bpToPercentText(DEFAULT_VAT_RATE_BP));
  const [depositText, setDepositText] = useState(String(DEFAULT_DEPOSIT_PERCENT));
  const [requestedDeliveryDate, setRequestedDeliveryDate] = useState<string>(
    localDate(14)
  );
  const [lineItems, setLineItems] = useState<{ finishedGoodId: string; quantity: number; unitPriceText: string; specNotes: string }[]>([
    { finishedGoodId: '', quantity: 50, unitPriceText: '', specNotes: '' }
  ]);
  const [source, setSource] = useState<OrderSource | ''>('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Quick Customer Creation mode
  const [isCreatingCustomer, setIsCreatingCustomer] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustContact, setNewCustContact] = useState('');

  const { data: customers = [], refetch: refetchCustomers } = useQuery({
    queryKey: ['customers'],
    queryFn: () => ordersApi.getCustomers(),
    staleTime: 30_000 // 30 seconds — fresh data for customer dropdown
  });

  const { data: finishedGoodsData } = useQuery({
    queryKey: ['inventory', 'finished-goods'],
    queryFn: () => inventoryApi.getInventoryItems({ type: 'finished_good' }),
    staleTime: 30_000
  });

  const finishedGoods = finishedGoodsData?.items || [];

  const handleAddLineItem = () => {
    setLineItems([...lineItems, { finishedGoodId: '', quantity: 10, unitPriceText: '', specNotes: '' }]);
  };

  const handleRemoveLineItem = (index: number) => {
    setLineItems(lineItems.filter((_, i) => i !== index));
  };

  const handleLineItemChange = (index: number, field: string, value: any) => {
    const updated = [...lineItems];
    updated[index] = { ...updated[index], [field]: value };
    setLineItems(updated);
  };

  const handleCreateCustomerSubmit = async () => {
    if (!newCustName) return;
    try {
      const created = await ordersApi.createCustomer({ name: newCustName, contactInfo: newCustContact });
      await queryClient.invalidateQueries({ queryKey: ['customers'] });
      setCustomerId(created.id);
      setIsCreatingCustomer(false);
      setNewCustName('');
      setNewCustContact('');
    } catch (err: any) {
      setError(err.message || t('orders.form.customerFailed'));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId) {
      setError(t('orders.form.selectCustomer'));
      return;
    }

    const validLineItems = lineItems.filter((li) => li.finishedGoodId && li.quantity > 0);
    if (validLineItems.length === 0) {
      setError(t('orders.form.addLine'));
      return;
    }

    setSubmitting(true);
    setError('');

    try {
      const vatRateBp = percentTextToBp(vatText);
      const depositPercent = Number(depositText);
      if (vatRateBp === null) return setError(t('orders.form.vatInvalid'));
      if (!Number.isInteger(depositPercent) || depositPercent < 0 || depositPercent > 100) return setError(t('orders.form.depositInvalid'));
      if (validLineItems.some((li) => li.unitPriceText.trim() && parseETB(li.unitPriceText) === null)) {
        return setError(t('orders.form.priceInvalid'));
      }
      await ordersApi.createOrder({
        customerId,
        lineItems: validLineItems.map(({ unitPriceText, ...li }) => ({
          ...li,
          unitPrice: unitPriceText.trim() ? parseETB(unitPriceText)! : undefined
        })),
        requestedDeliveryDate,
        vatRateBp,
        depositPercent,
        source: source || undefined
      });
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err.message || t('orders.form.failed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('orders.form.title')}>
      {error && (
        <div style={{ padding: '0.75rem', backgroundColor: 'rgba(244,63,94,0.15)', color: '#f87171', borderRadius: 'var(--radius-md)', marginBottom: '1rem', fontSize: '0.8125rem' }}>
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit}>
        {/* Customer Selection & Quick Add */}
        <div className="form-group">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.375rem' }}>
            <label className="form-label">{t('orders.form.customer')}</label>
            <button
              type="button"
              onClick={() => setIsCreatingCustomer(!isCreatingCustomer)}
              className="btn btn-ghost"
              style={{ fontSize: '0.75rem', padding: '0.1rem 0.4rem' }}
            >
              {isCreatingCustomer ? t('orders.form.cancelNewCustomer') : t('orders.form.addCustomer')}
            </button>
          </div>

          {isCreatingCustomer ? (
            <div style={{ padding: '0.75rem', backgroundColor: 'rgba(30, 41, 59, 0.7)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', marginBottom: '0.5rem' }}>
              <div className="form-group">
                <input
                  type="text"
                  className="form-input"
                  placeholder={t('orders.form.customerName')}
                  value={newCustName}
                  onChange={(e) => setNewCustName(e.target.value)}
                />
              </div>
              <div className="form-group">
                <input
                  type="text"
                  className="form-input"
                  placeholder={t('orders.form.customerContact')}
                  value={newCustContact}
                  onChange={(e) => setNewCustContact(e.target.value)}
                />
              </div>
              <button type="button" onClick={handleCreateCustomerSubmit} className="btn btn-secondary" style={{ fontSize: '0.75rem' }}>
                {t('orders.form.saveCustomer')}
              </button>
            </div>
          ) : (
            <select className="form-select" value={customerId} onChange={(e) => setCustomerId(e.target.value)} required>
              <option value="">{t('orders.form.customerPick')}</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}{c.contactInfo ? ` (${c.contactInfo})` : ''}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="order-requested-date">{t('orders.form.requestedDate')}</label>
          <DateInput id="order-requested-date" required value={requestedDeliveryDate} onChange={setRequestedDeliveryDate} />
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="order-source">{t('orders.source')}</label>
          <select id="order-source" className="form-select" value={source} onChange={(e) => setSource(e.target.value as OrderSource | '')}>
            <option value="">{t('orders.sourceUnknown')}</option>
            {ORDER_SOURCES.map((s) => (
              <option key={s} value={s}>{ORDER_SOURCE_NAMES[s]}</option>
            ))}
          </select>
        </div>

        {/* Order Line Items */}
        <div style={{ marginTop: '1.5rem', marginBottom: '1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
            <label className="form-label">{t('orders.form.lines')}</label>
            <button type="button" onClick={handleAddLineItem} className="btn btn-ghost" style={{ fontSize: '0.75rem', padding: '0.25rem 0.5rem', gap: '0.25rem' }}>
              <Plus size={14} /> {t('orders.form.addLineButton')}
            </button>
          </div>

          {lineItems.map((li, idx) => (
            <div key={idx} style={{ backgroundColor: 'rgba(15, 23, 42, 0.5)', padding: '0.75rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)', marginBottom: '0.75rem' }}>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                <select
                  className="form-select"
                  style={{ flex: 2 }}
                  value={li.finishedGoodId}
                  onChange={(e) => handleLineItemChange(idx, 'finishedGoodId', e.target.value)}
                >
                  <option value="">{t('orders.form.productPick')}</option>
                  {finishedGoods.map((fg) => (
                    <option key={fg.id} value={fg.id}>
                      {fg.name} ({fg.unitOfMeasure})
                    </option>
                  ))}
                </select>

                <input
                  type="number"
                  min="1"
                  className="form-input"
                  style={{ flex: 1 }}
                  placeholder={t('common.qty')}
                  aria-label={t('orders.form.qtyLine', { line: idx + 1 })}
                  value={li.quantity}
                  onChange={(e) => handleLineItemChange(idx, 'quantity', parseInt(e.target.value) || 0)}
                />

                <input
                  className="form-input"
                  inputMode="decimal"
                  style={{ flex: 1.3 }}
                  placeholder={t('common.unitPrice')}
                  aria-label={t('orders.form.unitPriceLine', { line: idx + 1 })}
                  value={li.unitPriceText}
                  onChange={(e) => handleLineItemChange(idx, 'unitPriceText', e.target.value)}
                />

                {lineItems.length > 1 && (
                  <button type="button" onClick={() => handleRemoveLineItem(idx)} className="btn btn-danger" style={{ padding: '0.5rem' }}>
                    <Trash2 size={14} />
                  </button>
                )}
              </div>

              <input
                type="text"
                className="form-input"
                style={{ marginTop: '0.5rem', fontSize: '0.8125rem' }}
                placeholder={t('orders.form.specPlaceholder')}
                value={li.specNotes}
                onChange={(e) => handleLineItemChange(idx, 'specNotes', e.target.value)}
              />
            </div>
          ))}

          <div className="form-row" style={{ marginTop: '0.5rem' }}>
            <div className="form-group">
              <label className="form-label" htmlFor="order-vat">{t('orders.form.vat')}</label>
              <input id="order-vat" className="form-input" inputMode="decimal" value={vatText} onChange={(e) => setVatText(e.target.value)} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="order-deposit">{t('orders.form.deposit')}</label>
              <input id="order-deposit" className="form-input" inputMode="numeric" value={depositText} onChange={(e) => setDepositText(e.target.value)} />
            </div>
          </div>
          <PricingSummary
            totals={documentTotals(
              lineItems.filter((li) => li.finishedGoodId).map((li) => ({ quantity: li.quantity, unitPrice: li.unitPriceText.trim() ? parseETB(li.unitPriceText) : null })),
              percentTextToBp(vatText) ?? 0,
              Number(depositText) || 0
            )}
          />
          <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
            {t('orders.form.hint')}
          </span>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.5rem' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? t('orders.form.creating') : t('orders.form.submit')}
          </button>
        </div>
      </form>
    </Modal>
  );
};
