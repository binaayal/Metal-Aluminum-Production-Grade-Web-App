import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Download, Printer, ScrollText } from 'lucide-react';
import { formatETB } from '../../api/money';
import { localDate } from '../../api/dates';
import * as financeApi from '../../api/finance';

// Quick ranges, all as YYYY-MM-DD in local (Addis Ababa) dates
function ranges(): Array<[string, string, string]> {
  const today = localDate(0);
  const [y, m] = today.split('-').map(Number);
  const pad = (n: number) => String(n).padStart(2, '0');
  const lastMonthEnd = new Date(Date.UTC(y, m - 1, 0));
  const lastMonthStart = `${lastMonthEnd.getUTCFullYear()}-${pad(lastMonthEnd.getUTCMonth() + 1)}-01`;
  return [
    ['This month', `${y}-${pad(m)}-01`, today],
    ['Last month', lastMonthStart, lastMonthEnd.toISOString().slice(0, 10)],
    ['This year', `${y}-01-01`, today]
  ];
}

export const AccountStatementPage: React.FC = () => {
  const { accountId } = useParams<{ accountId: string }>();
  const [[from, to], setRange] = useState<[string, string]>(() => [ranges()[0][1], ranges()[0][2]]);
  const { data: s, error, isLoading } = useQuery({
    queryKey: ['finance', 'statement', accountId, from, to],
    queryFn: () => financeApi.getAccountStatement(accountId!, from, to),
    enabled: !!accountId && !!from && !!to && from <= to
  });

  return (
    <div className="page">
      <div className="page-header no-print">
        <div>
          <Link to="/finance/accounts" className="btn btn-ghost" style={{ padding: '0.25rem 0.5rem', marginBottom: '0.5rem' }}>
            <ArrowLeft size={14} /> Accounts
          </Link>
          <h1 className="page-title">
            <ScrollText size={24} color="#38bdf8" /> {s ? s.account.name : 'Account'} statement
          </h1>
          <p className="page-subtitle">Opening balance, every posted movement with a running balance, and the closing balance.</p>
        </div>
        {s && (
          <div className="page-actions">
            <a className="btn btn-secondary" href={financeApi.accountStatementCsvUrl(s.account.id, s.from, s.to)} download>
              <Download size={16} /> CSV
            </a>
            <button className="btn btn-secondary" onClick={() => window.print()}>
              <Printer size={16} /> Print / PDF
            </button>
          </div>
        )}
      </div>

      <div className="filter-bar no-print">
        {ranges().map(([label, f, t]) => (
          <button key={label} className={`btn ${from === f && to === t ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setRange([f, t])}>
            {label}
          </button>
        ))}
        <label className="filter-check">
          From <input type="date" className="form-input" aria-label="From" value={from} onChange={(e) => setRange([e.target.value, to])} />
        </label>
        <label className="filter-check">
          To <input type="date" className="form-input" aria-label="To" value={to} onChange={(e) => setRange([from, e.target.value])} />
        </label>
      </div>

      {from > to && <div className="form-error-banner">The end date is before the start date.</div>}
      {error && <div className="form-error-banner">{(error as Error).message}</div>}
      {isLoading && <div className="empty-state">Loading…</div>}

      {s && (
        <div className="glass-panel print-doc" style={{ padding: '1.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1rem' }}>
            <div>
              <div style={{ fontWeight: 800, fontSize: '1.125rem' }}>{s.account.name}</div>
              <div className="form-hint">
                {financeApi.ACCOUNT_TYPE_LABELS[s.account.type]} · opened {s.account.openingDate}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontWeight: 700 }}>Statement {s.from} to {s.to}</div>
              <div className="form-hint">METAL &amp; ALUMINUM WORKS</div>
            </div>
          </div>

          {!s.balanced && (
            <div className="form-error-banner" style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <AlertTriangle size={16} /> The lines don't add up to the closing balance. Don't rely on this statement; report it.
            </div>
          )}

          <div className="stat-strip" style={{ marginBottom: '1rem' }}>
            {(
              [
                ['Opening balance', s.opening],
                ['Money in', s.moneyIn],
                ['Money out', s.moneyOut],
                ['Closing balance', s.closing]
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="stat-cell">
                <div className="form-hint">{label}</div>
                <div className="money" style={{ fontWeight: 700, fontSize: '1.0625rem' }}>{formatETB(value)}</div>
              </div>
            ))}
          </div>

          {s.lines.length === 0 ? (
            <div className="empty-state">No movements in this period.</div>
          ) : (
            <div className="data-table-container">
              <table className="data-table responsive-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Details</th>
                    <th style={{ textAlign: 'right' }}>In</th>
                    <th style={{ textAlign: 'right' }}>Out</th>
                    <th style={{ textAlign: 'right' }}>Balance</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td data-label="Date">{s.from}</td>
                    <td data-label="Type" colSpan={4} className="form-hint">Brought forward</td>
                    <td data-label="Balance" className="money" style={{ textAlign: 'right', fontWeight: 600 }}>{formatETB(s.opening)}</td>
                  </tr>
                  {s.lines.map((l, i) => (
                    <tr key={l.entryId ?? `opening-${i}`}>
                      <td data-label="Date">{l.date}</td>
                      <td data-label="Type" style={{ fontWeight: 600 }}>{l.type}</td>
                      <td data-label="Details">
                        {l.detail}
                        {l.note && <div className="form-hint">{l.note}</div>}
                      </td>
                      <td data-label="In" className="money" style={{ textAlign: 'right', color: l.moneyIn ? '#34d399' : undefined }}>{l.moneyIn ? formatETB(l.moneyIn) : ''}</td>
                      <td data-label="Out" className="money" style={{ textAlign: 'right', color: l.moneyOut ? '#f87171' : undefined }}>{l.moneyOut ? formatETB(l.moneyOut) : ''}</td>
                      <td data-label="Balance" className="money" style={{ textAlign: 'right', fontWeight: 600 }}>{formatETB(l.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {s.currentBalance !== null && s.to < localDate(0) && (
            <p className="form-hint no-print" style={{ marginTop: '0.75rem' }}>Balance today: {formatETB(s.currentBalance)}</p>
          )}
        </div>
      )}
    </div>
  );
};
