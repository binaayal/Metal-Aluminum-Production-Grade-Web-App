import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { client, createUser, login, prisma, resetDatabase, signedIn, startApp, uid } from './helpers.js';
import { passwordProblem } from '../src/lib/passwords.js';

let app: FastifyInstance;

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
});
afterAll(async () => {
  await app.close();
});

const STRONG = 'Copper-Kettle-Rivet-93';
const sessionRow = async (cookie: string) => {
  const sid = decodeURIComponent(cookie.split('=')[1]).replace(/^s:/, '').split('.')[0];
  return { sid, row: (await prisma.$queryRaw<Array<{ sess: any }>>`SELECT sess FROM public.session WHERE sid = ${sid}`)[0] };
};
const setSession = async (cookie: string, patch: Record<string, number>) => {
  const { sid, row } = await sessionRow(cookie);
  await prisma.$executeRaw`UPDATE public.session SET sess = ${JSON.stringify({ ...row.sess, ...patch })}::json WHERE sid = ${sid}`;
};

describe('password rules (production readiness P.2)', () => {
  it('accepts strong passwords and explains what is wrong with weak ones', () => {
    expect(passwordProblem(STRONG)).toBeNull();
    expect(passwordProblem('short1!')).toMatch(/at least 12/);
    expect(passwordProblem('Password2026!')).toMatch(/too common/);
    expect(passwordProblem('aaaaaaaaaaaaaa')).toMatch(/repeat/);
    expect(passwordProblem('123456789012345')).toMatch(/letters/);
    expect(passwordProblem('abcdefghijklmnop')).toMatch(/sequences/);
    expect(passwordProblem('meron-is-the-boss-1', { email: 'meron@shop.et' })).toMatch(/email/);
    expect(passwordProblem('dawit-loves-welding', { name: 'Dawit Bekele' })).toMatch(/name/);
    expect(passwordProblem('x'.repeat(40) + 'é'.repeat(20))).toMatch(/too long/);
  });

  it('applies them when the owner creates a user', async () => {
    const owner = await signedIn(app, 'owner');
    const weak = await owner.api('POST', '/api/users', { name: 'Weak', email: `weak-${uid()}@test.local`, password: 'welcome12345', role: 'viewer' });
    expect(weak.status).toBe(400);
    expect(weak.body.error.message).toMatch(/too common/);
    expect((await owner.api('POST', '/api/users', { name: 'Strong', email: `strong-${uid()}@test.local`, password: STRONG, role: 'viewer' })).status).toBe(201);
  });
});

describe('changing your own password', () => {
  it('needs the current password, refuses weak or unchanged ones, and signs out your other sessions', async () => {
    const user = await createUser('staff');
    const first = await login(app, user.email, user.password);
    const second = await login(app, user.email, user.password); // e.g. a phone
    const api = client(app, first.cookie!);
    expect((await api('POST', '/api/auth/password', { currentPassword: 'wrong-one', newPassword: STRONG })).status).toBe(400);
    expect((await api('POST', '/api/auth/password', { currentPassword: user.password, newPassword: user.password })).status).toBe(400);
    expect((await api('POST', '/api/auth/password', { currentPassword: user.password, newPassword: 'letmein123456' })).status).toBe(400);
    expect((await api('POST', '/api/auth/password', { currentPassword: user.password, newPassword: STRONG })).status).toBe(204);

    expect((await api('GET', '/api/auth/me')).status).toBe(200); // this session stays signed in
    const other = await client(app, second.cookie!)('GET', '/api/auth/me');
    expect(other.status).toBe(401);
    expect(other.body.error.code).toBe('SESSION_EXPIRED');
    expect((await login(app, user.email, user.password)).res.statusCode).toBe(401);
    expect((await login(app, user.email, STRONG)).res.statusCode).toBe(200);
  });
});

describe('owner resets a password', () => {
  it('sets a new password and signs that user out everywhere; not for your own account', async () => {
    const owner = await signedIn(app, 'owner');
    const staff = await signedIn(app, 'staff');
    expect((await owner.api('POST', `/api/users/${staff.user.id}/password`, { newPassword: 'abc' })).status).toBe(400);
    expect((await owner.api('POST', `/api/users/${staff.user.id}/password`, { newPassword: STRONG })).status).toBe(204);
    expect((await staff.api('GET', '/api/auth/me')).body.error.code).toBe('SESSION_EXPIRED');
    expect((await login(app, staff.user.email, STRONG)).res.statusCode).toBe(200);
    expect((await owner.api('POST', `/api/users/${owner.user.id}/password`, { newPassword: STRONG })).status).toBe(400);
  });
});

