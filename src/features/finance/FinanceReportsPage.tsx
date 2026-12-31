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
            <th>Account</th>
            <th style={{ textAlign: 'right' }}>Opening</th>
            {anyOpened && <th style={{ textAlign: 'right' }}>Opened</th>}
            <th style={{ textAlign: 'right' }}>Money in</th>
            <th style={{ textAlign: 'right' }}>Money out</th>
            <th style={{ textAlign: 'right' }}>Transfers in</th>
            <th style={{ textAlign: 'right' }}>Transfers out</th>
            <th style={{ textAlign: 'right' }}>Closing</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.accountId}>
              <td data-label="Account" style={{ fontWeight: 600 }}>
                {r.name} {!r.balanced && <span className="badge badge-cancelled">check</span>}
              </td>
              <td data-label="Opening" style={{ textAlign: 'right' }}><Money santim={r.opening} /></td>
              {anyOpened && <td data-label="Opened" style={{ textAlign: 'right' }}><Money santim={r.openedInPeriod} /></td>}
              <td data-label="Money in" style={{ textAlign: 'right' }}><Money santim={r.moneyIn} /></td>
              <td data-label="Money out" style={{ textAlign: 'right' }}><Money santim={r.moneyOut} /></td>
              <td data-label="Transfers in" style={{ textAlign: 'right' }}><Money santim={r.transfersIn} /></td>
              <td data-label="Transfers out" style={{ textAlign: 'right' }}><Money santim={r.transfersOut} /></td>
              <td data-label="Closing" style={{ textAlign: 'right', fontWeight: 700 }}><Money santim={r.closing} /></td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td style={{ fontWeight: 600 }}>Total</td>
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
            <strong>{e.businessDate}</strong> · {e.reversalOfId ? 'reversal of ' : ''}
            {e.kind === 'expense' ? `${e.categoryName} / ${e.subcategoryName}` : e.kind === 'income' ? e.customerName || 'income' : `${e.accountName} → ${e.toAccountName}`}
            {e.description ? <span className="form-hint"> · {e.description}</span> : null}
            {e.overBudgetReason ? <span className="form-hint"> · reason: {e.overBudgetReason}</span> : null}
            {showCreated && <span className="form-hint"> · entered {new Date(e.createdAt).toLocaleDateString()} by {e.createdByName}</span>}
          </span>
          <Money santim={e.amount} />
        </li>
      ))}
    </ul>
  );

