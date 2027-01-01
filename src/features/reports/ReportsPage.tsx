import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { BarChart3, Boxes, Calendar, Hammer, ShoppingBag, TrendingUp } from 'lucide-react';
import * as reportsApi from '../../api/reports';
import type { GroupBy, ReportRange } from '../../api/reports';
import * as inventoryApi from '../../api/inventory';
import * as ordersApi from '../../api/orders';
import { localDate } from '../../api/dates';
import { t, type MessageKey } from '../../i18n';
import { formatPeriod } from '../../i18n/format';
import { DateInput } from '../../components/common/DateInput';

const PRESETS: Array<{ days: number; label: MessageKey; groupBy: GroupBy }> = [
  { days: 30, label: 'reports.preset.30', groupBy: 'day' },
  { days: 90, label: 'reports.preset.90', groupBy: 'week' },
  { days: 365, label: 'reports.preset.365', groupBy: 'month' }
];

const tooltipStyle = { backgroundColor: '#1e293b', borderColor: '#334155', borderRadius: '8px', color: '#fff' };

// One "filter by" dropdown per chart (FR-6.4)
const FilterSelect: React.FC<{
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ id: string; name: string }>;
}> = ({ label, value, onChange, options }) => (
  <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
    {label}
    <select className="form-select" value={value} onChange={(e) => onChange(e.target.value)} style={{ width: '200px' }}>
      <option value="">{t('common.all')}</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  </label>
);