describe('session limits', () => {
  it('ends a session after 60 minutes idle', async () => {
    const s = await signedIn(app, 'viewer');
    await setSession(s.cookie, { lastSeenAt: Date.now() - 61 * 60_000 });
    const res = await s.api('GET', '/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('SESSION_EXPIRED');
  });

  it('ends a session 8 hours after sign-in, however active', async () => {
    const s = await signedIn(app, 'viewer');
    await setSession(s.cookie, { loginAt: Date.now() - 8 * 3_600_000 - 1000, lastSeenAt: Date.now() });
    expect((await s.api('GET', '/api/auth/me')).body.error.code).toBe('SESSION_EXPIRED');
  });

  it('keeps an active session going', async () => {
    const s = await signedIn(app, 'viewer');
    await setSession(s.cookie, { lastSeenAt: Date.now() - 30 * 60_000 });
    expect((await s.api('GET', '/api/auth/me')).status).toBe(200);
  });
});

describe('sign-in history', () => {
  it('records successes and failures without the password, and the owner can read it', async () => {
    const owner = await signedIn(app, 'owner');
    const user = await createUser('finance');
    await login(app, user.email, 'not-the-password');
    await login(app, `nobody-${uid()}@test.local`, 'whatever-it-is');
    await login(app, user.email, user.password);
    const events = (await owner.api('GET', `/api/users/login-events?userId=${user.id}`)).body;
    expect(events.map((e: any) => [e.success, e.reason])).toEqual([[true, 'ok'], [false, 'bad_password']]);
    expect(JSON.stringify(events)).not.toContain('not-the-password');
    const all = (await owner.api('GET', '/api/users/login-events?limit=50')).body;
    expect(all.some((e: any) => e.reason === 'unknown_email' && e.userId === null)).toBe(true);
    const listed = (await owner.api('GET', '/api/users')).body.find((u: any) => u.id === user.id);
    expect(listed.lastLoginAt).not.toBeNull();
    expect((await client(app, (await login(app, user.email, user.password)).cookie!)('GET', '/api/users/login-events')).status).toBe(403);
  });

  it('gives the same answer for an unknown email and a wrong password', async () => {
    const user = await createUser('viewer');
    const unknown = await login(app, `ghost-${uid()}@test.local`, 'some-password-here');
    const wrong = await login(app, user.email, 'some-password-here');
    expect([unknown.res.statusCode, wrong.res.statusCode]).toEqual([401, 401]);
    expect(unknown.res.json()).toEqual(wrong.res.json());
  });
});

describe('cross-site requests', () => {
  it('refuses data-changing requests from another website, allows this site and reads', async () => {
    const s = await signedIn(app, 'owner');
    const post = (headers: Record<string, string>) =>
      app.inject({ method: 'POST', url: '/api/orders/customers', headers: { cookie: s.cookie, ...headers }, payload: { name: `Origin ${uid()}` } });
    const evil = await post({ origin: 'https://evil.example' });
    expect(evil.statusCode).toBe(403);
    expect(evil.json().error.code).toBe('FORBIDDEN_ORIGIN');
    expect((await post({ 'sec-fetch-site': 'cross-site' })).statusCode).toBe(403);
    expect((await post({ origin: 'http://localhost:80' })).statusCode).toBe(201); // same host
    expect((await post({})).statusCode).toBe(201); // no Origin: not a browser
    const read = await app.inject({ method: 'GET', url: '/api/orders/customers', headers: { cookie: s.cookie, origin: 'https://evil.example' } });
    expect(read.statusCode).toBe(200);
  });
});

describe('API rate limit', () => {
  it('limits requests per user per minute when enabled', async () => {
    process.env.API_RATE_LIMIT_PER_MINUTE = '5';
    const limited = await startApp();
    try {
      const s = await signedIn(limited, 'viewer');
      const statuses: number[] = [];
      for (let i = 0; i < 7; i++) statuses.push((await s.api('GET', '/api/orders')).status);
      expect(statuses.slice(0, 5).every((x) => x === 200)).toBe(true);
      expect(statuses.at(-1)).toBe(429);
      expect((await limited.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200); // not counted
    } finally {
      delete process.env.API_RATE_LIMIT_PER_MINUTE;
      await limited.close();
    }
  });
});
