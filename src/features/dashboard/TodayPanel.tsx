import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { CalendarCheck, ClipboardCheck, HandCoins, PackageCheck, Truck, TriangleAlert, Receipt } from 'lucide-react';
import { formatETB } from '../../api/money';
import { formatQty } from '../../api/purchasing';
import * as reportsApi from '../../api/reports';

const MAX = 4; // items shown per section; the link opens the full list

const Section: React.FC<{ icon: React.ReactNode; title: string; count: number; link: string; linkText: string; children?: React.ReactNode }> = ({ icon, title, count, link, linkText, children }) => (
  <div className="today-section">
    <div className="today-head">
      <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600 }}>{icon} {title}</span>
      <span className={`badge ${count ? 'badge-pending' : 'badge-completed'}`}>{count}</span>
    </div>
    {children}
    <Link to={link} className="form-hint" style={{ color: '#38bdf8' }}>{linkText} →</Link>
  </div>
);

// What needs doing today. Money sections only arrive for roles allowed to see them.
export const TodayPanel: React.FC = () => {
  const { data: t } = useQuery({ queryKey: ['reports', 'today'], queryFn: reportsApi.getToday, staleTime: 30_000 });
  if (!t) return null;
  const nothing =
    !t.readyToDeliver.length && !t.toReceive.length && !t.shortOfMaterials.length && !t.approvalsWaiting?.count && !t.claimsToPay?.count && !t.billsDue?.overdue && !t.billsDue?.dueSoon;

  return (
    <div className="glass-panel" style={{ padding: '1.5rem' }}>
      <h2 style={{ fontSize: '1.125rem', fontWeight: 600, margin: '0 0 1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <CalendarCheck size={18} color="#38bdf8" /> Today
      </h2>
      {nothing ? (
        <div className="empty-state">Nothing waiting: no orders to deliver, goods to receive, shortages or money to deal with.</div>
      ) : (
        <div className="today-grid">
          <Section icon={<Truck size={16} color="#34d399" />} title="Ready to deliver" count={t.readyToDeliver.length} link="/orders" linkText="Orders">
            {t.readyToDeliver.slice(0, MAX).map((o) => (
              <Link key={o.orderId} to={`/orders/${o.orderId}`} className="today-item">
                {o.customerName} <span className="form-hint">due {o.requestedDeliveryDate}</span>
              </Link>
            ))}
          </Section>
          <Section icon={<PackageCheck size={16} color="#38bdf8" />} title="Goods to receive" count={t.toReceive.length} link="/purchasing" linkText="Purchasing">
            {t.toReceive.slice(0, MAX).map((p) => (
              <Link key={p.id} to={`/purchasing/${p.id}`} className="today-item">
                {p.ref} · {p.supplierName}{' '}
                <span className="form-hint" style={p.overdue ? { color: '#f87171' } : undefined}>
                  {p.expectedDate ? `${p.overdue ? 'late, was due' : 'due'} ${p.expectedDate}` : 'no date'}{p.partlyReceived ? ' · part arrived' : ''}
                </span>
              </Link>
            ))}
          </Section>
          <Section icon={<TriangleAlert size={16} color="#fbbf24" />} title="Jobs short of materials" count={t.shortOfMaterials.length} link="/production" linkText="Production">
            {t.shortOfMaterials.slice(0, MAX).map((j) => (
              <Link key={j.jobId} to={`/production/${j.jobId}`} className="today-item">
                {j.description}{' '}
                <span className="form-hint">short: {j.short.map((m) => `${formatQty(m.short)} ${m.unitOfMeasure} ${m.materialName}`).join(', ')}</span>
              </Link>
            ))}
          </Section>
          {t.approvalsWaiting && (
            <Section icon={<ClipboardCheck size={16} color="#fbbf24" />} title="Expenses to approve" count={t.approvalsWaiting.count} link="/finance/approvals" linkText="Approvals">
              {t.approvalsWaiting.count > 0 && <div className="today-item">{formatETB(t.approvalsWaiting.amount)} waiting</div>}
            </Section>
          )}
          {t.claimsToPay && (
            <Section icon={<HandCoins size={16} color="#c084fc" />} title="Claims to pay back" count={t.claimsToPay.count} link="/finance/approvals" linkText="To pay back">
              {t.claimsToPay.count > 0 && <div className="today-item">{formatETB(t.claimsToPay.amount)} owed to staff</div>}
            </Section>
          )}
          {t.billsDue && (
            <Section icon={<Receipt size={16} color="#f87171" />} title="Bills due" count={t.billsDue.overdue + t.billsDue.dueSoon} link="/finance/bills" linkText="Bills">
              {t.billsDue.overdue > 0 && <div className="today-item" style={{ color: '#f87171' }}>{t.billsDue.overdue} overdue · {formatETB(t.billsDue.overdueAmount)}</div>}
              {t.billsDue.dueSoon > 0 && <div className="today-item">{t.billsDue.dueSoon} in the next 7 days · {formatETB(t.billsDue.dueSoonAmount)}</div>}
            </Section>
          )}
        </div>
      )}
    </div>
  );
};
