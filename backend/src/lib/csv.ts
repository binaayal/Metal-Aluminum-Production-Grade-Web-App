// CSV export shared by the reports (Finance, Reporting).

/** santim → "1234.56" (plain decimal, no grouping), by integer arithmetic. */
export const etb = (santim: number) => `${santim < 0 ? '-' : ''}${Math.floor(Math.abs(santim) / 100)}.${String(Math.abs(santim) % 100).padStart(2, '0')}`;

export function toCsv(rows: Array<Array<string | number | null | undefined>>): string {
  const cell = (v: string | number | null | undefined) => {
    const text = v === null || v === undefined ? '' : String(v);
    // Quote when needed; prefix formula-looking text so spreadsheets don't execute it
    const safe = /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text) ? `'${text}` : text;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  // The byte order mark tells Excel the file is UTF-8, so Amharic (and names) show correctly
  return '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
