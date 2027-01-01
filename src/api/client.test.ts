import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PAGE_SIZE, apiGet, apiPatch, apiPost, apiPut, pageParams } from './client';
import { setLocale } from '../i18n';

describe('pageParams', () => {
  it('omits paging when no page is given', () => {
    expect(pageParams()).toEqual({});
  });

  it('maps a 0-based page to limit/offset', () => {
    expect(pageParams(0)).toEqual({ limit: String(PAGE_SIZE), offset: '0' });
    expect(pageParams(2)).toEqual({ limit: String(PAGE_SIZE), offset: String(2 * PAGE_SIZE) });
  });
});

describe('the language of server replies (L.2)', () => {
  const sent: Array<Record<string, string>> = [];

  beforeEach(() => {
    sent.length = 0;
    vi.stubGlobal('window', { location: { origin: 'http://localhost' }, dispatchEvent: () => true });
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      sent.push(init.headers as Record<string, string>);
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await setLocale('en');
  });

  const everyMethod = () => Promise.all([apiGet('/api/x'), apiPost('/api/x'), apiPost('/api/x', {}), apiPatch('/api/x', {}), apiPut('/api/x', {})]);

  it('asks for the current language on every request', async () => {
    await everyMethod();
    expect(sent.map((h) => h['X-Locale'])).toEqual(['en', 'en', 'en', 'en', 'en']);
    await setLocale('am');
    sent.length = 0;
    await everyMethod();
    expect(sent.map((h) => h['X-Locale'])).toEqual(['am', 'am', 'am', 'am', 'am']);
  });
});
