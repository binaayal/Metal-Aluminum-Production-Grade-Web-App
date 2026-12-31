import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle, Clock, Hammer, ShoppingBag, Truck } from 'lucide-react';
import * as ordersApi from '../../api/orders';
import { formatETB, formatSantim, parseETB } from '../../api/money';
import { bpToPercentText, documentTotals, percentTextToBp } from '../../api/pricing';
import { PricingSummary } from '../../components/common/PricingSummary';
import { Modal } from '../../components/common/Modal';
import { OrderPayments } from './OrderPayments';
import { OrderStockPanel } from './OrderStockPanel';
import { OrderMarginPanel } from '../costing/CostPanels';
import { DeliveryModal } from './DeliveryModal';
import * as productionApi from '../../api/production';
import { invalidateAfter } from '../../api/invalidation';
import { useAuth } from '../../context/AuthContext';
import { StatusBadge } from '../../components/common/Badge';
import { ToastMessage } from '../../components/common/Toast';
import { Order, OrderStatus } from '../../types/domain';
import { StatusTimeline } from '../../components/common/StatusTimeline';

// Owner edits line prices (excl. VAT), the VAT rate and the deposit percentage
const EditPricingModal: React.FC<{ order: Order; onClose: () => void; onDone: () => void }> = ({ order, onClose, onDone }) => {
  const [prices, setPrices] = useState<Record<string, string>>(
    Object.fromEntries(order.lineItems.map((l) => [l.id, l.unitPrice == null ? '' : formatSantim(l.unitPrice)]))
  );
  const [vatText, setVatText] = useState(bpToPercentText(order.pricing?.vatRateBp ?? 0));
  const [depositText, setDepositText] = useState(String(order.pricing?.depositPercent ?? 0));
  const [error, setError] = useState('');
  const parsed = order.lineItems.map((l) => ({ id: l.id, quantity: l.quantity, unitPrice: prices[l.id]?.trim() ? parseETB(prices[l.id]) : null }));
  const vatRateBp = percentTextToBp(vatText);
  const depositPercent = Number(depositText);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (order.lineItems.some((l) => prices[l.id]?.trim() && parseETB(prices[l.id]) === null)) return setError('Enter unit prices as amounts, e.g. 1,250.00.');
    if (vatRateBp === null) return setError('Enter the VAT rate as a percentage, e.g. 15.');
    if (!Number.isInteger(depositPercent) || depositPercent < 0 || depositPercent > 100) return setError('Enter a deposit between 0 and 100%.');
    try {
      await ordersApi.updateOrderPricing(order.id, {
        version: order.version,
        vatRateBp,
        depositPercent,
        lines: parsed.map(({ id, unitPrice }) => ({ id, unitPrice }))
      });
      onDone();
      onClose();
    } catch (err: any) {
      setError(err.statusCode === 409 ? 'Someone else changed this order. Close and reopen to see the latest version.' : err.message);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title="Prices, VAT and deposit">
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={save}>
        {order.lineItems.map((l, i) => (
          <div className="form-group" key={l.id}>
            <label className="form-label" htmlFor={`price-${l.id}`}>
              {i + 1}. {l.finishedGoodName} × {l.quantity} — unit price excl. VAT (ETB)
            </label>
            <input id={`price-${l.id}`} className="form-input" inputMode="decimal" value={prices[l.id] ?? ''} onChange={(e) => setPrices((p) => ({ ...p, [l.id]: e.target.value }))} />
          </div>
        ))}
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="pricing-vat">VAT %</label>
            <input id="pricing-vat" className="form-input" inputMode="decimal" value={vatText} onChange={(e) => setVatText(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="pricing-deposit">Deposit before production %</label>
            <input id="pricing-deposit" className="form-input" inputMode="numeric" value={depositText} onChange={(e) => setDepositText(e.target.value)} />
          </div>
        </div>
        <PricingSummary totals={documentTotals(parsed, vatRateBp ?? 0, depositPercent || 0)} />
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary">Save prices</button>
        </div>
      </form>
    </Modal>
  );
};

export const OrderDetail: React.FC = () => {
  const { orderId } = useParams<{ orderId: string }>();
  const navigate = useNavigate();
  const { isOwner } = useAuth();
  const { setToast } = useOutletContext<{ setToast: (t: ToastMessage) => void }>();

  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [editingPrice, setEditingPrice] = useState(false);
  const [editingPricing, setEditingPricing] = useState(false);
  const [delivering, setDelivering] = useState(false);
  const [priceText, setPriceText] = useState('');
  const queryClient = useQueryClient();

  const { data: order, isLoading } = useQuery({
    queryKey: ['order', orderId],
    queryFn: () => ordersApi.getOrder(orderId || ''),
    enabled: !!orderId,
    staleTime: 30_000,
    refetchOnWindowFocus: false
  });

  const { data: jobsData, isLoading: jobsLoading } = useQuery({
    queryKey: ['jobs', 'by-order', orderId],
    queryFn: () => productionApi.getJobs({ orderId }),
    enabled: !!orderId,
    staleTime: 30_000,
    refetchOnWindowFocus: false
  });
  const linkedJobs = jobsData?.items || [];

  const savePrice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    const price = priceText.trim() ? parseETB(priceText) : null;
    if (price === 0 || (priceText.trim() && price === null)) {
      setToast({ id: Date.now().toString(), type: 'error', title: 'Invalid price', message: 'Enter an amount like 45,000.00, or leave it empty to clear it.' });
      return;
    }
    try {
      await ordersApi.updateOrder(order.id, { price, version: order.version });
      setEditingPrice(false);
      invalidateAfter(queryClient, 'order');
      invalidateAfter(queryClient, 'finance');
    } catch (err: any) {
      setToast({ id: Date.now().toString(), type: 'error', title: 'Price not saved', message: err.message });
      if (err.statusCode === 409) invalidateAfter(queryClient, 'order');
    }
  };

  const handleStatusChange = async (newStatus: OrderStatus) => {
    if (!order) return;
    setUpdatingStatus(true);
    try {
      await ordersApi.updateOrder(order.id, {
        status: newStatus,
        version: order.version // Optimistic concurrency control
      });
      invalidateAfter(queryClient, 'order');
      setToast({
        id: Date.now().toString(),
        type: 'success',
        title: 'Order Status Updated',
        message: `Order transitioned to ${newStatus}.`
      });
    } catch (err: any) {
      setToast({
        id: Date.now().toString(),
        type: 'error',
        title: err.statusCode === 409 ? 'Changed by someone else' : 'Status not changed',
        message: err.message || 'Failed to update order status.'
      });
      // Someone else changed it — load the latest version so a retry can succeed
      if (err.statusCode === 409) invalidateAfter(queryClient, 'order');
    } finally {
      setUpdatingStatus(false);
    }
  };

  if (isLoading) {
    return <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>Loading order details...</div>;
  }

  if (!order) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center' }}>
        <h2 style={{ color: 'var(--accent-rose)' }}>Order Not Found</h2>
        <Link to="/orders" className="btn btn-secondary" style={{ marginTop: '1rem' }}>
          Back to Orders List
        </Link>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {/* Navigation */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <button onClick={() => navigate('/orders')} className="btn btn-ghost" style={{ gap: '0.375rem' }}>
          <ArrowLeft size={16} /> Back to Customer Orders
        </button>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>Version: v{order.version}</span>
          <StatusBadge status={order.status} />
        </div>
      </div>

      {/* Main Order Card */}
      <div className="glass-panel" style={{ padding: '1.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>ORDER ID: {order.id}</div>
            <h1 style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--text-main)', marginTop: '0.25rem' }}>
              Customer: {order.customerName}
            </h1>
            <div style={{ display: 'flex', gap: '1.5rem', marginTop: '0.75rem', fontSize: '0.875rem', color: 'var(--text-muted)' }}>
              {order.quoteId && (
                <div>
                  <span style={{ color: 'var(--text-dim)' }}>From quote: </span>
                  <Link to={`/quotes/${order.quoteId}`} style={{ fontWeight: 600, color: '#38bdf8' }}>view quote</Link>
                </div>
              )}
              <div>
                <span style={{ color: 'var(--text-dim)' }}>Requested Delivery: </span>
                <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{order.requestedDeliveryDate}</span>
              </div>
              {order.price != null && order.pricing?.source !== 'lines' && (
              <div>
                <span style={{ color: 'var(--text-dim)' }}>Agreed total (legacy): </span>
                {editingPrice ? (
                  <form onSubmit={savePrice} style={{ display: 'inline-flex', gap: '0.375rem' }}>
                    <input className="form-input" aria-label="Agreed price" inputMode="decimal" autoFocus value={priceText} onChange={(e) => setPriceText(e.target.value)} style={{ width: '130px', padding: '0.125rem 0.5rem' }} />
                    <button type="submit" className="btn btn-primary" style={{ fontSize: '0.75rem', padding: '0.125rem 0.5rem' }}>Save</button>
                    <button type="button" className="btn btn-ghost" style={{ fontSize: '0.75rem', padding: '0.125rem 0.5rem' }} onClick={() => setEditingPrice(false)}>Cancel</button>
                  </form>
                ) : (
                  <>
                    <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{order.price == null ? 'not set' : formatETB(order.price)}</span>
                    {isOwner && (
                      <button
                        className="btn btn-ghost"
                        style={{ fontSize: '0.75rem', padding: '0.125rem 0.375rem' }}
                        onClick={() => {
                          setPriceText(order.price == null ? '' : formatSantim(order.price));
                          setEditingPrice(true);
                        }}
                      >
                        {order.price == null ? 'Set' : 'Change'}
                      </button>
                    )}
                  </>
                )}
              </div>
              )}
              {order.status === 'Fulfilled' && !order.delivery && (
                <div>
                  <span style={{ color: 'var(--text-dim)' }}>Fulfilled: </span>
                  <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>
                    {order.fulfilledAt ? new Date(order.fulfilledAt).toLocaleString() : 'date not recorded'}
                  </span>
                </div>
              )}
              {order.delivery && (
                <div>
                  <span style={{ color: 'var(--text-dim)' }}>Delivered: </span>
                  <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>
                    {order.delivery.deliveredOn} by {order.delivery.deliveredBy}
                    {order.delivery.receivedBy && `, received by ${order.delivery.receivedBy}`}
                  </span>
                  {order.delivery.note && <span className="form-hint"> · {order.delivery.note}</span>}
                </div>
              )}
              <div>
                <span style={{ color: 'var(--text-dim)' }}>Order Date: </span>
                <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{new Date(order.createdAt).toLocaleDateString()}</span>
              </div>
              <div>
                <span style={{ color: 'var(--text-dim)' }}>Created By: </span>
                <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{order.createdByName || order.createdBy}</span>
              </div>
            </div>
          </div>

          {/* Owner Lifecycle Actions */}
          {isOwner && order.status !== 'Fulfilled' && order.status !== 'Cancelled' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', alignItems: 'flex-end' }}>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginBottom: '0.25rem' }}>Manual Lifecycle Controls:</div>
              <div style={{ display: 'flex', gap: '0.375rem', flexWrap: 'wrap' }}>
                {order.status === 'Received' && (
                  <button onClick={() => handleStatusChange('In Production')} disabled={updatingStatus} className="btn btn-primary" style={{ fontSize: '0.75rem' }}>
                    Set In Production
                  </button>
                )}
                {order.status === 'In Production' && (
                  <button onClick={() => handleStatusChange('Ready for Delivery')} disabled={updatingStatus} className="btn btn-secondary" style={{ fontSize: '0.75rem', color: '#c084fc' }}>
                    Set Ready for Delivery
                  </button>
                )}
                {(order.status === 'In Production' || order.status === 'Ready for Delivery') && (
                  <button onClick={() => setDelivering(true)} disabled={updatingStatus} className="btn btn-secondary" style={{ fontSize: '0.75rem', color: '#34d399' }}>
                    Record delivery
                  </button>
                )}
                <button onClick={() => handleStatusChange('Cancelled')} disabled={updatingStatus} className="btn btn-danger" style={{ fontSize: '0.75rem' }}>
                  Cancel Order
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Line Items Table */}
      <div className="glass-panel" style={{ padding: '1.5rem' }}>
        <h2 style={{ fontSize: '1.125rem', fontWeight: 600, color: 'var(--text-main)', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <ShoppingBag size={18} color="#38bdf8" /> Order Line Items & Specifications
        </h2>

        {!order.lineItems || order.lineItems.length === 0 ? (
          <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>No line items attached.</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table responsive-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Finished Product</th>
                  <th>Quantity</th>
                  <th style={{ textAlign: 'right' }}>Unit price</th>
                  <th style={{ textAlign: 'right' }}>Line total</th>
                  <th>Specification Notes</th>
                </tr>
              </thead>
              <tbody>
                {order.lineItems.map((item, i) => (
                  <tr key={item.id}>
                    <td data-label="#">{i + 1}</td>
                    <td data-label="Product" style={{ fontWeight: 600 }}>{item.finishedGoodName}</td>
                    <td data-label="Quantity" style={{ fontWeight: 700, color: '#38bdf8' }}>{item.quantity} units</td>
                    <td data-label="Unit price" style={{ textAlign: 'right' }}>{item.unitPrice == null ? <span className="form-hint">not priced</span> : formatETB(item.unitPrice)}</td>
                    <td data-label="Line total" style={{ textAlign: 'right', fontWeight: 600 }}>{item.lineTotal == null ? '—' : formatETB(item.lineTotal)}</td>
                    <td data-label="Notes" style={{ color: 'var(--text-muted)' }}>{item.specNotes || 'Standard specification'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {order.pricing && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap', marginTop: '1rem' }}>
            {isOwner ? (
              <button className="btn btn-secondary" style={{ fontSize: '0.8125rem' }} onClick={() => setEditingPricing(true)}>
                Edit prices, VAT &amp; deposit
              </button>
            ) : (
              <span />
            )}
            <PricingSummary totals={order.pricing} />
          </div>
        )}
      </div>

      <OrderStockPanel order={order} setToast={setToast} />

      <OrderPayments order={order} setToast={setToast} />

      <OrderMarginPanel orderId={order.id} />

      {/* Linked Production Jobs (FR-4.3) */}
      <div className="glass-panel" style={{ padding: '1.5rem' }}>
        <h2 style={{ fontSize: '1.125rem', fontWeight: 600, color: 'var(--text-main)', marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Hammer size={18} color="#38bdf8" /> Linked Production Jobs
        </h2>
        <p style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>
          Order and job lifecycles are decoupled (§2.4): completing a job does not change this order's status.
        </p>
        {jobsLoading ? (
          <div style={{ color: 'var(--text-muted)', fontSize: '0.875rem' }}>Loading linked jobs...</div>
        ) : linkedJobs.length === 0 ? (
          <div style={{ color: 'var(--text-muted)', fontSize: '0.875rem' }}>No production jobs are linked to this order yet.</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Status</th>
                  <th>Progress</th>
                  <th>Target Completion</th>
                </tr>
              </thead>
              <tbody>
                {linkedJobs.map((job) => (
                  <tr key={job.id}>
                    <td style={{ fontWeight: 600 }}>
                      <Link to={`/production/${job.id}`} style={{ color: 'var(--text-main)' }}>
                        {job.description}
                      </Link>
                    </td>
                    <td>
                      <StatusBadge status={job.status} />
                    </td>
                    <td>
                      {job.producedQuantity} / {job.targetQuantity} units
                    </td>
                    <td>{job.targetCompletionDate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <StatusTimeline events={order.statusHistory || []} currentStatus={order.status} />

      {delivering && (
        <DeliveryModal
          order={order}
          onClose={() => setDelivering(false)}
          onDone={() => {
            invalidateAfter(queryClient, 'order');
            invalidateAfter(queryClient, 'finance');
            setToast({ id: Date.now().toString(), type: 'success', title: 'Delivery recorded', message: 'The order is fulfilled.' });
          }}
        />
      )}

      {editingPricing && (
        <EditPricingModal
          order={order}
          onClose={() => setEditingPricing(false)}
          onDone={() => {
            invalidateAfter(queryClient, 'order');
            invalidateAfter(queryClient, 'finance');
            setToast({ id: Date.now().toString(), type: 'success', title: 'Prices updated', message: 'Totals and deposit recalculated.' });
          }}
        />
      )}
    </div>
  );
};
