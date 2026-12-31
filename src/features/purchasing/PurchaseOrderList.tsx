import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { PackagePlus, Plus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatETB } from '../../api/money';
import { invalidateAfter } from '../../api/invalidation';
import { Pagination } from '../../components/common/Pagination';
import * as purchasingApi from '../../api/purchasing';
import { PO_STATUS_BADGE, PO_STATUS_LABEL } from '../../api/purchasing';
import { PurchaseOrderFormModal } from './PurchaseOrderFormModal';

const FILTERS = [
  ['open', 'Open'],
  ['draft', 'Drafts'],
  ['received', 'Received'],
  ['closed', 'Closed short'],
  ['cancelled', 'Cancelled'],
  ['', 'All']
] as const;

export const PurchaseOrderList: React.FC = () => {
  const { can } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<string>('open');
  const [page, setPage] = useState(0);
  const [creating, setCreating] = useState(false);
  const { data, isLoading } = useQuery({ queryKey: ['purchasing', 'orders', status, page], queryFn: () => purchasingApi.getPurchaseOrders({ status, page }) });
  const orders = data?.items ?? [];

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title"><PackagePlus size={24} color="#38bdf8" /> Purchasing</h1>
          <p className="page-subtitle">Order from suppliers, receive the goods into stock, then bill and pay.</p>
        </div>
        {can('manageOperations') && (
          <div className="page-actions">
            <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={16} /> New purchase order</button>
          </div>
        )}
      </div>

      <div className="tabs" role="tablist">
        {FILTERS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={status === id} className={`btn ${status === id ? 'btn-primary' : 'btn-ghost'}`} onClick={() => { setStatus(id); setPage(0); }}>
            {label}
          </button>
        ))}
      </div>

      <div className="glass-panel" style={{ padding: '1rem' }}>
        {isLoading ? (
          <div className="empty-state">Loading…</div>
        ) : orders.length === 0 ? (
          <div className="empty-state">No purchase orders here.</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table responsive-table">
              <thead>
                <tr><th>Order</th><th>Supplier</th><th>Ordered</th><th>Expected</th><th style={{ textAlign: 'right' }}>Total incl. VAT</th><th style={{ textAlign: 'right' }}>Received</th><th>Status</th></tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id}>
                    <td data-label="Order"><Link to={`/purchasing/${o.id}`} style={{ fontWeight: 700, color: '#38bdf8' }}>{o.ref}</Link></td>
                    <td data-label="Supplier" style={{ fontWeight: 600 }}>{o.supplierName}</td>
                    <td data-label="Ordered">{o.orderDate}</td>
                    <td data-label="Expected">{o.expectedDate ?? '—'}</td>
                    <td data-label="Total" className="money" style={{ textAlign: 'right' }}>{formatETB(o.ordered.total)}</td>
                    <td data-label="Received" className="money" style={{ textAlign: 'right' }}>{formatETB(o.receivedValue.total)}</td>
                    <td data-label="Status"><span className={`badge ${PO_STATUS_BADGE[o.status]}`}>{PO_STATUS_LABEL[o.status]}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={page} total={data?.total || 0} onPageChange={setPage} />
      </div>

      {creating && (
        <PurchaseOrderFormModal
          onClose={() => setCreating(false)}
          onSaved={(o) => {
            invalidateAfter(queryClient, 'purchasing');
            navigate(`/purchasing/${o.id}`);
          }}
        />
      )}
    </div>
  );
};
