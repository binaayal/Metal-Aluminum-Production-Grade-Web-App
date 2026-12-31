import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import * as ordersApi from '../../api/orders';
import { parseETB } from '../../api/money';
import { bpToPercentText, DEFAULT_DEPOSIT_PERCENT, DEFAULT_VAT_RATE_BP, documentTotals, percentTextToBp } from '../../api/pricing';
import { PricingSummary } from '../../components/common/PricingSummary';
import * as inventoryApi from '../../api/inventory';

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
    new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0]
  );
  const [lineItems, setLineItems] = useState<{ finishedGoodId: string; quantity: number; unitPriceText: string; specNotes: string }[]>([
    { finishedGoodId: '', quantity: 50, unitPriceText: '', specNotes: '' }
  ]);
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
      setError(err.message || 'Failed to create customer');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId) {
      setError('Please select a customer');
      return;
    }

    const validLineItems = lineItems.filter((li) => li.finishedGoodId && li.quantity > 0);
    if (validLineItems.length === 0) {
      setError('Please add at least one valid line item');
      return;
    }

    setSubmitting(true);
    setError('');

    try {
      const vatRateBp = percentTextToBp(vatText);
      const depositPercent = Number(depositText);
      if (vatRateBp === null) return setError('Enter the VAT rate as a percentage, e.g. 15 (or 0 if exempt).');
      if (!Number.isInteger(depositPercent) || depositPercent < 0 || depositPercent > 100) return setError('Enter a deposit between 0 and 100%.');
      if (validLineItems.some((li) => li.unitPriceText.trim() && parseETB(li.unitPriceText) === null)) {
        return setError('Enter unit prices as amounts, e.g. 1,250.00 (or leave empty to price later).');
      }
      await ordersApi.createOrder({
        customerId,
        lineItems: validLineItems.map(({ unitPriceText, ...li }) => ({
          ...li,
          unitPrice: unitPriceText.trim() ? parseETB(unitPriceText)! : undefined
        })),
        requestedDeliveryDate,
        vatRateBp,
        depositPercent
      });
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to create order');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Create Customer Order">
      {error && (
        <div style={{ padding: '0.75rem', backgroundColor: 'rgba(244,63,94,0.15)', color: '#f87171', borderRadius: 'var(--radius-md)', marginBottom: '1rem', fontSize: '0.8125rem' }}>
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit}>
        {/* Customer Selection & Quick Add */}
        <div className="form-group">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.375rem' }}>
            <label className="form-label">Customer Account</label>
            <button
              type="button"
              onClick={() => setIsCreatingCustomer(!isCreatingCustomer)}
              className="btn btn-ghost"
              style={{ fontSize: '0.75rem', padding: '0.1rem 0.4rem' }}
            >
              {isCreatingCustomer ? 'Cancel New Customer' : '+ Add New Customer'}
            </button>
          </div>

          {isCreatingCustomer ? (
            <div style={{ padding: '0.75rem', backgroundColor: 'rgba(30, 41, 59, 0.7)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', marginBottom: '0.5rem' }}>
              <div className="form-group">
                <input
                  type="text"
                  className="form-input"
                  placeholder="Customer Company Name"
                  value={newCustName}
                  onChange={(e) => setNewCustName(e.target.value)}
                />
              </div>
              <div className="form-group">
                <input
                  type="text"
                  className="form-input"
                  placeholder="Contact Email / Phone"
                  value={newCustContact}
                  onChange={(e) => setNewCustContact(e.target.value)}
                />
              </div>
              <button type="button" onClick={handleCreateCustomerSubmit} className="btn btn-secondary" style={{ fontSize: '0.75rem' }}>
                Save & Select Customer
              </button>
            </div>
          ) : (
            <select className="form-select" value={customerId} onChange={(e) => setCustomerId(e.target.value)} required>
              <option value="">-- Select Customer --</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}{c.contactInfo ? ` (${c.contactInfo})` : ''}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="form-group">
          <label className="form-label">Requested Delivery Date</label>
          <input
            type="date"
            required
            className="form-input"
            value={requestedDeliveryDate}
            onChange={(e) => setRequestedDeliveryDate(e.target.value)}
          />
        </div>

        {/* Order Line Items */}
        <div style={{ marginTop: '1.5rem', marginBottom: '1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
            <label className="form-label">Order Line Items (Finished Goods)</label>
            <button type="button" onClick={handleAddLineItem} className="btn btn-ghost" style={{ fontSize: '0.75rem', padding: '0.25rem 0.5rem', gap: '0.25rem' }}>
              <Plus size={14} /> Add Line Item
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
                  <option value="">-- Select Finished Product --</option>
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
                  placeholder="Qty"
                  aria-label={`Quantity, line ${idx + 1}`}
                  value={li.quantity}
                  onChange={(e) => handleLineItemChange(idx, 'quantity', parseInt(e.target.value) || 0)}
                />

                <input
                  className="form-input"
                  inputMode="decimal"
                  style={{ flex: 1.3 }}
                  placeholder="Unit price"
                  aria-label={`Unit price excl. VAT, line ${idx + 1}`}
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
                placeholder="Spec notes (e.g., Anodized silver finish, Class A rating)"
                value={li.specNotes}
                onChange={(e) => handleLineItemChange(idx, 'specNotes', e.target.value)}
              />
            </div>
          ))}

          <div className="form-row" style={{ marginTop: '0.5rem' }}>
            <div className="form-group">
              <label className="form-label" htmlFor="order-vat">VAT %</label>
              <input id="order-vat" className="form-input" inputMode="decimal" value={vatText} onChange={(e) => setVatText(e.target.value)} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="order-deposit">Deposit before production %</label>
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
            Unit prices exclude VAT. Prices can be added later on the order. Creating an order does not reserve inventory.
          </span>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.5rem' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? 'Creating Order...' : 'Create Order'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
