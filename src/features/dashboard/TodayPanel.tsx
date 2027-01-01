import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { CalendarCheck, ClipboardCheck, HandCoins, PackageCheck, Truck, TriangleAlert, Receipt } from 'lucide-react';
import { formatETB } from '../../api/money';
import { formatQty } from '../../api/purchasing';
import * as reportsApi from '../../api/reports';
import { t } from '../../i18n';
import { formatDate } from '../../i18n/format';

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
  const { data: today } = useQuery({ queryKey: ['reports', 'today'], queryFn: reportsApi.getToday, staleTime: 30_000 });
  if (!today) return null;
  const nothing =
    !today.readyToDeliver.length && !today.toReceive.length && !today.shortOfMaterials.length && !today.approvalsWaiting?.count && !today.claimsToPay?.count && !today.billsDue?.overdue && !today.billsDue?.dueSoon;

  return (
    <div className="glass-panel" style={{ padding: '1.5rem' }}>
      <h2 style={{ fontSize: '1.125rem', fontWeight: 600, margin: '0 0 1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <CalendarCheck size={18} color="#38bdf8" /> {t('today.title')}
      </h2>
      {nothing ? (
        <div className="empty-state">{t('today.nothing')}</div>
      ) : (
        <div className="today-grid">
          <Section icon={<Truck size={16} color="#34d399" />} title={t('today.readyToDeliver')} count={today.readyToDeliver.length} link="/orders" linkText={t('today.orders')}>
            {today.readyToDeliver.slice(0, MAX).map((o) => (
              <Link key={o.orderId} to={`/orders/${o.orderId}`} className="today-item">
                {o.customerName} <span className="form-hint">{t('today.due', { date: formatDate(o.requestedDeliveryDate) })}</span>
              </Link>
            ))}
          </Section>
          <Section icon={<PackageCheck size={16} color="#38bdf8" />} title={t('today.toReceive')} count={today.toReceive.length} link="/purchasing" linkText={t('today.purchasing')}>
            {today.toReceive.slice(0, MAX).map((p) => (
              <Link key={p.id} to={`/purchasing/${p.id}`} className="today-item">
                {p.ref} · {p.supplierName}{' '}
                <span className="form-hint" style={p.overdue ? { color: '#f87171' } : undefined}>
                  {p.expectedDate ? t(p.overdue ? 'today.lateWasDue' : 'today.due', { date: formatDate(p.expectedDate) }) : t('today.noDate')}{p.partlyReceived ? t('today.partArrived') : ''}
                </span>
              </Link>
            ))}
          </Section>
          <Section icon={<TriangleAlert size={16} color="#fbbf24" />} title={t('today.short')} count={today.shortOfMaterials.length} link="/production" linkText={t('today.production')}>
            {today.shortOfMaterials.slice(0, MAX).map((j) => (
              <Link key={j.jobId} to={`/production/${j.jobId}`} className="today-item">
                {j.description}{' '}
                <span className="form-hint">{t('today.shortList', { list: j.short.map((m) => `${formatQty(m.short)} ${m.unitOfMeasure} ${m.materialName}`).join(', ') })}</span>
              </Link>
            ))}
          </Section>
          {today.approvalsWaiting && (
            <Section icon={<ClipboardCheck size={16} color="#fbbf24" />} title={t('today.approve')} count={today.approvalsWaiting.count} link="/finance/approvals" linkText={t('today.approvals')}>
              {today.approvalsWaiting.count > 0 && <div className="today-item">{t('today.waiting', { amount: formatETB(today.approvalsWaiting.amount) })}</div>}
            </Section>
          )}
          {today.claimsToPay && (
            <Section icon={<HandCoins size={16} color="#c084fc" />} title={t('today.claims')} count={today.claimsToPay.count} link="/finance/approvals" linkText={t('today.toPayBack')}>
              {today.claimsToPay.count > 0 && <div className="today-item">{t('today.owedToStaff', { amount: formatETB(today.claimsToPay.amount) })}</div>}
            </Section>
          )}
          {today.billsDue && (
            <Section icon={<Receipt size={16} color="#f87171" />} title={t('today.billsDue')} count={today.billsDue.overdue + today.billsDue.dueSoon} link="/finance/bills" linkText={t('today.bills')}>
              {today.billsDue.overdue > 0 && <div className="today-item" style={{ color: '#f87171' }}>{t('today.billsOverdue', { count: today.billsDue.overdue, amount: formatETB(today.billsDue.overdueAmount) })}</div>}
              {today.billsDue.dueSoon > 0 && <div className="today-item">{t('today.billsSoon', { count: today.billsDue.dueSoon, amount: formatETB(today.billsDue.dueSoonAmount) })}</div>}
            </Section>
          )}
        </div>
      )}
    </div>
  );
};
