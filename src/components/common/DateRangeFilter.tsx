import React from 'react';
import { Calendar, X } from 'lucide-react';
import { t } from '../../i18n';

interface DateRangeFilterProps {
  label: string;
  from: string; // YYYY-MM-DD or ''
  to: string; // YYYY-MM-DD or ''
  onChange: (range: { from: string; to: string }) => void;
}

// Inclusive local-date range for list filters (FR-5.2); empty means unbounded
export const DateRangeFilter: React.FC<DateRangeFilterProps> = ({ label, from, to, onChange }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
    <Calendar size={16} color="var(--text-muted)" />
    <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>{label}</span>
    <input type="date" className="form-input" aria-label={t('common.dateRange.from', { label })} value={from} max={to || undefined} onChange={(e) => onChange({ from: e.target.value, to })} style={{ width: '150px' }} />
    <span style={{ color: 'var(--text-dim)' }}>{t('common.dateRange.separator')}</span>
    <input type="date" className="form-input" aria-label={t('common.dateRange.to', { label })} value={to} min={from || undefined} onChange={(e) => onChange({ from, to: e.target.value })} style={{ width: '150px' }} />
    {(from || to) && (
      <button className="btn btn-ghost" onClick={() => onChange({ from: '', to: '' })} aria-label={t('common.dateRange.clear')} style={{ padding: '0.25rem' }}>
        <X size={14} />
      </button>
    )}
  </div>
);
