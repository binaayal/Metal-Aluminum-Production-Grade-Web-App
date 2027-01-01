import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { findRawDates } from './rawDates';

const SRC = path.resolve(__dirname, '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === 'i18n' ? [] : sourceFiles(full);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [full] : [];
  });
}

describe('every date on screen follows the calendar (L.3)', () => {
  it('finds the patterns it is meant to catch', () => {
    const found = findRawDates('x.tsx', `
      const A = () => <td>{o.requestedDeliveryDate}</td>;
      const B = () => <span title={e.createdAt.slice(0, 10)}>{new Date(x.changedAt).toLocaleString()} · {ok ? r.receivedOn : '—'}</span>;
      const C = () => <p>{t('k', { date: po.sentAt!.slice(0, 10), name })} {t('k2', { date })} {job.targetDate && t('k3')}</p>;
      const D = () => <p>{formatDate(o.requestedDeliveryDate)} {t('k', { date: formatDateTime(e.createdAt) })} {o.name}</p>;`).map((f) => f.text);
    expect(found).toEqual(['o.requestedDeliveryDate', 'e.createdAt.slice(0, 10)', 'new Date(x.changedAt).toLocaleString()', 'r.receivedOn', 'po.sentAt!.slice(0, 10)', 'date']);
  });

  it('shows no date without formatDate(), formatDateTime() or formatMonth() (src/i18n/format.ts)', () => {
    const leftovers = sourceFiles(SRC).flatMap((file) =>
      findRawDates(file, readFileSync(file, 'utf8')).map((f) => `${path.relative(SRC, file)}:${f.line}  ${f.text}`)
    );
    expect(leftovers).toEqual([]);
  });
});
