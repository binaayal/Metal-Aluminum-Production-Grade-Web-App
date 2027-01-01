import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Download, Printer, ScrollText } from 'lucide-react';
import { formatETB } from '../../api/money';
import { localDate } from '../../api/dates';
import * as financeApi from '../../api/finance';
import { getLocale, t, type MessageKey } from '../../i18n';
import { monthRange, yearToDate } from '../../i18n/periods';
import { formatDate } from '../../i18n/format';
import { DateInput } from '../../components/common/DateInput';

// Quick ranges, all as YYYY-MM-DD in local (Addis Ababa) dates, in the calendar being shown
function ranges(): Array<[MessageKey, string, string]> {
  const today = localDate(0);
  const calendar = getLocale() === 'am' ? 'ethiopian' : 'gregorian';
  return [
    ['fin.st.thisMonth', ...monthRange(today, 0, calendar)],
    ['fin.st.lastMonth', ...monthRange(today, 1, calendar)],
    ['fin.st.thisYear', ...yearToDate(today, calendar)]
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
            <ArrowLeft size={14} /> {t('fin.st.accounts')}
          </Link>
          <h1 className="page-title">
            <ScrollText size={24} color="#38bdf8" /> {t('fin.st.title', { account: s ? s.account.name : t('fin.st.accountFallback') })}
          </h1>
          <p className="page-subtitle">{t('fin.st.subtitle')}</p>
        </div>
        {s && (
          <div className="page-actions">
            <a className="btn btn-secondary" href={financeApi.accountStatementCsvUrl(s.account.id, s.from, s.to)} download>
              <Download size={16} /> {t('common.downloadCsv')}
            </a>
            <button className="btn btn-secondary" onClick={() => window.print()}>
              <Printer size={16} /> {t('quotes.detail.print')}
            </button>
          </div>
        )}
      </div>

      <div className="filter-bar no-print">
        {ranges().map(([label, f, end]) => (
          <button key={label} className={`btn ${from === f && to === end ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setRange([f, end])}>
            {t(label)}
          </button>
        ))}
        <label className="filter-check">
          {t('common.from')} <DateInput className="form-input" aria-label={t('common.from')} value={from} onChange={(v) => setRange([v, to])} />
        </label>
        <label className="filter-check">
          {t('common.to')} <DateInput className="form-input" aria-label={t('common.to')} value={to} onChange={(v) => setRange([from, v])} />
        </label>
      </div>

      {from > to && <div className="form-error-banner">{t('fin.st.endBeforeStart')}</div>}
      {error && <div className="form-error-banner">{(error as Error).message}</div>}
      {isLoading && <div className="empty-state">{t('common.loading')}</div>}

      {s && (
        <div className="glass-panel print-doc" style={{ padding: '1.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1rem' }}>
            <div>
              <div style={{ fontWeight: 800, fontSize: '1.125rem' }}>{s.account.name}</div>
              <div className="form-hint">
                {t('fin.st.opened', { type: financeApi.ACCOUNT_TYPE_LABELS[s.account.type], date: formatDate(s.account.openingDate) })}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontWeight: 700 }}>{t('fin.st.period', { from: formatDate(s.from), to: formatDate(s.to) })}</div>
              <div className="form-hint">{t('shell.brand')}</div>
            </div>
          </div>

          {!s.balanced && (
            <div className="form-error-banner" style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <AlertTriangle size={16} /> {t('fin.st.unbalanced')}
            </div>
          )}

          <div className="stat-strip" style={{ marginBottom: '1rem' }}>
            {(
              [
                [t('fin.st.openingBalance'), s.opening],
                [t('fin.st.moneyIn'), s.moneyIn],
                [t('fin.st.moneyOut'), s.moneyOut],
                [t('fin.st.closingBalance'), s.closing]
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="stat-cell">
                <div className="form-hint">{label}</div>
                <div className="money" style={{ fontWeight: 700, fontSize: '1.0625rem' }}>{formatETB(value)}</div>
              </div>
            ))}
          </div>

          {s.lines.length === 0 ? (
            <div className="empty-state">{t('fin.st.none')}</div>
          ) : (
            <div className="data-table-container">
              <table className="data-table responsive-table">
                <thead>
                  <tr>
                    <th>{t('common.date')}</th>
                    <th>{t('fin.st.type')}</th>
                    <th>{t('fin.st.details')}</th>
                    <th style={{ textAlign: 'right' }}>{t('fin.st.in')}</th>
                    <th style={{ textAlign: 'right' }}>{t('fin.st.out')}</th>
                    <th style={{ textAlign: 'right' }}>{t('fin.acct.balance')}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td data-label={t('common.date')}>{formatDate(s.from)}</td>
                    <td data-label={t('fin.st.type')} colSpan={4} className="form-hint">{t('fin.st.broughtForward')}</td>
                    <td data-label={t('fin.acct.balance')} className="money" style={{ textAlign: 'right', fontWeight: 600 }}>{formatETB(s.opening)}</td>
                  </tr>
                  {s.lines.map((l, i) => (
                    <tr key={l.entryId ?? `opening-${i}`}>
                      <td data-label={t('common.date')}>{formatDate(l.date)}</td>
                      <td data-label={t('fin.st.type')} style={{ fontWeight: 600 }}>{l.type}</td>
                      <td data-label={t('fin.st.details')}>
                        {l.detail}
                        {l.note && <div className="form-hint">{l.note}</div>}
                      </td>
                      <td data-label={t('fin.st.in')} className="money" style={{ textAlign: 'right', color: l.moneyIn ? '#34d399' : undefined }}>{l.moneyIn ? formatETB(l.moneyIn) : ''}</td>
                      <td data-label={t('fin.st.out')} className="money" style={{ textAlign: 'right', color: l.moneyOut ? '#f87171' : undefined }}>{l.moneyOut ? formatETB(l.moneyOut) : ''}</td>
                      <td data-label={t('fin.acct.balance')} className="money" style={{ textAlign: 'right', fontWeight: 600 }}>{formatETB(l.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {s.currentBalance !== null && s.to < localDate(0) && (
            <p className="form-hint no-print" style={{ marginTop: '0.75rem' }}>{t('fin.st.today', { amount: formatETB(s.currentBalance) })}</p>
          )}
        </div>
      )}
    </div>
  );
};
