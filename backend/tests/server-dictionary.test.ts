import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { en } from '../src/i18n/en.js';
import { am } from '../src/i18n/am.js';
import { formatDate, statusLabel, t, tMaybe, waitTime, withLocale, type MessageKey } from '../src/i18n/index.js';
import { formatETB } from '../src/lib/money.js';
import { passwordProblem } from '../src/lib/passwords.js';
import { NotFoundError } from '../src/lib/errors.js';
import { toCsv } from '../src/lib/csv.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const keys = Object.keys(en) as MessageKey[];
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('the server dictionary (L.2)', () => {
  it('has every English key in Amharic, and nothing else', () => {
    expect(Object.keys(am).sort()).toEqual([...keys].sort());
  });

  it('has a real translation for every key', () => {
    expect(keys.filter((k) => !am[k].trim())).toEqual([]);
    // Same as English is allowed only for text that is not words (codes, symbols)
    expect(keys.filter((k) => am[k] === en[k] && /[A-Za-z]{3,}/.test(en[k]))).toEqual([]);
  });

  it('keeps the same {placeholders} as English, so no value goes missing', () => {
    expect(keys.filter((k) => placeholders(am[k]).join() !== placeholders(en[k]).join())).toEqual([]);
  });
});

describe('t() on the server', () => {
  it('is English outside a request, and follows the language it runs in', () => {
    expect(t('fin.fileEmpty')).toBe('The file is empty.');
    expect(withLocale('am', () => t('fin.fileEmpty'))).toBe('ፋይሉ ባዶ ነው።');
    expect(withLocale('am', () => t('fin.statementTooLong', { days: 366 }))).toBe('አንድ መግለጫ ቢበዛ 366 ቀናትን ሊሸፍን ይችላል።');
  });

  it('translates keys given by validation schemas and leaves other text alone', () => {
    expect(withLocale('am', () => tMaybe('v.sayWhy'))).toBe('ምክንያቱን ይግለጹ');
    expect(tMaybe('v.sayWhy')).toBe('Say why');
    expect(withLocale('am', () => tMaybe('Some zod text'))).toBe('Some zod text');
  });

  it('labels statuses, money, waits, passwords and "not found" in the language', () => {
    expect(statusLabel('In Production')).toBe('in production');
    expect(statusLabel('partially_received')).toBe('partially received');
    expect(withLocale('am', () => statusLabel('In Production'))).toBe('በምርት ላይ');
    expect(statusLabel('new_thing')).toBe('new_thing');
    expect(formatETB(123456)).toBe('ETB 1,234.56');
    expect(withLocale('am', () => formatETB(123456))).toBe('ብር 1,234.56');
    expect([waitTime(1000), waitTime(30_000), waitTime(60_000), waitTime(899_000)]).toEqual(['1 second', '30 seconds', '1 minute', '15 minutes']);
    expect(withLocale('am', () => waitTime(899_000))).toBe('15 ደቂቃ');
    expect(passwordProblem('short')).toBe('Use at least 12 characters.');
    expect(withLocale('am', () => passwordProblem('short'))).toBe('ቢያንስ 12 ቁምፊዎችን ይጠቀሙ።');
    expect(new NotFoundError('Order', 'x').message).toBe("Order with id 'x' not found");
    expect(withLocale('am', () => new NotFoundError('Order').message)).toBe('ትዕዛዝ አልተገኘም');
  });

  it('writes dates in messages in the Ethiopian calendar for Amharic (L.3)', () => {
    expect(formatDate('2027-01-01')).toBe('2027-01-01');
    expect(withLocale('am', () => formatDate('2027-01-01'))).toBe('ታኅሣሥ 23፣ 2019');
    expect(withLocale('am', () => formatDate('not a date'))).toBe('not a date');
  });

  it('uses the same calendar code as the app', () => {
    expect(readFileSync(path.join(root, 'src/i18n/calendar.ts'), 'utf8')).toBe(readFileSync(path.join(root, '../src/i18n/calendar.ts'), 'utf8'));
  });

  it('starts CSV files with a byte order mark, so Excel reads Amharic as UTF-8', () => {
    expect(toCsv([['ቀን', 'መጠን']])).toBe('﻿ቀን,መጠን\r\n');
  });
});

// Server text must go through t(): a message written straight into an error or a
// validation schema would reach Amharic users in English
describe('no untranslated server text', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      return statSync(full).isDirectory() ? files(full) : full.endsWith('.ts') && !full.includes(`${path.sep}i18n${path.sep}`) ? [full] : [];
    });
  const source = files(path.join(root, 'src')).map((file) => ({ file: path.relative(root, file), text: readFileSync(file, 'utf8') }));

  const offending = (pattern: RegExp) =>
    source.flatMap(({ file, text }) => text.split('\n').flatMap((line, i) => (pattern.test(line) ? [`${file}:${i + 1}: ${line.trim()}`] : [])));

  it('errors get their message from t()', () => {
    expect(offending(/new (ValidationError|ConflictError|ForbiddenError|UnauthorizedError)\(\s*['"`]/)).toEqual([]);
    expect(offending(/new AppError\(\s*'[A-Z_]+',\s*['"`]/)).toEqual([]);
    expect(offending(/message:\s*['"`][A-Z]/)).toEqual([]);
  });

  it('validation schemas give message keys', () => {
    // .min(1, 'Add a line'), .refine(fn, 'Say why'), { message: '...' }, { error: '...' }
    const literalMessage = /\.(min|max|positive|nonnegative|int|regex|refine|length|email)\([^)]*,\s*['"`](?!v\.)[^'"`]*['"`]\)|\{\s*(message|error):\s*['"`](?!v\.)/;
    expect(offending(literalMessage)).toEqual([]);
  });

  it('every key a schema names exists', () => {
    const used = new Set(source.flatMap(({ text }) => [...text.matchAll(/['"](v\.[a-zA-Z]+)['"]/g)].map((m) => m[1])));
    expect([...used].filter((k) => !(k in en))).toEqual([]);
  });

  it('CSV reports write headings through t()', () => {
    expect(offending(/^\s*\[\s*['"`][A-Z][a-z]/)).toEqual([]);
  });
});