export const ReportsPage: React.FC = () => {
  const [preset, setPreset] = useState<number | 'custom'>(30);
  const [customFrom, setCustomFrom] = useState(localDate(-30));
  const [customTo, setCustomTo] = useState(localDate(0));
  const [groupBy, setGroupBy] = useState<GroupBy>('day');
  const [finishedGoodId, setFinishedGoodId] = useState('');
  const [itemId, setItemId] = useState('');
  const [customerId, setCustomerId] = useState('');

  const range: ReportRange =
    preset === 'custom' ? { from: customFrom, to: customTo, groupBy } : { from: localDate(-preset), to: localDate(0), groupBy };
  const rangeValid = range.from <= range.to;

  const choosePreset = (p: (typeof PRESETS)[number]) => {
    setPreset(p.days);
    setGroupBy(p.groupBy); // sensible default granularity; still adjustable
  };

  // Filter options
  const { data: itemsData } = useQuery({
    queryKey: ['inventory', 'report-filter-options'],
    queryFn: () => inventoryApi.getInventoryItems({ limit: 200 }),
    staleTime: 60_000
  });
  const { data: customers = [] } = useQuery({
    queryKey: ['customers'],
    queryFn: () => ordersApi.getCustomers(),
    staleTime: 60_000
  });
  const allItems = itemsData?.items || [];
  const finishedGoods = allItems.filter((i) => i.itemType === 'finished_good');

  const { data: prodReport } = useQuery({
    queryKey: ['reports', 'production', range, finishedGoodId],
    queryFn: () => reportsApi.getProductionReport(range, finishedGoodId || undefined),
    enabled: rangeValid,
    staleTime: 60_000 // 1 minute — trend data refreshes on revisit
  });

  const { data: invReport } = useQuery({
    queryKey: ['reports', 'inventory', range, itemId],
    queryFn: () => reportsApi.getInventoryReport(range, itemId || undefined),
    enabled: rangeValid,
    staleTime: 60_000
  });

  const { data: orderReport } = useQuery({
    queryKey: ['reports', 'orders', range, customerId],
    queryFn: () => reportsApi.getOrderReport(range, customerId || undefined),
    enabled: rangeValid,
    staleTime: 60_000
  });

  const prodSeries = prodReport?.series || [];
  const invSeries = invReport?.series || [];
  const orderSeries = orderReport?.series || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
      {/* Header & Filter Controls */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 700, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
            <BarChart3 size={24} color="#38bdf8" /> {t('reports.title')}
          </h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem', marginTop: '0.25rem' }}>
            {t('reports.subtitle')}
          </p>
        </div>

        {/* Date Range + Granularity (FR-6.1: 30/90/365 days or a custom range) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', backgroundColor: 'var(--bg-surface)', padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)' }}>
          <Calendar size={16} color="var(--text-muted)" />
          <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>{t('reports.period')}</span>
          {PRESETS.map((p) => (
            <button
              key={p.days}
              onClick={() => choosePreset(p)}
              className={`btn ${preset === p.days ? 'btn-primary' : 'btn-ghost'}`}
              style={{ padding: '0.25rem 0.625rem', fontSize: '0.75rem' }}
            >
              {t(p.label)}
            </button>
          ))}
          <button
            onClick={() => setPreset('custom')}
            className={`btn ${preset === 'custom' ? 'btn-primary' : 'btn-ghost'}`}
            style={{ padding: '0.25rem 0.625rem', fontSize: '0.75rem' }}
          >
            {t('reports.custom')}
          </button>
          {preset === 'custom' && (
            <>
              <DateInput className="form-input" aria-label={t('reports.fromDate')} value={customFrom} max={customTo} onChange={(v) => setCustomFrom(v)} style={{ width: '150px', padding: '0.25rem 0.5rem' }} />
              <span style={{ color: 'var(--text-dim)' }}>{t('common.dateRange.separator')}</span>
              <DateInput className="form-input" aria-label={t('reports.toDate')} value={customTo} min={customFrom} onChange={(v) => setCustomTo(v)} style={{ width: '150px', padding: '0.25rem 0.5rem' }} />
            </>
          )}
          <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginLeft: '0.5rem' }}>{t('reports.groupBy')}</span>
          <select className="form-select" aria-label={t('reports.groupByLabel')} value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)} style={{ width: '110px', padding: '0.25rem 0.5rem' }}>
            <option value="day">{t('common.day')}</option>
            <option value="week">{t('common.week')}</option>
            <option value="month">{t('common.month')}</option>
          </select>
        </div>
      </div>

      {!rangeValid && (
        <div style={{ padding: '0.75rem', backgroundColor: 'rgba(244,63,94,0.15)', color: '#f87171', borderRadius: 'var(--radius-md)', fontSize: '0.8125rem' }}>
          {t('reports.rangeInvalid')}
        </div>
      )}

      {/* Chart 1: Production Trends (FR-6.1) */}
      <div className="glass-panel" style={{ padding: '1.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.5rem' }}>
          <div>
            <h2 style={{ fontSize: '1.125rem', fontWeight: 600, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Hammer size={20} color="#38bdf8" /> {t('reports.prod.title')}
            </h2>
            <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
              {t('reports.prod.subtitle')}
            </div>
          </div>
          <FilterSelect label={t('reports.prod.filter')} value={finishedGoodId} onChange={setFinishedGoodId} options={finishedGoods} />
        </div>

        <div style={{ width: '100%', height: 320 }}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={prodSeries}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.1)" />
              <XAxis dataKey="period" stroke="#94a3b8" fontSize={12} tickFormatter={formatPeriod} />
              <YAxis yAxisId="left" stroke="#94a3b8" fontSize={12} />
              <YAxis yAxisId="right" orientation="right" stroke="#34d399" fontSize={12} />
              <Tooltip contentStyle={tooltipStyle} labelFormatter={(label) => formatPeriod(String(label))} />
              <Legend />
              <Bar yAxisId="left" dataKey="unitsProduced" name={t('reports.prod.units')} fill="#38bdf8" radius={[4, 4, 0, 0]} />
              <Bar yAxisId="left" dataKey="jobsCompleted" name={t('reports.prod.completed')} fill="#818cf8" radius={[4, 4, 0, 0]} />
              <Bar yAxisId="left" dataKey="onHoldCount" name={t('reports.prod.onHold')} fill="#fb923c" radius={[4, 4, 0, 0]} />
              <Line yAxisId="right" type="monotone" dataKey="avgCompletionDays" name={t('reports.prod.avgDays')} stroke="#34d399" strokeWidth={2} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Chart 2: Inventory Material Balance Trends (FR-6.2) */}
      <div className="glass-panel" style={{ padding: '1.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.5rem' }}>
          <div>
            <h2 style={{ fontSize: '1.125rem', fontWeight: 600, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Boxes size={20} color="#c084fc" /> {t('reports.inv.title')}
            </h2>
            <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
              {t('reports.inv.subtitle')}
            </div>
          </div>
          <FilterSelect label={t('reports.inv.filter')} value={itemId} onChange={setItemId} options={allItems} />
        </div>

        <div style={{ width: '100%', height: 320 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={invSeries}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.1)" />
              <XAxis dataKey="period" stroke="#94a3b8" fontSize={12} tickFormatter={formatPeriod} />
              <YAxis stroke="#94a3b8" fontSize={12} />
              <Tooltip contentStyle={tooltipStyle} labelFormatter={(label) => formatPeriod(String(label))} />
              <Legend />
              <Line type="monotone" dataKey="received" name={t('reports.inv.received')} stroke="#34d399" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="consumed" name={t('reports.inv.consumed')} stroke="#f87171" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="netChange" name={t('reports.inv.net')} stroke="#38bdf8" strokeWidth={2} strokeDasharray="5 5" dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Chart 3: Order Fulfillment Rate Trends (FR-6.3) */}
      <div className="glass-panel" style={{ padding: '1.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.5rem' }}>
          <div>
            <h2 style={{ fontSize: '1.125rem', fontWeight: 600, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <ShoppingBag size={20} color="#fbbf24" /> {t('reports.orders.title')}
            </h2>
            <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
              {t('reports.orders.subtitle')}
            </div>
          </div>
          <FilterSelect label={t('reports.orders.filter')} value={customerId} onChange={setCustomerId} options={customers} />
        </div>

        <div style={{ width: '100%', height: 320 }}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={orderSeries}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.1)" />
              <XAxis dataKey="period" stroke="#94a3b8" fontSize={12} tickFormatter={formatPeriod} />
              <YAxis yAxisId="left" stroke="#94a3b8" fontSize={12} />
              <YAxis yAxisId="right" orientation="right" domain={[0, 100]} stroke="#fbbf24" fontSize={12} unit="%" />
              <Tooltip contentStyle={tooltipStyle} labelFormatter={(label) => formatPeriod(String(label))} />
              <Legend />
              <Bar yAxisId="left" dataKey="orderCount" name={t('reports.orders.volume')} fill="#818cf8" radius={[4, 4, 0, 0]} />
              <Bar yAxisId="left" dataKey="cancelledCount" name={t('reports.orders.cancelled')} fill="#f87171" radius={[4, 4, 0, 0]} />
              <Line yAxisId="right" type="monotone" dataKey="onTimeRate" name={t('reports.orders.onTime')} stroke="#fbbf24" strokeWidth={3} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};
