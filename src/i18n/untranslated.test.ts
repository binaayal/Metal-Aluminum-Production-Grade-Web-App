import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { findUntranslated } from './untranslated';

const SRC = path.resolve(__dirname, '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === 'i18n' ? [] : sourceFiles(full);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

describe('every screen is translated', () => {
  it('finds the patterns it is meant to catch', () => {
    const found = findUntranslated('x.tsx', `
      const A = () => <div title="Hover text">Hello there {ok ? 'Yes' : t('common.no')} {t('common.save')}</div>;
      setToast({ title: 'Saved', message: \`Order \${ref}\` });
      setError('Something failed');
      const code = 'raw_material'; const cls = <span className="badge-x">{'—'}</span>;`).map((f) => f.text);
    expect(found).toEqual(['Hover text', 'Hello there', 'Yes', 'Saved', 'Order …', 'Something failed']);
  });

  it('has no English written straight into the screens (use t() from src/i18n)', () => {
    const leftovers = sourceFiles(SRC).flatMap((file) =>
      findUntranslated(file, readFileSync(file, 'utf8')).map((f) => `${path.relative(SRC, file)}:${f.line}  ${f.text}`)
    );
    expect(leftovers).toEqual([]);
  });
});
