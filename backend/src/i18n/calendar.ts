// Ethiopian calendar ↔ Gregorian, through the Julian Day Number. Pure arithmetic, no
// dependencies. The same file is in backend/src/i18n/calendar.ts (a test keeps them equal).
//
// The Ethiopian year has 12 months of 30 days and a 13th month, Pagume, of 5 days (6 in a
// leap year: every year whose number leaves 3 when divided by 4). It starts on Meskerem 1,
// which is 11 September, or 12 September before a Gregorian leap year.

export interface EthiopianDate {
  year: number;
  month: number; // 1–13 (13 = Pagume)
  day: number; // 1–30 (1–5 or 1–6 in Pagume)
}

// JDN of Meskerem 1 of year 0 in this count; year 1 (Amete Mihret) starts 365 days later,
// on 29 August 8 CE in the Julian calendar (JDN 1724221)
const ETHIOPIAN_EPOCH = 1723856;
const UNIX_EPOCH_JDN = 2440588; // JDN of 1970-01-01
const DAY_MS = 86_400_000;

export const ETHIOPIAN_MONTHS = ['መስከረም', 'ጥቅምት', 'ኅዳር', 'ታኅሣሥ', 'ጥር', 'የካቲት', 'መጋቢት', 'ሚያዝያ', 'ግንቦት', 'ሰኔ', 'ሐምሌ', 'ነሐሴ', 'ጳጉሜ'] as const;

export const isEthiopianLeapYear = (year: number): boolean => ((year % 4) + 4) % 4 === 3;

/** Days in an Ethiopian month. */
export const daysInEthiopianMonth = (year: number, month: number): number => (month < 13 ? 30 : isEthiopianLeapYear(year) ? 6 : 5);

const gregorianToJdn = (year: number, month: number, day: number): number => Math.floor(Date.UTC(year, month - 1, day) / DAY_MS) + UNIX_EPOCH_JDN;

function jdnToGregorian(jdn: number): { year: number; month: number; day: number } {
  const d = new Date((jdn - UNIX_EPOCH_JDN) * DAY_MS);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

const ethiopianToJdn = ({ year, month, day }: EthiopianDate): number => ETHIOPIAN_EPOCH + 365 * year + Math.floor(year / 4) + 30 * (month - 1) + day - 1;

function jdnToEthiopian(jdn: number): EthiopianDate {
  const days = jdn - ETHIOPIAN_EPOCH;
  const cycle = ((days % 1461) + 1461) % 1461; // position in the 4-year cycle
  const n = (cycle % 365) + 365 * Math.floor(cycle / 1460);
  const year = 4 * Math.floor(days / 1461) + Math.floor(cycle / 365) - Math.floor(cycle / 1460);
  return { year, month: Math.floor(n / 30) + 1, day: (n % 30) + 1 };
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "2027-01-01" → { year: 2019, month: 4, day: 23 } (Tahsas 23, 2019); null if not a date. */
export function toEthiopian(isoDate: string): EthiopianDate | null {
  const m = DATE.exec(isoDate);
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null; // e.g. 2027-02-30
  return jdnToEthiopian(gregorianToJdn(year, month, day));
}

/** { year: 2019, month: 4, day: 23 } → "2027-01-01"; null if that day doesn't exist. */
export function fromEthiopian(date: EthiopianDate): string | null {
  const { year, month, day } = date;
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 13 || day < 1 || day > daysInEthiopianMonth(year, month)) return null;
  const g = jdnToGregorian(ethiopianToJdn(date));
  return `${String(g.year).padStart(4, '0')}-${String(g.month).padStart(2, '0')}-${String(g.day).padStart(2, '0')}`;
}
