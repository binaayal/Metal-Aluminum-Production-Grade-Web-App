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
import { ORDER_SOURCES, Order, OrderStatus, type OrderSource } from '../../types/domain';
import { StatusTimeline } from '../../components/common/StatusTimeline';
import { t } from '../../i18n';
import { ORDER_SOURCE_NAMES, statusLabel } from '../../i18n/labels';
import { formatDate, formatDateTime } from '../../i18n/format';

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
    if (order.lineItems.some((l) => prices[l.id]?.trim() && parseETB(prices[l.id]) === null)) return setError(t('orders.pricing.priceInvalid'));
    if (vatRateBp === null) return setError(t('orders.pricing.vatInvalid'));
    if (!Number.isInteger(depositPercent) || depositPercent < 0 || depositPercent > 100) return setError(t('orders.form.depositInvalid'));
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
      setError(err.statusCode === 409 ? t('orders.conflict') : err.message);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={t('orders.pricing.title')}>
      {error && <div className="form-error-banner">{error}</div>}
      <form onSubmit={save}>
        {order.lineItems.map((l, i) => (
          <div className="form-group" key={l.id}>
            <label className="form-label" htmlFor={`price-${l.id}`}>
              {t('orders.pricing.lineLabel', { n: i + 1, product: l.finishedGoodName ?? '', qty: l.quantity, currency: t('common.currency') })}
            </label>
            <input id={`price-${l.id}`} className="form-input" inputMode="decimal" value={prices[l.id] ?? ''} onChange={(e) => setPrices((p) => ({ ...p, [l.id]: e.target.value }))} />
          </div>
        ))}
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="pricing-vat">{t('orders.form.vat')}</label>
            <input id="pricing-vat" className="form-input" inputMode="decimal" value={vatText} onChange={(e) => setVatText(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="pricing-deposit">{t('orders.form.deposit')}</label>
            <input id="pricing-deposit" className="form-input" inputMode="numeric" value={depositText} onChange={(e) => setDepositText(e.target.value)} />
          </div>
        </div>
        <PricingSummary totals={documentTotals(parsed, vatRateBp ?? 0, depositPercent || 0)} />
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-primary">{t('orders.pricing.save')}</button>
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

  const saveSource = async (source: OrderSource | null) => {
    if (!order) return;
    try {
      await ordersApi.updateOrder(order.id, { source, version: order.version });
      invalidateAfter(queryClient, 'order');
      setToast({ id: Date.now().toString(), type: 'success', title: t('orders.sourceSaved'), message: t('fin.savedMessage') });
    } catch (err: any) {
      setToast({ id: Date.now().toString(), type: 'error', title: t('common.notSaved'), message: err.message });
      if (err.statusCode === 409) invalidateAfter(queryClient, 'order');
    }
  };

  const savePrice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    const price = priceText.trim() ? parseETB(priceText) : null;
    if (price === 0 || (priceText.trim() && price === null)) {
      setToast({ id: Date.now().toString(), type: 'error', title: t('orders.detail.invalidPrice'), message: t('orders.detail.invalidPriceMessage') });
      return;
    }
    try {
      await ordersApi.updateOrder(order.id, { price, version: order.version });
      setEditingPrice(false);
      invalidateAfter(queryClient, 'order');
      invalidateAfter(queryClient, 'finance');
    } catch (err: any) {
      setToast({ id: Date.now().toString(), type: 'error', title: t('orders.detail.priceNotSaved'), message: err.message });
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
        title: t('orders.detail.statusUpdated'),
        message: t('orders.detail.statusUpdatedMessage', { status: statusLabel(newStatus) })
      });
    } catch (err: any) {
      setToast({
        id: Date.now().toString(),
        type: 'error',
        title: err.statusCode === 409 ? t('orders.detail.changedElsewhere') : t('orders.detail.statusNotChanged'),
        message: err.message || t('orders.detail.statusFailed')
      });
      // Someone else changed it — load the latest version so a retry can succeed
      if (err.statusCode === 409) invalidateAfter(queryClient, 'order');
    } finally {
      setUpdatingStatus(false);
    }
  };

  if (isLoading) {
    return <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>{t('orders.detail.loading')}</div>;
  }

  if (!order) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center' }}>
        <h2 style={{ color: 'var(--accent-rose)' }}>{t('orders.detail.notFound')}</h2>
        <Link to="/orders" className="btn btn-secondary" style={{ marginTop: '1rem' }}>
          {t('orders.detail.backToList')}
        </Link>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {/* Navigation */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <button onClick={() => navigate('/orders')} className="btn btn-ghost" style={{ gap: '0.375rem' }}>
          <ArrowLeft size={16} /> {t('orders.detail.back')}
        </button>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>{t('production.detail.version', { version: order.version })}</span>
          <StatusBadge status={order.status} />
        </div>
      </div>

      {/* Main Order Card */}
      <div className="glass-panel" style={{ padding: '1.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{t('orders.detail.orderId', { id: order.id })}</div>
            <h1 style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--text-main)', marginTop: '0.25rem' }}>
              {t('orders.detail.customer', { name: order.customerName ?? '' })}
            </h1>
            <div style={{ display: 'flex', gap: '1.5rem', marginTop: '0.75rem', fontSize: '0.875rem', color: 'var(--text-muted)' }}>
              {order.quoteId && (
                <div>
                  <span style={{ color: 'var(--text-dim)' }}>{t('orders.detail.fromQuote')}</span>
                  <Link to={`/quotes/${order.quoteId}`} style={{ fontWeight: 600, color: '#38bdf8' }}>{t('orders.detail.viewQuote')}</Link>
                </div>
              )}
              <div>
                <span style={{ color: 'var(--text-dim)' }}>{t('orders.detail.requested')}</span>
                <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{formatDate(order.requestedDeliveryDate)}</span>
              </div>
              <div>
                <span style={{ color: 'var(--text-dim)' }}>{t('orders.sourceLabel')}</span>
                {isOwner ? (
                  <select
                    className="form-select"
                    aria-label={t('orders.source')}
                    value={order.source ?? ''}
                    onChange={(e) => saveSource((e.target.value || null) as OrderSource | null)}
                    style={{ width: 'auto', display: 'inline-block', padding: '0.125rem 0.5rem', fontSize: '0.8125rem' }}
                  >
                    <option value="">{t('orders.sourceUnknown')}</option>
                    {ORDER_SOURCES.map((s) => (
                      <option key={s} value={s}>{ORDER_SOURCE_NAMES[s]}</option>
                    ))}
                  </select>
                ) : (
                  <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{order.source ? ORDER_SOURCE_NAMES[order.source] : t('orders.sourceUnknown')}</span>
                )}
              </div>
              {order.price != null && order.pricing?.source !== 'lines' && (
              <div>
                <span style={{ color: 'var(--text-dim)' }}>{t('orders.detail.legacyTotal')}</span>
                {editingPrice ? (
                  <form onSubmit={savePrice} style={{ display: 'inline-flex', gap: '0.375rem' }}>
                    <input className="form-input" aria-label={t('orders.detail.agreedPrice')} inputMode="decimal" autoFocus value={priceText} onChange={(e) => setPriceText(e.target.value)} style={{ width: '130px', padding: '0.125rem 0.5rem' }} />
                    <button type="submit" className="btn btn-primary" style={{ fontSize: '0.75rem', padding: '0.125rem 0.5rem' }}>{t('common.save')}</button>
                    <button type="button" className="btn btn-ghost" style={{ fontSize: '0.75rem', padding: '0.125rem 0.5rem' }} onClick={() => setEditingPrice(false)}>{t('common.cancel')}</button>
                  </form>
                ) : (
                  <>
                    <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{order.price == null ? t('orders.detail.notSet') : formatETB(order.price)}</span>
                    {isOwner && (
                      <button
                        className="btn btn-ghost"
                        style={{ fontSize: '0.75rem', padding: '0.125rem 0.375rem' }}
                        onClick={() => {
                          setPriceText(order.price == null ? '' : formatSantim(order.price));
                          setEditingPrice(true);
                        }}
                      >
                        {order.price == null ? t('orders.detail.set') : t('orders.detail.change')}
                      </button>
                    )}
                  </>
                )}
              </div>
              )}
              {order.status === 'Fulfilled' && !order.delivery && (
                <div>
                  <span style={{ color: 'var(--text-dim)' }}>{t('orders.detail.fulfilled')}</span>
                  <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>
                    {order.fulfilledAt ? formatDateTime(order.fulfilledAt) : t('production.detail.dateNotRecorded')}
                  </span>
                </div>
              )}
              {order.delivery && (
                <div>
                  <span style={{ color: 'var(--text-dim)' }}>{t('orders.detail.delivered')}</span>
                  <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>
                    {t('orders.detail.deliveredBy', { date: formatDate(order.delivery.deliveredOn), name: order.delivery.deliveredBy })}
                    {order.delivery.receivedBy && t('orders.detail.receivedBy', { name: order.delivery.receivedBy })}
                  </span>
                  {order.delivery.note && <span className="form-hint"> · {order.delivery.note}</span>}
                </div>
              )}
              <div>
                <span style={{ color: 'var(--text-dim)' }}>{t('orders.detail.orderDate')}</span>
                <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{formatDate(order.createdAt)}</span>
              </div>
              <div>
                <span style={{ color: 'var(--text-dim)' }}>{t('orders.detail.createdBy')}</span>
                <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{order.createdByName || order.createdBy}</span>
              </div>
            </div>
          </div>

          {/* Owner Lifecycle Actions */}
          {isOwner && order.status !== 'Fulfilled' && order.status !== 'Cancelled' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', alignItems: 'flex-end' }}>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginBottom: '0.25rem' }}>{t('orders.detail.controls')}</div>
              <div style={{ display: 'flex', gap: '0.375rem', flexWrap: 'wrap' }}>
                {order.status === 'Received' && (
                  <button onClick={() => handleStatusChange('In Production')} disabled={updatingStatus} className="btn btn-primary" style={{ fontSize: '0.75rem' }}>
                    {t('orders.detail.setInProduction')}
                  </button>
                )}
                {order.status === 'In Production' && (
                  <button onClick={() => handleStatusChange('Ready for Delivery')} disabled={updatingStatus} className="btn btn-secondary" style={{ fontSize: '0.75rem', color: '#c084fc' }}>
                    {t('orders.detail.setReady')}
                  </button>
                )}
                {(order.status === 'In Production' || order.status === 'Ready for Delivery') && (
                  <button onClick={() => setDelivering(true)} disabled={updatingStatus} className="btn btn-secondary" style={{ fontSize: '0.75rem', color: '#34d399' }}>
                    {t('orders.detail.recordDelivery')}
                  </button>
                )}
                <button onClick={() => handleStatusChange('Cancelled')} disabled={updatingStatus} className="btn btn-danger" style={{ fontSize: '0.75rem' }}>
                  {t('orders.detail.cancel')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Line Items Table */}
      <div className="glass-panel" style={{ padding: '1.5rem' }}>
        <h2 style={{ fontSize: '1.125rem', fontWeight: 600, color: 'var(--text-main)', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <ShoppingBag size={18} color="#38bdf8" /> {t('orders.detail.lineItems')}
        </h2>

        {!order.lineItems || order.lineItems.length === 0 ? (
          <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>{t('orders.detail.noLines')}</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table responsive-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{t('orders.detail.finishedProduct')}</th>
                  <th>{t('common.quantity')}</th>
                  <th style={{ textAlign: 'right' }}>{t('common.unitPrice')}</th>
                  <th style={{ textAlign: 'right' }}>{t('orders.detail.lineTotal')}</th>
                  <th>{t('orders.detail.specNotes')}</th>
                </tr>
              </thead>
              <tbody>
                {order.lineItems.map((item, i) => (
                  <tr key={item.id}>
                    <td data-label="#">{i + 1}</td>
                    <td data-label={t('common.product')} style={{ fontWeight: 600 }}>{item.finishedGoodName}</td>
                    <td data-label={t('common.quantity')} style={{ fontWeight: 700, color: '#38bdf8' }}>{t('orders.detail.units', { count: item.quantity })}</td>
                    <td data-label={t('common.unitPrice')} style={{ textAlign: 'right' }}>{item.unitPrice == null ? <span className="form-hint">{t('orders.detail.notPriced')}</span> : formatETB(item.unitPrice)}</td>
                    <td data-label={t('orders.detail.lineTotal')} style={{ textAlign: 'right', fontWeight: 600 }}>{item.lineTotal == null ? '—' : formatETB(item.lineTotal)}</td>
                    <td data-label={t('common.notes')} style={{ color: 'var(--text-muted)' }}>{item.specNotes || t('orders.detail.standardSpec')}</td>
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
                {t('orders.detail.editPricing')}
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
          <Hammer size={18} color="#38bdf8" /> {t('orders.detail.linkedJobs')}
        </h2>
        <p style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>
          {t('orders.detail.decoupled')}
        </p>
        {jobsLoading ? (
          <div style={{ color: 'var(--text-muted)', fontSize: '0.875rem' }}>{t('orders.detail.loadingJobs')}</div>
        ) : linkedJobs.length === 0 ? (
          <div style={{ color: 'var(--text-muted)', fontSize: '0.875rem' }}>{t('orders.detail.noJobs')}</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('orders.detail.job')}</th>
                  <th>{t('common.status')}</th>
                  <th>{t('orders.detail.progress')}</th>
                  <th>{t('production.col.targetCompletion')}</th>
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
                      {t('orders.detail.progressUnits', { produced: job.producedQuantity, target: job.targetQuantity })}
                    </td>
                    <td>{formatDate(job.targetCompletionDate)}</td>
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
            setToast({ id: Date.now().toString(), type: 'success', title: t('orders.detail.deliveryRecorded'), message: t('orders.detail.deliveryRecordedMessage') });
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
            setToast({ id: Date.now().toString(), type: 'success', title: t('orders.detail.pricesUpdated'), message: t('orders.detail.pricesUpdatedMessage') });
          }}
        />
      )}
    </div>
  );
};
