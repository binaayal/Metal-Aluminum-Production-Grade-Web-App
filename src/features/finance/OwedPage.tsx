import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Scale } from 'lucide-react';
import * as financeApi from '../../api/finance';
import { Money } from './EntryTable';

// §1.5: customers owe order price minus payments received; we owe suppliers' unpaid bills
export const OwedPage: React.FC = () => {
  const { data: customers } = useQuery({ queryKey: ['finance', 'owed', 'customers'], queryFn: financeApi.getCustomerBalances, staleTime: 30_000 });
  const { data: suppliers } = useQuery({ queryKey: ['finance', 'owed', 'suppliers'], queryFn: financeApi.getSupplierBalances, staleTime: 30_000 });

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">
            <Scale size={24} color="#38bdf8" /> Money Owed
          </h1>
          <p className="page-subtitle">Customers: agreed order price minus payments received. Suppliers: unpaid bills.</p>
        </div>
      </div>

      <div className="glass-panel" style={{ padding: '1rem' }}>
        <h2 className="section-title">
          Customers owe you <Money santim={customers?.totalOutstanding ?? 0} />
        </h2>
        {!customers || customers.customers.length === 0 ? (
          <div className="empty-state">No outstanding customer balances. Set a price on orders to track what customers owe.</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table responsive-table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Order</th>
                  <th style={{ textAlign: 'right' }}>Price</th>
                  <th style={{ textAlign: 'right' }}>Paid</th>
                  <th style={{ textAlign: 'right' }}>Outstanding</th>
                </tr>
              </thead>
              <tbody>
                {customers.customers.flatMap((c) =>
                  c.orders.map((o, i) => (
                    <tr key={o.orderId}>
                      <td data-label="Customer" style={{ fontWeight: 600 }}>
                        {i === 0 ? (
                          <>
                            {c.customerName}
                            <div className="form-hint">
                              total <Money santim={c.outstanding} />
                            </div>
                          </>
                        ) : (
                          ''
                        )}
                      </td>
                      <td data-label="Order">
                        <Link to={`/orders/${o.orderId}`} style={{ color: '#38bdf8' }}>
                          {o.orderId.slice(0, 8)}
                        </Link>{' '}
                        <span className="form-hint">
                          {o.status} · due {o.requestedDeliveryDate}
                        </span>
                      </td>
                      <td data-label="Price" style={{ textAlign: 'right' }}>
                        {o.price === null ? <span className="form-hint">not set</span> : <Money santim={o.status === 'Cancelled' ? 0 : o.price} />}
                      </td>
                      <td data-label="Paid" style={{ textAlign: 'right' }}>
                        <Money santim={o.paid} />
                      </td>
                      <td data-label="Outstanding" style={{ textAlign: 'right', fontWeight: 700 }}>
                        <Money santim={o.outstanding} />
                        {o.outstanding < 0 && <div className="form-hint">credit to customer</div>}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="glass-panel" style={{ padding: '1rem' }}>
        <h2 className="section-title">
          You owe suppliers <Money santim={suppliers?.totalOutstanding ?? 0} />
        </h2>
        {!suppliers || suppliers.suppliers.length === 0 ? (
          <div className="empty-state">No unpaid supplier bills.</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table responsive-table">
              <thead>
                <tr>
                  <th>Supplier</th>
                  <th style={{ textAlign: 'right' }}>Unpaid bills</th>
                  <th style={{ textAlign: 'right' }}>Overdue</th>
                  <th style={{ textAlign: 'right' }}>Outstanding</th>
                </tr>
              </thead>
              <tbody>
                {suppliers.suppliers.map((s) => (
                  <tr key={s.supplierId}>
                    <td data-label="Supplier" style={{ fontWeight: 600 }}>{s.supplierName}</td>
                    <td data-label="Unpaid bills" style={{ textAlign: 'right' }}>{s.bills}</td>
                    <td data-label="Overdue" style={{ textAlign: 'right' }}>
                      {s.overdue > 0 ? <span className="money-negative"><Money santim={s.overdue} /></span> : <span className="form-hint">—</span>}
                    </td>
                    <td data-label="Outstanding" style={{ textAlign: 'right', fontWeight: 700 }}>
                      <Money santim={s.outstanding} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
