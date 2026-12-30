// Calendar logic for finance (system.md §1.7): the business runs on Africa/Addis_Ababa
// time (UTC+3, no daylight saving). Business dates are plain YYYY-MM-DD strings.

export const BUSINESS_TIMEZONE = 'Africa/Addis_Ababa';

const dayFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** The calendar date of an instant in Addis Ababa, YYYY-MM-DD. */
export const businessDay = (instant: Date = new Date()): string => dayFormatter.format(instant);

const asUtc = (day: string) => new Date(`${day}T00:00:00Z`);
const fmt = (d: Date) => d.toISOString().slice(0, 10);

export function addDays(day: string, n: number): string {
  const d = asUtc(day);
  d.setUTCDate(d.getUTCDate() + n);
  return fmt(d);
}

/** Monday of the week containing `day` (weeks run Monday to Sunday). */
export function weekStart(day: string): string {
  const weekday = (asUtc(day).getUTCDay() + 6) % 7; // Monday = 0
  return addDays(day, -weekday);
}

/** First day of the month containing `day`. */
export const monthStart = (day: string): string => `${day.slice(0, 7)}-01`;

/** First day of the month after `day`'s month. */
export function nextMonthStart(day: string): string {
  const d = asUtc(monthStart(day));
  d.setUTCMonth(d.getUTCMonth() + 1);
  return fmt(d);
}

/** `day` with its day-of-month set (months used here are at most 28 days into the month). */
export const withDay = (anyDayInMonth: string, dayOfMonth: number): string => `${anyDayInMonth.slice(0, 7)}-${String(dayOfMonth).padStart(2, '0')}`;
