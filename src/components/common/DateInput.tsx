import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { t, useLocale } from '../../i18n';
import { ETHIOPIAN_MONTHS, daysInEthiopianMonth, fromEthiopian, toEthiopian } from '../../i18n/calendar';
import { formatDate, formatMonth } from '../../i18n/format';

// A date field. The value is always Gregorian YYYY-MM-DD ('' when empty), whatever is shown.
// English: the browser's date picker. Amharic: day / month / year in the Ethiopian calendar,
// with the Gregorian date beside it. A button switches to the Gregorian picker (handy when
// copying from a bank statement); the choice is remembered on this device for every date field.

interface DateInputProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  required?: boolean;
  'aria-label'?: string;
  className?: string;
  style?: React.CSSProperties;
}

// ── Which calendar to type dates in (Amharic only) ──

type Entry = 'ethiopian' | 'gregorian';
const ENTRY_KEY = 'dateEntry';
const entryListeners = new Set<() => void>();
let entry: Entry = (() => {
  try {
    return localStorage.getItem(ENTRY_KEY) === 'gregorian' ? 'gregorian' : 'ethiopian';
  } catch {
    return 'ethiopian';
  }
})();
function setEntry(next: Entry) {
  entry = next;
  try {
    localStorage.setItem(ENTRY_KEY, next);
  } catch {
    // storage unavailable: the choice lasts for this page only
  }
  entryListeners.forEach((listener) => listener());
}
const useEntry = () =>
  useSyncExternalStore(
    (listener) => {
      entryListeners.add(listener);
      return () => entryListeners.delete(listener);
    },
    () => entry,
    () => entry
  );

// ── Ethiopian parts ↔ value (exported for tests) ──

export interface Parts {
  day: string;
  month: string;
  year: string;
}

export function partsOf(value: string): Parts {
  const e = value ? toEthiopian(value) : null;
  return e ? { day: String(e.day), month: String(e.month), year: String(e.year) } : { day: '', month: '', year: '' };
}

/** The Gregorian value the parts stand for: a date, '' when nothing is chosen, null when incomplete. */
export function valueOf(parts: Parts): string | null {
  if (!parts.day && !parts.month && !parts.year) return '';
  if (!parts.day || !parts.month || !/^\d{4}$/.test(parts.year)) return null;
  return fromEthiopian({ year: Number(parts.year), month: Number(parts.month), day: Number(parts.day) });
}

/** What is wrong with a value for min / max, in the current language, or ''. */
export function rangeProblem(value: string, min?: string, max?: string): string {
  if (!value) return '';
  if (min && value < min) return t('date.notBefore', { date: formatDate(min) });
  if (max && value > max) return t('date.notAfter', { date: formatDate(max) });
  return '';
}

export const DateInput: React.FC<DateInputProps> = ({ id, value, onChange, min, max, required, className = 'form-input', style, ...rest }) => {
  const locale = useLocale();
  const mode = useEntry();
  const label = rest['aria-label'];

  if (locale !== 'am') {
    return <input id={id} type="date" className={className} aria-label={label} value={value} min={min} max={max} required={required} onChange={(e) => onChange(e.target.value)} style={style} />;
  }

  const switchTo = (next: Entry) => (
    <button type="button" className="btn btn-ghost date-input-switch" onClick={() => setEntry(next)} title={t(next === 'gregorian' ? 'date.useGregorian' : 'date.useEthiopian')} aria-label={t(next === 'gregorian' ? 'date.useGregorian' : 'date.useEthiopian')}>
      <ArrowLeftRight size={12} /> {t(next === 'gregorian' ? 'date.gregorianShort' : 'date.ethiopianShort')}
    </button>
  );

  if (mode === 'gregorian') {
    return (
      <span className="date-input" style={{ ...style, width: undefined }}>
        <input id={id} type="date" className={className} aria-label={label} value={value} min={min} max={max} required={required} onChange={(e) => onChange(e.target.value)} />
        <span className="date-input-extra">
          {value && <span className="date-input-other">{formatDate(value)}</span>}
          {switchTo('ethiopian')}
        </span>
      </span>
    );
  }

  return <EthiopianFields id={id} value={value} onChange={onChange} min={min} max={max} required={required} label={label} style={style} switchButton={switchTo('gregorian')} />;
};

