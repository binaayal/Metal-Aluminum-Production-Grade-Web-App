import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowDownCircle, ArrowRight, ArrowUpCircle, Landmark, TrendingUp } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatETB } from '../../api/money';
import * as financeApi from '../../api/finance';
import { t } from '../../i18n';
import { formatDate } from '../../i18n/format';

// This week's money on the dashboard (S.2): income, expenses, net profit, what's to settle
// on Saturday so far, and what each account holds. Only for roles that see finance.

const Figure: React.FC<{ label: string; santim: number; icon: React.ReactNode; tint: string }> = ({ label, santim, icon, tint }) => (
  <div className="glass-card">
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
      <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-muted)' }}>{label}</span>
      <div style={{ padding: '0.5rem', borderRadius: '8px', background: `${tint}26`, color: tint }}>{icon}</div>
    </div>
    <div className={`money ${santim < 0 ? 'money-negative' : ''}`} style={{ fontSize: '1.5rem', fontWeight: 800, marginTop: '0.5rem' }}>
      {formatETB(santim)}
    </div>
  </div>
);

export const WeekMoneyPanel: React.FC = () => {
  const { can } = useAuth();
  const allowed = can('viewFinance');
  const { data: week } = useQuery({ queryKey: ['finance', 'settlement', 'current'], queryFn: () => financeApi.getWeekSettlement(), enabled: allowed, staleTime: 30_000 });
  const { data: accounts = [] } = useQuery({ queryKey: ['finance', 'accounts'], queryFn: financeApi.getAccounts, enabled: allowed, staleTime: 30_000 });
  if (!allowed || !week) return null;

  const active = accounts.filter((a) => a.active);
  const total = active.reduce((sum, a) => sum + a.balance, 0);

  return (
    <section aria-labelledby="week-money-title">
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
        <h2 id="week-money-title" style={{ fontSize: '1.125rem', fontWeight: 700 }}>{t('dashboard.money.title')}</h2>
        <span className="form-hint">{t('dashboard.money.week', { start: formatDate(week.weekStart), end: formatDate(week.weekEnd) })}</span>
        <Link to="/finance/settlement" className="btn btn-ghost" style={{ marginLeft: 'auto', fontSize: '0.8125rem' }}>
          {t('nav.settlement')} <ArrowRight size={14} />
        </Link>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: '1rem' }}>
        <Figure label={t('dashboard.money.income')} santim={week.totals.income} icon={<ArrowDownCircle size={20} />} tint="#34d399" />
        <Figure label={t('dashboard.money.expenses')} santim={week.totals.expenses} icon={<ArrowUpCircle size={20} />} tint="#f87171" />
        <Figure label={t('dashboard.money.profit')} santim={week.totals.profit} icon={<TrendingUp size={20} />} tint="#38bdf8" />
      </div>
      {week.transfers.length > 0 && (
        <p className="form-hint" style={{ marginTop: '0.75rem' }}>
          {t('dashboard.money.toSettle')}{' '}
          {week.transfers.map((tr) => t('settle.sends', { from: tr.fromName, to: tr.toName, amount: formatETB(tr.amount) })).join('; ')}
        </p>
      )}
      {active.length > 0 && (
        <div className="glass-panel" style={{ padding: '1rem', marginTop: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600, marginBottom: '0.5rem' }}>
            <Landmark size={16} /> {t('dashboard.money.balances')}
          </div>
          <div className="data-table-container">
            <table className="data-table responsive-table">
              <tbody>
                {active.map((a) => (
                  <tr key={a.id}>
                    <td data-label={t('common.account')}>
                      <Link to={`/finance/accounts/${a.id}/statement`} style={{ color: 'var(--text-main)' }}>{a.name}</Link>
                      {a.holderName && <span className="form-hint"> · {a.holderName}</span>}
                    </td>
                    <td data-label={t('fin.acct.balance')} style={{ textAlign: 'right', fontWeight: 600 }}>
                      <span className={`money ${a.balance < 0 ? 'money-negative' : ''}`}>{formatETB(a.balance)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td style={{ fontWeight: 700 }}>{t('dashboard.money.total')}</td>
                  <td data-label={t('fin.acct.balance')} style={{ textAlign: 'right', fontWeight: 800 }}>
                    <span className={`money ${total < 0 ? 'money-negative' : ''}`}>{formatETB(total)}</span>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </section>
  );
};
