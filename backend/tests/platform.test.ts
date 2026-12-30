import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createUser, login, resetDatabase, startApp } from './helpers.js';

/** Run `fn` with env overrides applied while the app is built, then restore them. */
async function withEnv<T>(env: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
  const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  try {
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

beforeAll(async () => {
  await resetDatabase();
});

describe('health check', () => {
  it('reports the database as reachable', async () => {
    const app = await startApp();
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok', database: 'ok' });
    await app.close();
  });
});

describe('malformed ids', () => {
  it('answers 404, not 500, for ids that are not UUIDs anywhere in the API', async () => {
    const app = await startApp();
    const owner = await createUser('owner');
    const { cookie } = await login(app, owner.email, owner.password);
    for (const [method, url] of [
      ['GET', '/api/production/jobs/not-a-uuid'],
      ['POST', '/api/production/jobs/not-a-uuid/runs'],
      ['GET', '/api/inventory/items/123'],
      ['GET', '/api/orders/undefined'],
      ['POST', '/api/finance/entries/undefined/approve'],
      ['POST', '/api/finance/bills/xyz/payments'],
    ] as const) {
      const res = await app.inject({ method, url, headers: { cookie: cookie! }, payload: method === 'POST' ? { quantityProduced: 1, materialsConsumed: [] } : undefined });
      expect(res.statusCode, `${method} ${url}`).toBe(404);
    }
    await app.close();
  });
});

describe('security headers', () => {
  it('sends HSTS, nosniff, and a restrictive CSP', async () => {
    const app = await startApp();
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.headers['strict-transport-security']).toMatch(/max-age=\d+/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    await app.close();
  });
});

describe('login rate limiting', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = await startApp();
  });
  afterAll(async () => {
    await app.close();
  });

  it('blocks the 11th attempt in the window for the same IP + email', async () => {
    const user = await createUser('viewer');
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await login(app, user.email, 'wrong-password')).res.statusCode);
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(401));
    expect(statuses[10]).toBe(429);

    // Even the right password is refused until the window passes
    const blocked = await login(app, user.email, user.password);
    expect(blocked.res.statusCode).toBe(429);
    expect(blocked.res.json().error.code).toBe('RATE_LIMITED');
    expect(blocked.res.headers['retry-after']).toBeDefined();
  });

  it('keeps other accounts behind the same IP unaffected', async () => {
    const other = await createUser('viewer');
    expect((await login(app, other.email, other.password)).res.statusCode).toBe(200);
  });
});

describe('behind a TLS-terminating proxy (production)', () => {
  /** 10 failed logins from client A, then a correct one from client B, for the same email. */
  async function bruteForceThenLegit(trust: string) {
    const user = await createUser('viewer');
    return withEnv({ NODE_ENV: 'production', TRUST_PROXY: trust }, async () => {
      const app = await startApp();
      const from = (ip: string, password: string) =>
        app.inject({
          method: 'POST',
          url: '/api/auth/login',
          payload: { email: user.email, password },
          headers: { 'x-forwarded-proto': 'https', 'x-forwarded-for': ip },
        });
      for (let i = 0; i < 10; i++) await from('203.0.113.7', 'wrong-password');
      const legit = await from('198.51.100.20', user.password);
      await app.close();
      return legit;
    });
  }

  it('rate-limits per real client IP when the proxy is trusted', async () => {
    const legit = await bruteForceThenLegit('true');
    expect(legit.statusCode).toBe(200);
    expect(String(legit.headers['set-cookie'])).toMatch(/sessionId=.*; Secure/);
  });

  it('without trust, every client looks like the proxy and shares one limit', async () => {
    // This is the failure mode TRUST_PROXY=true prevents on Render
    expect((await bruteForceThenLegit('false')).statusCode).toBe(429);
  });

  it('rejects a malformed TRUST_PROXY value at startup', async () => {
    await expect(withEnv({ TRUST_PROXY: 'yes-please' }, () => startApp())).rejects.toThrow(/TRUST_PROXY/);
  });
});

describe('serving the built frontend', () => {
  let app: FastifyInstance;
  let dir: string;
  beforeAll(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'metal-ui-'));
    mkdirSync(path.join(dir, 'assets'));
    writeFileSync(path.join(dir, 'index.html'), '<!doctype html><div id="root"></div>');
    writeFileSync(path.join(dir, 'assets', 'index-abc123.js'), 'console.log("app")');
    writeFileSync(path.join(dir, 'assets', 'with space.css'), 'body{}');
    app = await withEnv({ STATIC_DIR: dir }, () => startApp());
  });
  afterAll(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('serves index.html at / without auth and with no-cache', async () => {
    const res = await app.inject({ method: 'GET', url: '/' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('id="root"');
    expect(res.headers['cache-control']).toBe('no-cache');
  });

  it('serves fingerprinted assets with a long immutable cache', async () => {
    const res = await app.inject({ method: 'GET', url: '/assets/index-abc123.js' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('console.log');
    expect(res.headers['cache-control']).toMatch(/max-age=31536000.*immutable/);
    expect((await app.inject({ method: 'GET', url: '/assets/with%20space.css' })).statusCode).toBe(200);
  });

  it('falls back to index.html for client-side routes', async () => {
    const res = await app.inject({ method: 'GET', url: '/production/some-job-id' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('id="root"');
  });

  it('never serves files outside the build directory', async () => {
    for (const url of ['/../package.json', '/%2e%2e/package.json', '/assets/../../.env', '/..%2f.env']) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.body, url).not.toMatch(/"dependencies"|SESSION_SECRET|DATABASE_URL/);
    }
  });

  it('keeps the API protected and its 404s as JSON', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/inventory/items' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/%61pi/inventory/items' })).statusCode).toBe(401);
    const missing = await app.inject({ method: 'GET', url: '/api/not-a-route' });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });
  });
});
