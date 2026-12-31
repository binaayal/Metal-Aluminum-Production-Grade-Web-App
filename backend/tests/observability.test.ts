import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { resetDatabase, startApp } from './helpers.js';
import { buildApp } from '../src/app.js';

let app: FastifyInstance;

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
});
afterAll(async () => {
  await app.close();
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('request ids (production readiness P.5)', () => {
  it('gives every response its own X-Request-Id', async () => {
    const a = await app.inject({ method: 'GET', url: '/health' });
    const b = await app.inject({ method: 'GET', url: '/api/orders' }); // 401, still has one
    expect(a.headers['x-request-id']).toMatch(UUID);
    expect(b.headers['x-request-id']).toMatch(UUID);
    expect(a.headers['x-request-id']).not.toBe(b.headers['x-request-id']);
  });

  it('puts the request id in unexpected-error responses, to quote as a reference', async () => {
    const broken = await buildApp();
    broken.get('/api/__boom', { config: { public: true } }, async () => {
      throw new Error('simulated failure');
    });
    await broken.ready();
    try {
      const res = await broken.inject({ method: 'GET', url: '/api/__boom' });
      expect(res.statusCode).toBe(500);
      expect(res.json().error).toEqual({ code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.', requestId: res.headers['x-request-id'] });
      expect(JSON.stringify(res.json())).not.toContain('simulated failure'); // internals stay in the log
    } finally {
      await broken.close();
    }
  });
});

describe('browser error reports', () => {
  const report = { message: 'Cannot read properties of undefined', stack: 'at OrderDetail', where: 'screen', url: '/orders/1' };

  it('accepts a crash report without a session', async () => {
    expect((await app.inject({ method: 'POST', url: '/api/client-errors', payload: report })).statusCode).toBe(204);
  });

  it('refuses malformed or oversized reports', async () => {
    expect((await app.inject({ method: 'POST', url: '/api/client-errors', payload: { message: 'x' } })).statusCode).toBe(400);
    const huge = { ...report, stack: 'x'.repeat(20_000) };
    expect((await app.inject({ method: 'POST', url: '/api/client-errors', payload: huge })).statusCode).toBe(413);
  });

  it('is rate limited per client', async () => {
    const limited = await startApp(); // fresh counters
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 22; i++) statuses.push((await limited.inject({ method: 'POST', url: '/api/client-errors', payload: report, remoteAddress: '198.51.100.7' })).statusCode);
      expect(statuses.filter((s) => s === 204)).toHaveLength(20);
      expect(statuses.at(-1)).toBe(429);
    } finally {
      await limited.close();
    }
  });

  it('refuses reports from another website', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/client-errors', payload: report, headers: { origin: 'https://evil.example' } });
    expect(res.statusCode).toBe(403);
  });
});

describe('log redaction', () => {
  it('censors cookies, credentials and password fields', async () => {
    const { default: pino } = await import('pino');
    const { LOG_REDACT } = await import('../src/lib/logging.js');
    const lines: string[] = [];
    const log = pino({ redact: LOG_REDACT }, { write: (line: string) => lines.push(line) });
    log.info({
      req: { headers: { cookie: 'sessionId=abc', authorization: 'Bearer xyz', host: 'example.com' } },
      res: { headers: { 'set-cookie': 'sessionId=abc' } },
      body: { email: 'a@example.com', password: 'Secret-Pass-1', newPassword: 'Secret-Pass-2', currentPassword: 'Secret-Pass-3' },
      user: { passwordHash: '$2b$12$hash' },
    }, 'request');
    const out = lines.join('');
    for (const secret of ['sessionId=abc', 'Bearer xyz', 'Secret-Pass-1', 'Secret-Pass-2', 'Secret-Pass-3', '$2b$12$hash']) {
      expect(out).not.toContain(secret);
    }
    expect(out).toContain('example.com'); // ordinary fields stay
    expect(out).toContain('a@example.com');
    expect(out.match(/\[redacted\]/g)).toHaveLength(7);
  });
});
