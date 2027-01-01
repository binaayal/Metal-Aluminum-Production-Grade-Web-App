import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Scale } from 'lucide-react';
import * as financeApi from '../../api/finance';
import { Money } from './EntryTable';
import { t } from '../../i18n';
import { statusLabel } from '../../i18n/labels';
import { formatDate } from '../../i18n/format';

// §1.5: customers owe order price minus payments received; we owe suppliers' unpaid bills
export const OwedPage: React.FC = () => {
  const { data: customers } = useQuery({ queryKey: ['finance', 'owed', 'customers'], queryFn: financeApi.getCustomerBalances, staleTime: 30_000 });
  const { data: suppliers } = useQuery({ queryKey: ['finance', 'owed', 'suppliers'], queryFn: financeApi.getSupplierBalances, staleTime: 30_000 });

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">
            <Scale size={24} color="#38bdf8" /> {t('fin.owed.title')}
          </h1>
          <p className="page-subtitle">{t('fin.owed.subtitle')}</p>
        </div>
      </div>

      <div className="glass-panel" style={{ padding: '1rem' }}>
        <h2 className="section-title">
          {t('fin.owed.customersOwe')} <Money santim={customers?.totalOutstanding ?? 0} />
        </h2>
        {!customers || customers.customers.length === 0 ? (
          <div className="empty-state">{t('fin.owed.noCustomers')}</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table responsive-table">
              <thead>
                <tr>
                  <th>{t('common.customer')}</th>
                  <th>{t('fin.owed.order')}</th>
                  <th style={{ textAlign: 'right' }}>{t('fin.owed.price')}</th>
                  <th style={{ textAlign: 'right' }}>{t('fin.owed.paid')}</th>
                  <th style={{ textAlign: 'right' }}>{t('fin.owed.outstanding')}</th>
                </tr>
              </thead>
              <tbody>
                {customers.customers.flatMap((c) =>
                  c.orders.map((o, i) => (
                    <tr key={o.orderId}>
                      <td data-label={t('common.customer')} style={{ fontWeight: 600 }}>
                        {i === 0 ? (
                          <>
                            {c.customerName}
                            <div className="form-hint">
                              {t('fin.owed.total')} <Money santim={c.outstanding} />
                            </div>
                          </>
                        ) : (
                          ''
                        )}
                      </td>
                      <td data-label={t('fin.owed.order')}>
                        <Link to={`/orders/${o.orderId}`} style={{ color: '#38bdf8' }}>
                          {o.orderId.slice(0, 8)}
                        </Link>{' '}
                        <span className="form-hint">
                          {t('fin.owed.statusDue', { status: statusLabel(o.status), date: formatDate(o.requestedDeliveryDate) })}
                        </span>
                      </td>
                      <td data-label={t('fin.owed.price')} style={{ textAlign: 'right' }}>
                        {o.price === null ? <span className="form-hint">{t('fin.owed.notSet')}</span> : <Money santim={o.status === 'Cancelled' ? 0 : o.price} />}
                      </td>
                      <td data-label={t('fin.owed.paid')} style={{ textAlign: 'right' }}>
                        <Money santim={o.paid} />
                      </td>
                      <td data-label={t('fin.owed.outstanding')} style={{ textAlign: 'right', fontWeight: 700 }}>
                        <Money santim={o.outstanding} />
                        {o.outstanding < 0 && <div className="form-hint">{t('fin.owed.credit')}</div>}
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
          {t('fin.owed.youOwe')} <Money santim={suppliers?.totalOutstanding ?? 0} />
        </h2>
        {!suppliers || suppliers.suppliers.length === 0 ? (
          <div className="empty-state">{t('fin.owed.noSuppliers')}</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table responsive-table">
              <thead>
                <tr>
                  <th>{t('common.supplier')}</th>
                  <th style={{ textAlign: 'right' }}>{t('fin.owed.unpaidBills')}</th>
                  <th style={{ textAlign: 'right' }}>{t('fin.owed.overdue')}</th>
                  <th style={{ textAlign: 'right' }}>{t('fin.owed.outstanding')}</th>
                </tr>
              </thead>
              <tbody>
                {suppliers.suppliers.map((s) => (
                  <tr key={s.supplierId}>
                    <td data-label={t('common.supplier')} style={{ fontWeight: 600 }}>{s.supplierName}</td>
                    <td data-label={t('fin.owed.unpaidBills')} style={{ textAlign: 'right' }}>{s.bills}</td>
                    <td data-label={t('fin.owed.overdue')} style={{ textAlign: 'right' }}>
                      {s.overdue > 0 ? <span className="money-negative"><Money santim={s.overdue} /></span> : <span className="form-hint">—</span>}
                    </td>
                    <td data-label={t('fin.owed.outstanding')} style={{ textAlign: 'right', fontWeight: 700 }}>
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
