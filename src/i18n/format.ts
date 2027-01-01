// Dates as shown to people. English keeps the Gregorian calendar (2027-01-01); Amharic shows
// the Ethiopian calendar (ታኅሣሥ 23፣ 2019). Values travel and are stored as Gregorian
// YYYY-MM-DD; only the display changes. Accounting periods (months, Sunday–Saturday weeks) stay
// Gregorian, so a month is shown with its Gregorian name in Amharic, marked እ.ኤ.አ.
// Times use the international 24-hour clock in both languages.
import { getLocale } from '.';
import { ETHIOPIAN_MONTHS, toEthiopian } from './calendar';

const GREGORIAN_MONTHS_AM = ['ጃንዩዌሪ', 'ፌብሩዌሪ', 'ማርች', 'ኤፕሪል', 'ሜይ', 'ጁን', 'ጁላይ', 'ኦገስት', 'ሴፕቴምበር', 'ኦክቶበር', 'ኖቬምበር', 'ዲሴምበር'];

const pad = (n: number) => String(n).padStart(2, '0');

/** The calendar date of an instant in this browser's time zone, as YYYY-MM-DD. */
const localIsoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** "2027-01-01" or "2027-01-01T09:30:00.000Z" → the calendar date (YYYY-MM-DD), or null. */
function calendarDate(value: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : localIsoDate(d);
}

/** "ታኅሣሥ 23፣ 2019" for a Gregorian YYYY-MM-DD, or null if it isn't one. */
function ethiopianText(isoDate: string): string | null {
  const e = toEthiopian(isoDate);
  return e ? `${ETHIOPIAN_MONTHS[e.month - 1]} ${e.day}፣ ${e.year}` : null;
}

/** A date or an instant as a date: "2027-01-01", or "ታኅሣሥ 23፣ 2019" in Amharic. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '';
  const date = calendarDate(value);
  if (!date) return value;
  return getLocale() === 'am' ? ethiopianText(date) ?? date : date;
}

/** An instant with its time: "2027-01-01 09:30", or "ታኅሣሥ 23፣ 2019 09:30" in Amharic. */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return `${formatDate(localIsoDate(d))} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Both calendars, for printed documents that may go to anyone: "ታኅሣሥ 23፣ 2019 ዓ.ም (2027-01-01)". */
export function formatDateBoth(value: string | null | undefined): string {
  if (!value) return '';
  const date = calendarDate(value);
  if (!date || getLocale() !== 'am') return formatDate(value);
  return `${ethiopianText(date)} ዓ.ም (${date})`;
}

/** A Gregorian month ("2027-01"): as is in English, "ጃንዩዌሪ 2027 እ.ኤ.አ" in Amharic. */
export function formatMonth(value: string | null | undefined): string {
  if (!value) return '';
  const m = /^(\d{4})-(\d{2})$/.exec(value);
  if (!m || getLocale() !== 'am') return value;
  return `${GREGORIAN_MONTHS_AM[Number(m[2]) - 1]} ${m[1]} እ.ኤ.አ`;
}

/** A report period: a day (YYYY-MM-DD), an ISO week (YYYY-W05) or a month (YYYY-MM). */
export function formatPeriod(value: string): string {
  const week = /^(\d{4})-W(\d{2})$/.exec(value);
  if (week) return getLocale() === 'am' ? `${week[1]} እ.ኤ.አ ሳምንት ${Number(week[2])}` : value;
  return /^\d{4}-\d{2}$/.test(value) ? formatMonth(value) : formatDate(value);
}