const EthiopianFields: React.FC<{
  id?: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  required?: boolean;
  label?: string;
  style?: React.CSSProperties;
  switchButton: React.ReactNode;
}> = ({ id, value, onChange, min, max, required, label, style, switchButton }) => {
  const [parts, setParts] = useState<Parts>(() => partsOf(value));
  const daySelect = useRef<HTMLSelectElement>(null);

  // Follow changes made from outside (a reset, a prefill), not our own half-typed state
  useEffect(() => {
    if (valueOf(parts) !== value) setParts(partsOf(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const problem = valueOf(parts) === null ? t('date.incomplete') : rangeProblem(value, min, max);
  useEffect(() => {
    daySelect.current?.setCustomValidity(problem); // blocks the form with the message, like the browser's own picker
  }, [problem]);

  const update = (change: Partial<Parts>) => {
    const next = { ...parts, ...change };
    if (next.day && next.month && /^\d{4}$/.test(next.year)) {
      next.day = String(Math.min(Number(next.day), daysInEthiopianMonth(Number(next.year), Number(next.month)))); // Pagume has 5 or 6 days
    }
    setParts(next);
    const v = valueOf(next);
    if (v !== null && v !== value) onChange(v);
    else if (v === null && value) onChange(''); // incomplete: no date yet
  };

  const monthDays = parts.month && /^\d{4}$/.test(parts.year) ? daysInEthiopianMonth(Number(parts.year), Number(parts.month)) : parts.month === '13' ? 6 : 30;

  return (
    <span className="date-input" role="group" aria-label={label} style={{ ...style, width: undefined }}>
      <select id={id} ref={daySelect} className="form-select" aria-label={t('date.day')} value={parts.day} required={required} onChange={(e) => update({ day: e.target.value })}>
        <option value="">{t('date.day')}</option>
        {Array.from({ length: monthDays }, (_, i) => (
          <option key={i + 1} value={String(i + 1)}>{i + 1}</option>
        ))}
      </select>
      <select className="form-select" aria-label={t('date.month')} value={parts.month} required={required} onChange={(e) => update({ month: e.target.value })}>
        <option value="">{t('date.month')}</option>
        {ETHIOPIAN_MONTHS.map((name, i) => (
          <option key={name} value={String(i + 1)}>{name}</option>
        ))}
      </select>
      <input
        className="form-input date-input-year"
        type="text"
        inputMode="numeric"
        pattern="\d{4}"
        maxLength={4}
        placeholder={t('date.year')}
        aria-label={t('date.year')}
        value={parts.year}
        required={required}
        onChange={(e) => update({ year: e.target.value.replace(/\D/g, '') })}
      />
      <span className="date-input-extra">
        {value && <span className="date-input-other" title={t('date.gregorianEquivalent')}>{value}</span>}
        {switchButton}
      </span>
    </span>
  );
};

/**
 * A Gregorian month (YYYY-MM): accounting periods stay Gregorian, so this keeps the browser's
 * month picker, and in Amharic names the month beside it ("ጃንዩዌሪ 2027 እ.ኤ.አ").
 */
export const MonthInput: React.FC<Omit<DateInputProps, 'min' | 'max'>> = ({ id, value, onChange, required, className = 'form-input', style, ...rest }) => {
  const locale = useLocale();
  const input = <input id={id} type="month" className={className} aria-label={rest['aria-label']} value={value} required={required} onChange={(e) => onChange(e.target.value)} style={locale === 'am' ? undefined : style} />;
  if (locale !== 'am') return input;
  return (
    <span className="date-input" style={{ ...style, width: undefined }}>
      {input}
      {value && <span className="date-input-other">{formatMonth(value)}</span>}
    </span>
  );
};
