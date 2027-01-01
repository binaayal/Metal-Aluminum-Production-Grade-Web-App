import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Download, FileSpreadsheet } from 'lucide-react';
import { localDate } from '../../api/dates';
import * as financeApi from '../../api/finance';
import type { AccountStatementRow, FinanceEntry } from '../../api/finance';
import { Money } from './EntryTable';
import * as costingApi from '../../api/costing';
import { Link } from 'react-router-dom';
import { formatETB } from '../../api/money';
import { t } from '../../i18n';
import { statusLabel } from '../../i18n/labels';
import { formatDate, formatMonth } from '../../i18n/format';
import { DateInput } from '../../components/common/DateInput';

/** Shift a YYYY-MM-DD date by whole days (UTC arithmetic: calendar days, no timezone). */
const shiftDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const Section: React.FC<{ title: string; children: React.ReactNode; count?: number }> = ({ title, children, count }) => (
  <div className="glass-panel" style={{ padding: '1rem' }}>
    <h2 className="section-title">
      {title} {count !== undefined && <span className="form-hint">({count})</span>}
    </h2>
    {children}
  </div>
);

const AccountsTable: React.FC<{ rows: AccountStatementRow[] }> = ({ rows }) => {
  const sum = (k: keyof AccountStatementRow) => rows.reduce((s, r) => s + (r[k] as number), 0);
  const anyOpened = rows.some((r) => r.openedInPeriod !== 0);
  return (
    <div className="data-table-container">
      <table className="data-table responsive-table">
        <thead>
          <tr>
            <th>{t('common.account')}</th>
            <th style={{ textAlign: 'right' }}>{t('fin.acct.opening')}</th>
            {anyOpened && <th style={{ textAlign: 'right' }}>{t('frep.opened')}</th>}
            <th style={{ textAlign: 'right' }}>{t('fin.st.moneyIn')}</th>
            <th style={{ textAlign: 'right' }}>{t('fin.st.moneyOut')}</th>
            <th style={{ textAlign: 'right' }}>{t('frep.transfersIn')}</th>
            <th style={{ textAlign: 'right' }}>{t('frep.transfersOut')}</th>
            <th style={{ textAlign: 'right' }}>{t('frep.closing')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.accountId}>
              <td data-label={t('common.account')} style={{ fontWeight: 600 }}>
                {r.name} {!r.balanced && <span className="badge badge-cancelled">{t('frep.check')}</span>}
              </td>
              <td data-label={t('fin.acct.opening')} style={{ textAlign: 'right' }}><Money santim={r.opening} /></td>
              {anyOpened && <td data-label={t('frep.opened')} style={{ textAlign: 'right' }}><Money santim={r.openedInPeriod} /></td>}
              <td data-label={t('fin.st.moneyIn')} style={{ textAlign: 'right' }}><Money santim={r.moneyIn} /></td>
              <td data-label={t('fin.st.moneyOut')} style={{ textAlign: 'right' }}><Money santim={r.moneyOut} /></td>
              <td data-label={t('frep.transfersIn')} style={{ textAlign: 'right' }}><Money santim={r.transfersIn} /></td>
              <td data-label={t('frep.transfersOut')} style={{ textAlign: 'right' }}><Money santim={r.transfersOut} /></td>
              <td data-label={t('frep.closing')} style={{ textAlign: 'right', fontWeight: 700 }}><Money santim={r.closing} /></td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td style={{ fontWeight: 600 }}>{t('common.total')}</td>
            <td style={{ textAlign: 'right' }}><Money santim={sum('opening')} /></td>
            {anyOpened && <td style={{ textAlign: 'right' }}><Money santim={sum('openedInPeriod')} /></td>}
            <td style={{ textAlign: 'right' }}><Money santim={sum('moneyIn')} /></td>
            <td style={{ textAlign: 'right' }}><Money santim={sum('moneyOut')} /></td>
            <td style={{ textAlign: 'right' }}><Money santim={sum('transfersIn')} /></td>
            <td style={{ textAlign: 'right' }}><Money santim={sum('transfersOut')} /></td>
            <td style={{ textAlign: 'right', fontWeight: 800 }}><Money santim={sum('closing')} /></td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
};

const EntryList: React.FC<{ entries: FinanceEntry[]; empty: string; showCreated?: boolean }> = ({ entries, empty, showCreated }) =>
  entries.length === 0 ? (
    <div className="form-hint">{empty}</div>
  ) : (
    <ul className="plain-list">
      {entries.map((e) => (
        <li key={e.id}>
          <span>
            <strong>{formatDate(e.businessDate)}</strong> · {e.reversalOfId ? t('frep.reversalOf') : ''}
            {e.kind === 'expense' ? `${e.categoryName} / ${e.subcategoryName}` : e.kind === 'income' ? e.customerName || t('frep.income') : `${e.accountName} → ${e.toAccountName}`}
            {e.description ? <span className="form-hint"> · {e.description}</span> : null}
            {e.overBudgetReason ? <span className="form-hint">{t('frep.reason', { reason: e.overBudgetReason })}</span> : null}
            {showCreated && <span className="form-hint">{t('frep.entered', { date: formatDate(e.createdAt), name: e.createdByName })}</span>}
          </span>
          <Money santim={e.amount} />
        </li>
      ))}
    </ul>
  );

const WeeklyView: React.FC = () => {
  const [week, setWeek] = useState(localDate(0));
  const { data: r, isLoading } = useQuery({ queryKey: ['finance', 'reports', 'weekly', week], queryFn: () => financeApi.getWeeklyReport(week), staleTime: 30_000 });
  if (isLoading || !r) return <div className="empty-state">{t('frep.loading')}</div>;
  const dueItems = [...r.bills.overdue, ...r.bills.dueSoon];

  return (
    <div className="page">
      <div className="report-toolbar">
        <button className="btn btn-secondary" aria-label={t('frep.prevWeek')} onClick={() => setWeek(shiftDays(r.weekStart, -7))}><ChevronLeft size={16} /></button>
        <strong>{t('frep.weekOf', { start: formatDate(r.weekStart), end: formatDate(r.weekEnd) })}</strong>
        <button className="btn btn-secondary" aria-label={t('frep.nextWeek')} onClick={() => setWeek(shiftDays(r.weekStart, 7))}><ChevronRight size={16} /></button>
        {r.revised && <span className="badge badge-on_hold" title={t('frep.revisedHint')}>{t('frep.revised')}</span>}
        <span className="form-hint">{t('frep.weekHint')}</span>
        <a className="btn btn-secondary" href={financeApi.weeklyReportCsvUrl(r.weekStart)} download style={{ marginLeft: 'auto' }}>
          <Download size={14} /> {t('common.downloadCsv')}
        </a>
      </div>

      <Section title={t('frep.accounts')}>
        <AccountsTable rows={r.accounts} />
      </Section>

      <Section title={t('frep.transfers')} count={r.transfers.length}>
        <p className="form-hint" style={{ marginBottom: '0.5rem' }}>{t('frep.transfersHint')}</p>
        <EntryList entries={r.transfers} empty={t('frep.noTransfers')} />
      </Section>

      <Section title={t('frep.spendingVsPrev')}>
        {r.spending.length === 0 ? (
          <div className="form-hint">{t('frep.noSpendingWeek')}</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table responsive-table">
              <thead>
                <tr><th>{t('common.category')}</th><th>{t('common.subcategory')}</th><th style={{ textAlign: 'right' }}>{t('frep.thisWeek')}</th><th style={{ textAlign: 'right' }}>{t('frep.previousWeek')}</th><th style={{ textAlign: 'right' }}>{t('frep.change')}</th></tr>
              </thead>
              <tbody>
                {r.spending.map((s) => (
                  <tr key={`${s.category}/${s.subcategory}`}>
                    <td data-label={t('common.category')}>{s.category}</td>
                    <td data-label={t('common.subcategory')}>{s.subcategory}</td>
                    <td data-label={t('frep.thisWeek')} style={{ textAlign: 'right' }}><Money santim={s.thisWeek} /></td>
                    <td data-label={t('frep.previousWeek')} style={{ textAlign: 'right' }}><Money santim={s.previousWeek} /></td>
                    <td data-label={t('frep.change')} style={{ textAlign: 'right' }}>{s.change > 0 ? '+' : ''}<Money santim={s.change} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2} style={{ fontWeight: 600 }}>{t('common.total')}</td>
                  <td style={{ textAlign: 'right' }}><Money santim={r.spendingTotals.thisWeek} /></td>
                  <td style={{ textAlign: 'right' }}><Money santim={r.spendingTotals.previousWeek} /></td>
                  <td style={{ textAlign: 'right' }}><Money santim={r.spendingTotals.thisWeek - r.spendingTotals.previousWeek} /></td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Section>

      <Section title={t('frep.budgetsMtd', { month: formatMonth(r.budgets.month) })}>
        <ul className="plain-list">
          {r.budgets.rows.filter((b) => b.budget !== null || b.spent !== 0).map((b) => (
            <li key={b.categoryId}>
              <span>
                <strong>{b.categoryName}</strong> {b.over && <span className="badge badge-cancelled">{t('fin.bud.over')}</span>} {b.warning && <span className="badge badge-pending">80%+</span>}
              </span>
              <span>
                <Money santim={b.spent + b.committed} /> {b.budget !== null && <span className="form-hint">{t('frep.of')} <Money santim={b.budget} /></span>}
              </span>
            </li>
          ))}
        </ul>
        <h3 className="form-label" style={{ marginTop: '1rem' }}>{t('frep.overItems')}</h3>
        <EntryList entries={r.budgets.overBudgetItems} empty={t('frep.noneMonth')} />
      </Section>

      <Section title={t('frep.billsDue', { date: formatDate(r.asOf) })} count={dueItems.length}>
        {dueItems.length === 0 ? (
          <div className="form-hint">{t('frep.nothingDue')}</div>
        ) : (
          <ul className="plain-list">
            {dueItems.map((d) => (
              <li key={d.kind === 'bill' ? d.bill.id : `${d.recurring.id}-${d.recurring.periodMonth}`}>
                <span>
                  <strong>{formatDate(d.dueDate)}</strong> · {d.kind === 'bill' ? d.bill.supplierName : `${d.recurring.name} (${formatMonth(d.recurring.periodMonth)})`}{' '}
                  {d.overdue && <span className="badge badge-cancelled">{t('fin.owed.overdue')}</span>} {d.kind === 'expected' && <span className="badge badge-pending">{t('bills.due.notEntered')}</span>}
                </span>
                {d.kind === 'bill' ? <Money santim={d.bill.remaining} /> : <span className="form-hint">{t('frep.amountNotEntered')}</span>}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={t('frep.customerBalances')}>
        <p style={{ marginBottom: '0.5rem' }}>
          {t('common.total')} <Money santim={r.customerBalances.totalOutstanding} /> <span className="form-hint">{t('frep.asOfNow')}</span>
        </p>
        <ul className="plain-list">
          {r.customerBalances.customers.map((c) => (
            <li key={c.customerId}>
              <span>{c.customerName}</span>
              <Money santim={c.outstanding} />
            </li>
          ))}
        </ul>
      </Section>

      <Section title={t('frep.pending')} count={r.pendingApprovals.length}>
        <EntryList entries={r.pendingApprovals} empty={t('frep.nothingWaiting')} showCreated />
      </Section>

      <Section title={t('frep.noReceipt')} count={r.missingReceipts.length}>
        <EntryList entries={r.missingReceipts} empty={t('frep.allReceipts')} showCreated />
      </Section>

      <Section title={t('frep.revisions')}>
        <h3 className="form-label">{r.revised ? t('frep.lateEntriesRevised') : t('frep.lateEntries')}</h3>
        <EntryList entries={r.revisions.lateEntries} empty={t('bills.due.none')} showCreated />
        <h3 className="form-label" style={{ marginTop: '1rem' }}>{t('frep.changedEarlier')}</h3>
        <EntryList entries={r.revisions.changedEarlier} empty={t('bills.due.none')} showCreated />
      </Section>
    </div>
  );
};

const MonthlyView: React.FC = () => {
  const today = localDate(0);
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [month, setMonth] = useState<string | undefined>(undefined);
  const { data: r, isLoading } = useQuery({ queryKey: ['finance', 'reports', 'monthly', year, month], queryFn: () => financeApi.getMonthlyReport(year, month), staleTime: 30_000 });
  if (isLoading || !r) return <div className="empty-state">{t('frep.loading')}</div>;

  return (
    <div className="page">
      <div className="report-toolbar">
        <button className="btn btn-secondary" aria-label={t('frep.prevYear')} onClick={() => { setYear(year - 1); setMonth(undefined); }}><ChevronLeft size={16} /></button>
        <strong>{r.year}</strong>
        <button className="btn btn-secondary" aria-label={t('frep.nextYear')} onClick={() => { setYear(year + 1); setMonth(undefined); }}><ChevronRight size={16} /></button>
        <span className="badge badge-in_production">{t('frep.cashBasis')}</span>
        <span className="form-hint">{t('frep.cashHint')}</span>
        <a className="btn btn-secondary" href={financeApi.monthlyReportCsvUrl(r.year, r.selectedMonth)} download style={{ marginLeft: 'auto' }}>
          <Download size={14} /> {t('common.downloadCsv')}
        </a>
      </div>

      <Section title={t('frep.monthlyProfit')}>
        <div className="data-table-container">
          <table className="data-table responsive-table">
            <thead>
              <tr><th>{t('common.month')}</th><th style={{ textAlign: 'right' }}>{t('fin.st.moneyIn')}</th><th style={{ textAlign: 'right' }}>{t('fin.st.moneyOut')}</th><th style={{ textAlign: 'right' }}>{t('frep.profitCash')}</th><th></th></tr>
            </thead>
            <tbody>
              {r.months.map((m) => (
                <tr key={m.month} className={m.month === r.selectedMonth ? 'row-selected' : ''} onClick={() => setMonth(m.month)} style={{ cursor: 'pointer' }}>
                  <td data-label={t('common.month')} style={{ fontWeight: 600 }}>
                    {formatMonth(m.month)} {m.revised && <span className="badge badge-on_hold" title={t('frep.monthRevisedHint')}>{t('frep.revised')}</span>}
                  </td>
                  <td data-label={t('fin.st.moneyIn')} style={{ textAlign: 'right' }}><Money santim={m.moneyIn} /></td>
                  <td data-label={t('fin.st.moneyOut')} style={{ textAlign: 'right' }}><Money santim={m.moneyOut} /></td>
                  <td data-label={t('frep.profit')} style={{ textAlign: 'right', fontWeight: 700 }}><Money santim={m.profit} /></td>
                  <td style={{ textAlign: 'right' }} className="form-hint">{m.month === r.selectedMonth ? t('frep.detailsBelow') : t('frep.details')}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td style={{ fontWeight: 600 }}>{r.year}</td>
                <td style={{ textAlign: 'right' }}><Money santim={r.yearTotals.moneyIn} /></td>
                <td style={{ textAlign: 'right' }}><Money santim={r.yearTotals.moneyOut} /></td>
                <td style={{ textAlign: 'right', fontWeight: 800 }}><Money santim={r.yearTotals.profit} /></td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Section>

      <Section title={t('frep.spendingMonth', { month: formatMonth(r.selectedMonth) })}>
        {r.spendingByCategory.length === 0 ? (
          <div className="form-hint">{t('frep.noSpendingMonth')}</div>
        ) : (
          <ul className="plain-list">
            {r.spendingByCategory.map((c) => (
              <li key={c.category} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                <span style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <strong>{c.category}</strong>
                  <Money santim={c.total} />
                </span>
                {c.subcategories.map((s) => (
                  <span key={s.subcategory} className="form-hint" style={{ display: 'flex', justifyContent: 'space-between', paddingLeft: '1rem' }}>
                    <span>{s.subcategory}</span>
                    <Money santim={s.total} />
                  </span>
                ))}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={t('frep.cashBalances', { month: formatMonth(r.selectedMonth) })}>
        <AccountsTable rows={r.accounts} />
      </Section>
    </div>
  );
};

const MarginsView: React.FC = () => {
  const today = localDate(0);
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const { data: r, isLoading, error } = useQuery({ queryKey: ['finance', 'margins', from, to], queryFn: () => costingApi.getOrderMargins(from, to), enabled: from <= to });
  return (
    <div className="glass-panel" style={{ padding: '1rem' }}>
      <div className="filter-bar">
        <label className="filter-check">{t('frep.placedFrom')} <DateInput className="form-input" aria-label={t('common.from')} value={from} onChange={(v) => setFrom(v)} /></label>
        <label className="filter-check">{t('common.dateRange.separator')} <DateInput className="form-input" aria-label={t('common.to')} value={to} onChange={(v) => setTo(v)} /></label>
        {r && <a className="btn btn-secondary" href={costingApi.orderMarginsCsvUrl(r.from, r.to)} download style={{ marginLeft: 'auto' }}>{t('common.downloadCsv')}</a>}
      </div>
      {error && <div className="form-error-banner">{(error as Error).message}</div>}
      {isLoading && <div className="empty-state">{t('common.loading')}</div>}
      {r && (
        <>
          <div className="stat-strip" style={{ marginBottom: '1rem' }}>
            {([[t('cost.revenue'), formatETB(r.totals.revenue)], [t('cost.materialCost'), formatETB(r.totals.materialCost)], [t('cost.margin'), formatETB(r.totals.margin)], [t('cost.marginPercent'), r.totals.marginPercent === null ? '—' : `${r.totals.marginPercent}%`]] as const).map(([label, value]) => (
              <div key={label} className="stat-cell"><div className="form-hint">{label}</div><div className="money" style={{ fontWeight: 700, fontSize: '1.0625rem' }}>{value}</div></div>
            ))}
          </div>
          {r.rows.length === 0 ? (
            <div className="empty-state">{t('frep.noOrders')}</div>
          ) : (
            <div className="data-table-container">
              <table className="data-table responsive-table">
                <thead>
                  <tr><th>{t('purchasing.col.ordered')}</th><th>{t('common.customer')}</th><th>{t('common.status')}</th><th style={{ textAlign: 'right' }}>{t('frep.revenue')}</th><th style={{ textAlign: 'right' }}>{t('cost.materialCost')}</th><th style={{ textAlign: 'right' }}>{t('cost.margin')}</th><th style={{ textAlign: 'right' }}>%</th></tr>
                </thead>
                <tbody>
                  {r.rows.map((m) => (
                    <tr key={m.orderId}>
                      <td data-label={t('purchasing.col.ordered')}><Link to={`/orders/${m.orderId}`} style={{ color: '#38bdf8' }}>{formatDate(m.orderDate)}</Link></td>
                      <td data-label={t('common.customer')} style={{ fontWeight: 600 }}>
                        {m.customerName}
                        {(!m.fullyCosted || m.revenueSource !== 'lines') && (
                          <div className="form-hint">{[m.revenueSource === 'none' && t('frep.notPriced'), m.revenueSource === 'legacy' && t('frep.singlePrice'), !m.fullyCosted && t('frep.partlyCosted'), m.jobs === 0 && t('frep.noJobs')].filter(Boolean).join(' · ')}</div>
                        )}
                      </td>
                      <td data-label={t('common.status')}>{statusLabel(m.status)}</td>
                      <td data-label={t('frep.revenue')} className="money" style={{ textAlign: 'right' }}>{m.revenue === null ? '—' : formatETB(m.revenue)}</td>
                      <td data-label={t('cost.materialCost')} className="money" style={{ textAlign: 'right' }}>{formatETB(m.materialCost)}</td>
                      <td data-label={t('cost.margin')} className="money" style={{ textAlign: 'right', fontWeight: 600, color: m.margin !== null && m.margin < 0 ? '#f87171' : undefined }}>{m.margin === null ? '—' : formatETB(m.margin)}</td>
                      <td data-label="%" style={{ textAlign: 'right' }}>{m.marginPercent === null ? '—' : `${m.marginPercent}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="form-hint" style={{ marginTop: '0.75rem' }}>{t('frep.marginHint')}</p>
        </>
      )}
    </div>
  );
};

export const FinanceReportsPage: React.FC = () => {
  const [tab, setTab] = useState<'weekly' | 'monthly' | 'margins'>('weekly');
  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">
            <FileSpreadsheet size={24} color="#34d399" /> {t('frep.title')}
          </h1>
          <p className="page-subtitle">{t('frep.subtitle')}</p>
        </div>
      </div>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'weekly'} className={`btn ${tab === 'weekly' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('weekly')}>{t('frep.weekly')}</button>
        <button role="tab" aria-selected={tab === 'monthly'} className={`btn ${tab === 'monthly' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('monthly')}>{t('frep.monthly')}</button>
        <button role="tab" aria-selected={tab === 'margins'} className={`btn ${tab === 'margins' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('margins')}>{t('frep.margins')}</button>
      </div>
      {tab === 'weekly' ? <WeeklyView /> : tab === 'monthly' ? <MonthlyView /> : <MarginsView />}
    </div>
  );
};
