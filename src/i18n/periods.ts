// "This month", "last month", "this year" in the calendar people use: Ethiopian in Amharic,
// Gregorian in English. For free date ranges (statements); accounting periods stay Gregorian.
import { daysInEthiopianMonth, fromEthiopian, toEthiopian } from './calendar';

export type Calendar = 'gregorian' | 'ethiopian';

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** [first day, last day] of the month `back` months before the one holding `today`; this month ends today. */
export function monthRange(today: string, back: number, calendar: Calendar): [string, string] {
  const [y, m] = today.split('-').map(Number);
  if (calendar === 'gregorian') {
    if (back === 0) return [iso(y, m, 1), today];
    const first = new Date(Date.UTC(y, m - 1 - back, 1));
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
    return [first.toISOString().slice(0, 10), last.toISOString().slice(0, 10)];
  }
  const e = toEthiopian(today)!;
  let year = e.year;
  let month = e.month - back;
  while (month < 1) {
    month += 13;
    year -= 1;
  }
  const first = fromEthiopian({ year, month, day: 1 })!;
  return [first, back === 0 ? today : fromEthiopian({ year, month, day: daysInEthiopianMonth(year, month) })!];
}

/** [first day of the year, today]: 1 January, or Meskerem 1. */
export function yearToDate(today: string, calendar: Calendar): [string, string] {
  if (calendar === 'gregorian') return [`${today.slice(0, 4)}-01-01`, today];
  return [fromEthiopian({ year: toEthiopian(today)!.year, month: 1, day: 1 })!, today];
}
