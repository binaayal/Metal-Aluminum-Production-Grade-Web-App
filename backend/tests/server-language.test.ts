import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { key, resetDatabase, signedIn, startApp } from './helpers.js';

let app: FastifyInstance;
const NO_SUCH = '00000000-0000-0000-0000-000000000000';

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
});
afterAll(async () => {
  await app.close();
});

/** A request with chosen headers (and the session cookie, if given). */
async function call(method: InjectOptions['method'], url: string, opts: { cookie?: string; headers?: Record<string, string>; payload?: object } = {}) {
  const res = await app.inject({ method, url, payload: opts.payload, headers: { ...(opts.cookie && { cookie: opts.cookie }), ...opts.headers } });
  return { status: res.statusCode, body: res.body, json: () => res.json(), headers: res.headers };
}

describe('server messages in the user\'s language (L.2)', () => {
  it('stays English by default', async () => {
    const res = await call('POST', '/api/auth/login', { payload: { email: 'nobody@test.local', password: 'wrong-password' } });
    expect(res.status).toBe(401);
    expect(res.json().error.message).toBe('Invalid email or password.');
  });

  it('answers in the language the app asks for (X-Locale)', async () => {
    const res = await call('POST', '/api/auth/login', { headers: { 'x-locale': 'am' }, payload: { email: 'nobody@test.local', password: 'wrong-password' } });
    expect(res.json().error).toMatchObject({ code: 'UNAUTHORIZED', message: 'ኢሜይሉ ወይም የይለፍ ቃሉ ትክክል አይደለም።' });
  });

  it('falls back to the browser language before sign-in', async () => {
    const res = await call('POST', '/api/auth/login', { headers: { 'accept-language': 'am-ET,am;q=0.9,en;q=0.5' }, payload: { email: 'nobody@test.local', password: 'x' } });
    expect(res.json().error.message).toBe('ኢሜይሉ ወይም የይለፍ ቃሉ ትክክል አይደለም።');
    const other = await call('POST', '/api/auth/login', { headers: { 'accept-language': 'fr-FR', 'x-locale': 'xx' }, payload: { email: 'nobody@test.local', password: 'x' } });
    expect(other.json().error.message).toBe('Invalid email or password.');
  });

  it('translates validation: the summary, schema messages, and zod\'s own checks', async () => {
    const { cookie } = await signedIn(app, 'owner');
    const am = { cookie, headers: { 'x-locale': 'am' } };
    const reason = await call('POST', `/api/inventory/reservations/${NO_SUCH}/release`, { ...am, payload: { reason: 'x' } });
    expect(reason.status).toBe(400);
    expect(reason.json().error).toMatchObject({ code: 'VALIDATION_ERROR', message: 'ያስገቡት መረጃ ትክክል አይደለም።', fields: { reason: 'ምክንያቱን ይግለጹ' } });

    const email = await call('POST', '/api/auth/login', { headers: { 'x-locale': 'am' }, payload: { email: 'not-an-email', password: '' } });
    expect(email.json().error.fields).toEqual({ email: 'ትክክለኛ የኢሜይል አድራሻ ያስገቡ', password: 'ያስፈልጋል' });

    const english = await call('POST', `/api/inventory/reservations/${NO_SUCH}/release`, { cookie, payload: { reason: 'x' } });
    expect(english.json().error).toMatchObject({ message: 'Request validation failed.', fields: { reason: 'Say why' } });
  });

  it('uses the account\'s saved language when the request names none (e.g. a CSV link)', async () => {
    const { cookie } = await signedIn(app, 'owner');
    await call('PUT', '/api/auth/locale', { cookie, payload: { locale: 'am' } });
    const missing = await call('GET', `/api/orders/${NO_SUCH}`, { cookie });
    expect(missing.status).toBe(404);
    expect(missing.json().error.message).toBe(`መለያው '${NO_SUCH}' የሆነ ትዕዛዝ አልተገኘም`);
    // …but what the app asks for wins
    const asked = await call('GET', `/api/orders/${NO_SUCH}`, { cookie, headers: { 'x-locale': 'en' } });
    expect(asked.json().error.message).toBe(`Order with id '${NO_SUCH}' not found`);
  });

  it('translates business-rule errors with their values filled in', async () => {
    const { cookie } = await signedIn(app, 'owner');
    const res = await call('GET', '/api/finance/accounts/' + NO_SUCH + '/statement?from=2026-03-01&to=2026-02-01', { cookie, headers: { 'x-locale': 'am' } });
    expect(res.status).toBe(404); // unknown account is checked first
    const acct = await call('POST', '/api/finance/accounts', { cookie, payload: { name: 'Lang bank', type: 'bank', openingBalance: 1_000_00, openingDate: '2026-01-01' } });
    const range = await call('GET', `/api/finance/accounts/${acct.json().id}/statement?from=2024-01-01&to=2026-02-01`, { cookie, headers: { 'x-locale': 'am' } });
    expect(range.json().error).toMatchObject({ message: 'አንድ መግለጫ ቢበዛ 400 ቀናትን ሊሸፍን ይችላል።', fields: { from: 'ጊዜው በጣም ረጅም ነው' } });
  });

  it('writes statement lines and CSV reports in the language, with a byte order mark', async () => {
    const { cookie } = await signedIn(app, 'owner');
    const bank = (await call('POST', '/api/finance/accounts', { cookie, payload: { name: 'Awash', type: 'bank', openingBalance: 100_00, openingDate: '2026-02-10' } })).json().id;
    await call('POST', '/api/finance/income', { cookie, payload: { amount: 500_00, businessDate: '2026-02-12', accountId: bank, paymentMethod: 'cash', idempotencyKey: key() } });
    const url = `/api/finance/accounts/${bank}/statement?from=2026-02-01&to=2026-02-28`;

    const lines = (await call('GET', url, { cookie, headers: { 'x-locale': 'am' } })).json().lines.map((l: any) => [l.type, l.detail]);
    expect(lines).toEqual([['የመነሻ ቀሪ ሂሳብ', 'ሂሳቡ ተከፈተ'], ['ገቢ', 'ደንበኛ የለም']]);

    const csv = await call('GET', `${url}&format=csv`, { cookie, headers: { 'x-locale': 'am' } });
    expect(csv.headers['content-type']).toMatch(/^text\/csv; charset=utf-8/);
    expect(csv.body.startsWith('﻿የሂሳብ መግለጫ፦ Awash\r\n')).toBe(true);
    expect(csv.body).toContain('ቀን,ዓይነት,ዝርዝር,ማስታወሻ,ገቢ,ወጪ,ቀሪ ሂሳብ,የመዘገበው');
    expect(csv.body).not.toMatch(/Opening balance|Money in/);

    const english = await call('GET', `${url}&format=csv`, { cookie });
    expect(english.body.startsWith('﻿Account statement: Awash\r\n')).toBe(true);
    expect(english.body).toContain('Date,Type,Details,Note,Money in,Money out,Balance,Recorded by');

    const weekly = await call('GET', '/api/finance/reports/weekly?week=2026-02-09&format=csv', { cookie, headers: { 'x-locale': 'am' } });
    expect(weekly.body).toContain('ሳምንታዊ የፋይናንስ ሪፖርት ከ2026-02-08 እስከ 2026-02-14');
    expect(weekly.body).toContain('ሂሳብ,መነሻ,በዚህ ሳምንት የተከፈተ,ገቢ,ወጪ');
    const monthly = await call('GET', '/api/finance/reports/monthly?year=2026&format=csv', { cookie, headers: { 'x-locale': 'am' } });
    expect(monthly.body).toContain('ወር,ገቢ,ወጪ,ትርፍ (በጥሬ ገንዘብ መሠረት),ተሻሽሏል');
    const margins = await call('GET', '/api/reports/order-margins?from=2026-02-01&to=2026-02-28&format=csv', { cookie, headers: { 'x-locale': 'am' } });
    expect(margins.body).toContain('የትዕዛዝ ቀን,ደንበኛ,ሁኔታ,ገቢ,የጥሬ ዕቃ ወጪ,ትርፍ,ትርፍ %,ሥራዎች,ማስታወሻዎች');
  });

  it('translates the session and permission errors raised before a route runs', async () => {
    const out = await call('GET', '/api/orders', { headers: { 'x-locale': 'am' } });
    expect(out.status).toBe(401);
    expect(out.json().error.message).toBe('መግባት ያስፈልጋል።');
    const { cookie } = await signedIn(app, 'viewer');
    const denied = await call('GET', '/api/finance/accounts', { cookie, headers: { 'x-locale': 'am' } });
    expect(denied.status).toBe(403);
    expect(denied.json().error.message).toBe('ይህን ለማድረግ ፈቃድ የለዎትም።');
    const origin = await call('POST', '/api/auth/logout', { headers: { 'x-locale': 'am', origin: 'https://evil.example' } });
    expect(origin.json().error.message).toBe('ይህ ጥያቄ ከሌላ ድረ ገጽ ስለመጣ ውድቅ ተደርጓል።');
  });

  it('writes dates in messages in the Ethiopian calendar for Amharic (L.3)', async () => {
    const { cookie } = await signedIn(app, 'owner');
    const acct = (await call('POST', '/api/finance/accounts', { cookie, payload: { name: 'Dashen', type: 'bank', openingBalance: 0, openingDate: '2026-02-10' } })).json().id;
    const early = { amount: 1_00, businessDate: '2026-02-01', accountId: acct, paymentMethod: 'cash' };
    const am = await call('POST', '/api/finance/income', { cookie, headers: { 'x-locale': 'am' }, payload: { ...early, idempotencyKey: key() } });
    expect(am.json().error.message).toBe('Dashen የተከፈተው የካቲት 3፣ 2018 ነው፤ ቀኑ ከዚያ በፊት ሊሆን አይችልም።');
    const en = await call('POST', '/api/finance/income', { cookie, payload: { ...early, idempotencyKey: key() } });
    expect(en.json().error.message).toBe("Dashen opened on 2026-02-10; the date can't be earlier.");
  });

  it('answers unknown API paths in the usual error envelope, in the language', async () => {
    const { cookie } = await signedIn(app, 'staff');
    const res = await call('GET', '/api/no-such-route', { cookie, headers: { 'x-locale': 'am' } });
    expect(res.status).toBe(404);
    expect(res.json()).toEqual({ error: { code: 'NOT_FOUND', message: 'አድራሻው አልተገኘም።' } });
  });

  it('keeps one request\'s language out of another running at the same time', async () => {
    const { cookie } = await signedIn(app, 'owner');
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => call('GET', `/api/orders/${NO_SUCH}`, { cookie, headers: { 'x-locale': i % 2 ? 'am' : 'en' } }))
    );
    results.forEach((res, i) => expect(res.json().error.message.startsWith(i % 2 ? 'መለያው' : 'Order')).toBe(true));
  });
});