const WeeklyView: React.FC = () => {
  const [week, setWeek] = useState(localDate(0));
  const { data: r, isLoading } = useQuery({ queryKey: ['finance', 'reports', 'weekly', week], queryFn: () => financeApi.getWeeklyReport(week), staleTime: 30_000 });
  if (isLoading || !r) return <div className="empty-state">Loading report...</div>;
  const dueItems = [...r.bills.overdue, ...r.bills.dueSoon];

  return (
    <div className="page">
      <div className="report-toolbar">
        <button className="btn btn-secondary" aria-label="Previous week" onClick={() => setWeek(shiftDays(r.weekStart, -7))}><ChevronLeft size={16} /></button>
        <strong>
          Week of {r.weekStart} to {r.weekEnd}
        </strong>
        <button className="btn btn-secondary" aria-label="Next week" onClick={() => setWeek(shiftDays(r.weekStart, 7))}><ChevronRight size={16} /></button>
        {r.revised && <span className="badge badge-on_hold" title="Entries dated this week were entered after it ended">Revised</span>}
        <span className="form-hint">Monday–Sunday, Addis Ababa time</span>
        <a className="btn btn-secondary" href={financeApi.weeklyReportCsvUrl(r.weekStart)} download style={{ marginLeft: 'auto' }}>
          <Download size={14} /> CSV
        </a>
      </div>

      <Section title="Accounts">
        <AccountsTable rows={r.accounts} />
      </Section>

      <Section title="Transfers between accounts" count={r.transfers.length}>
        <p className="form-hint" style={{ marginBottom: '0.5rem' }}>Shown separately: a transfer is neither money in nor money out.</p>
        <EntryList entries={r.transfers} empty="No transfers this week." />
      </Section>

      <Section title="Spending by category, against the previous week">
        {r.spending.length === 0 ? (
          <div className="form-hint">No spending this week or last.</div>
        ) : (
          <div className="data-table-container">
            <table className="data-table responsive-table">
              <thead>
                <tr><th>Category</th><th>Subcategory</th><th style={{ textAlign: 'right' }}>This week</th><th style={{ textAlign: 'right' }}>Previous week</th><th style={{ textAlign: 'right' }}>Change</th></tr>
              </thead>
              <tbody>
                {r.spending.map((s) => (
                  <tr key={`${s.category}/${s.subcategory}`}>
                    <td data-label="Category">{s.category}</td>
                    <td data-label="Subcategory">{s.subcategory}</td>
                    <td data-label="This week" style={{ textAlign: 'right' }}><Money santim={s.thisWeek} /></td>
                    <td data-label="Previous week" style={{ textAlign: 'right' }}><Money santim={s.previousWeek} /></td>
                    <td data-label="Change" style={{ textAlign: 'right' }}>{s.change > 0 ? '+' : ''}<Money santim={s.change} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2} style={{ fontWeight: 600 }}>Total</td>
                  <td style={{ textAlign: 'right' }}><Money santim={r.spendingTotals.thisWeek} /></td>
                  <td style={{ textAlign: 'right' }}><Money santim={r.spendingTotals.previousWeek} /></td>
                  <td style={{ textAlign: 'right' }}><Money santim={r.spendingTotals.thisWeek - r.spendingTotals.previousWeek} /></td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Section>

      <Section title={`Budgets, month to date (${r.budgets.month})`}>
        <ul className="plain-list">
          {r.budgets.rows.filter((b) => b.budget !== null || b.spent !== 0).map((b) => (
            <li key={b.categoryId}>
              <span>
                <strong>{b.categoryName}</strong> {b.over && <span className="badge badge-cancelled">Over</span>} {b.warning && <span className="badge badge-pending">80%+</span>}
              </span>
              <span>
                <Money santim={b.spent + b.committed} /> {b.budget !== null && <span className="form-hint">of <Money santim={b.budget} /></span>}
              </span>
            </li>
          ))}
        </ul>
        <h3 className="form-label" style={{ marginTop: '1rem' }}>Over-budget items and their reasons</h3>
        <EntryList entries={r.budgets.overBudgetItems} empty="None this month." />
      </Section>

      <Section title={`Bills overdue and due in the next 7 days (as of ${r.asOf})`} count={dueItems.length}>
        {dueItems.length === 0 ? (
          <div className="form-hint">Nothing due.</div>
        ) : (
          <ul className="plain-list">
            {dueItems.map((d) => (
              <li key={d.kind === 'bill' ? d.bill.id : `${d.recurring.id}-${d.recurring.periodMonth}`}>
                <span>
                  <strong>{d.dueDate}</strong> · {d.kind === 'bill' ? d.bill.supplierName : `${d.recurring.name} (${d.recurring.periodMonth})`}{' '}
                  {d.overdue && <span className="badge badge-cancelled">Overdue</span>} {d.kind === 'expected' && <span className="badge badge-pending">Not entered</span>}
                </span>
                {d.kind === 'bill' ? <Money santim={d.bill.remaining} /> : <span className="form-hint">amount not entered</span>}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Customer balances outstanding">
        <p style={{ marginBottom: '0.5rem' }}>
          Total <Money santim={r.customerBalances.totalOutstanding} /> <span className="form-hint">(as of now)</span>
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

      <Section title="Expenses pending approval" count={r.pendingApprovals.length}>
        <EntryList entries={r.pendingApprovals} empty="Nothing waiting." showCreated />
      </Section>

      <Section title="Approved expenses with no receipt" count={r.missingReceipts.length}>
        <EntryList entries={r.missingReceipts} empty="Every expense this week has a receipt." showCreated />
      </Section>

      <Section title="Revisions">
        <h3 className="form-label">Entered after this week ended{r.revised ? ' (this week is revised)' : ''}</h3>
        <EntryList entries={r.revisions.lateEntries} empty="None." showCreated />
        <h3 className="form-label" style={{ marginTop: '1rem' }}>Entered this week, dated in an earlier week (those weeks are revised)</h3>
        <EntryList entries={r.revisions.changedEarlier} empty="None." showCreated />
      </Section>
    </div>
  );
};

const MonthlyView: React.FC = () => {
  const today = localDate(0);
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [month, setMonth] = useState<string | undefined>(undefined);
  const { data: r, isLoading } = useQuery({ queryKey: ['finance', 'reports', 'monthly', year, month], queryFn: () => financeApi.getMonthlyReport(year, month), staleTime: 30_000 });
  if (isLoading || !r) return <div className="empty-state">Loading report...</div>;

  return (
    <div className="page">
      <div className="report-toolbar">
        <button className="btn btn-secondary" aria-label="Previous year" onClick={() => { setYear(year - 1); setMonth(undefined); }}><ChevronLeft size={16} /></button>
        <strong>{r.year}</strong>
        <button className="btn btn-secondary" aria-label="Next year" onClick={() => { setYear(year + 1); setMonth(undefined); }}><ChevronRight size={16} /></button>
        <span className="badge badge-in_production">Cash basis</span>
        <span className="form-hint">Money received minus money paid. Transfers are excluded.</span>
        <a className="btn btn-secondary" href={financeApi.monthlyReportCsvUrl(r.year, r.selectedMonth)} download style={{ marginLeft: 'auto' }}>
          <Download size={14} /> CSV
        </a>
      </div>

      <Section title="Monthly profit (cash basis)">
        <div className="data-table-container">
          <table className="data-table responsive-table">
            <thead>
              <tr><th>Month</th><th style={{ textAlign: 'right' }}>Money in</th><th style={{ textAlign: 'right' }}>Money out</th><th style={{ textAlign: 'right' }}>Profit (cash basis)</th><th></th></tr>
            </thead>
            <tbody>
              {r.months.map((m) => (
                <tr key={m.month} className={m.month === r.selectedMonth ? 'row-selected' : ''} onClick={() => setMonth(m.month)} style={{ cursor: 'pointer' }}>
                  <td data-label="Month" style={{ fontWeight: 600 }}>
                    {m.month} {m.revised && <span className="badge badge-on_hold" title="Changed by entries made after the month ended">Revised</span>}
                  </td>
                  <td data-label="Money in" style={{ textAlign: 'right' }}><Money santim={m.moneyIn} /></td>
                  <td data-label="Money out" style={{ textAlign: 'right' }}><Money santim={m.moneyOut} /></td>
                  <td data-label="Profit" style={{ textAlign: 'right', fontWeight: 700 }}><Money santim={m.profit} /></td>
                  <td style={{ textAlign: 'right' }} className="form-hint">{m.month === r.selectedMonth ? 'details below' : 'details'}</td>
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

      <Section title={`Spending by category, ${r.selectedMonth}`}>
        {r.spendingByCategory.length === 0 ? (
          <div className="form-hint">No spending this month.</div>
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

      <Section title={`Cash balances, ${r.selectedMonth}`}>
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
        <label className="filter-check">Orders placed from <input type="date" className="form-input" aria-label="From" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="filter-check">to <input type="date" className="form-input" aria-label="To" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        {r && <a className="btn btn-secondary" href={costingApi.orderMarginsCsvUrl(r.from, r.to)} download style={{ marginLeft: 'auto' }}>CSV</a>}
      </div>
      {error && <div className="form-error-banner">{(error as Error).message}</div>}
      {isLoading && <div className="empty-state">Loading…</div>}
      {r && (
        <>
          <div className="stat-strip" style={{ marginBottom: '1rem' }}>
            {([['Revenue excl. VAT', formatETB(r.totals.revenue)], ['Material cost', formatETB(r.totals.materialCost)], ['Margin', formatETB(r.totals.margin)], ['Margin %', r.totals.marginPercent === null ? '—' : `${r.totals.marginPercent}%`]] as const).map(([label, value]) => (
              <div key={label} className="stat-cell"><div className="form-hint">{label}</div><div className="money" style={{ fontWeight: 700, fontSize: '1.0625rem' }}>{value}</div></div>
            ))}
          </div>
          {r.rows.length === 0 ? (
            <div className="empty-state">No orders placed in this period.</div>
          ) : (
            <div className="data-table-container">
              <table className="data-table responsive-table">
                <thead>
                  <tr><th>Ordered</th><th>Customer</th><th>Status</th><th style={{ textAlign: 'right' }}>Revenue</th><th style={{ textAlign: 'right' }}>Material cost</th><th style={{ textAlign: 'right' }}>Margin</th><th style={{ textAlign: 'right' }}>%</th></tr>
                </thead>
                <tbody>
                  {r.rows.map((m) => (
                    <tr key={m.orderId}>
                      <td data-label="Ordered"><Link to={`/orders/${m.orderId}`} style={{ color: '#38bdf8' }}>{m.orderDate}</Link></td>
                      <td data-label="Customer" style={{ fontWeight: 600 }}>
                        {m.customerName}
                        {(!m.fullyCosted || m.revenueSource !== 'lines') && (
                          <div className="form-hint">{[m.revenueSource === 'none' && 'not priced', m.revenueSource === 'legacy' && 'single price', !m.fullyCosted && 'partly costed', m.jobs === 0 && 'no jobs yet'].filter(Boolean).join(' · ')}</div>
                        )}
                      </td>
                      <td data-label="Status">{m.status}</td>
                      <td data-label="Revenue" className="money" style={{ textAlign: 'right' }}>{m.revenue === null ? '—' : formatETB(m.revenue)}</td>
                      <td data-label="Material cost" className="money" style={{ textAlign: 'right' }}>{formatETB(m.materialCost)}</td>
                      <td data-label="Margin" className="money" style={{ textAlign: 'right', fontWeight: 600, color: m.margin !== null && m.margin < 0 ? '#f87171' : undefined }}>{m.margin === null ? '—' : formatETB(m.margin)}</td>
                      <td data-label="%" style={{ textAlign: 'right' }}>{m.marginPercent === null ? '—' : `${m.marginPercent}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="form-hint" style={{ marginTop: '0.75rem' }}>Material cost only (no labour or overheads). Cancelled orders are left out; totals cover priced orders.</p>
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
            <FileSpreadsheet size={24} color="#34d399" /> Finance Reports
          </h1>
          <p className="page-subtitle">Weekly report and monthly cash-basis profit. Every report exports to CSV.</p>
        </div>
      </div>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'weekly'} className={`btn ${tab === 'weekly' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('weekly')}>Weekly</button>
        <button role="tab" aria-selected={tab === 'monthly'} className={`btn ${tab === 'monthly' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('monthly')}>Monthly</button>
        <button role="tab" aria-selected={tab === 'margins'} className={`btn ${tab === 'margins' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('margins')}>Margin per order</button>
      </div>
      {tab === 'weekly' ? <WeeklyView /> : tab === 'monthly' ? <MonthlyView /> : <MarginsView />}
    </div>
  );
};
