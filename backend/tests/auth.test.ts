import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { client, createUser, login, prisma, resetDatabase, signedIn, startApp } from './helpers.js';

let app: FastifyInstance;
beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
});
afterAll(async () => {
  await app.close();
});

describe('route protection', () => {
  // Percent-encoded paths route to the API; the old url.startsWith('/api/') check let them through
  it.each([
    '/%61pi/inventory/items',
    '/%61pi/production/jobs',
    '/%61pi/orders',
    '/api/%69nventory/items',
    '/api/inventory/items',
    '/api/users?x=1',
    '/api/does-not-exist',
  ])('refuses unauthenticated GET %s', async (url) => {
    const res = await client(app)('GET', url);
    expect(res.status).toBe(401);
    expect(res.body).not.toHaveProperty('items');
  });

  it('keeps /health public', async () => {
    expect((await client(app)('GET', '/health')).status).toBe(200);
  });

  it('allows logout without a session', async () => {
    expect((await client(app)('POST', '/api/auth/logout')).status).toBe(204);
  });

  it('logs out with no request body (as the browser sends it)', async () => {
    const user = await createUser('viewer');
    const { cookie } = await login(app, user.email, user.password);
    const res = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie: cookie! } });
    expect(res.statusCode).toBe(204);
    expect((await client(app, cookie)('GET', '/api/auth/me')).status).toBe(401);
  });

  it('reports malformed or empty JSON as a 400, not a server error', async () => {
    const empty = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { 'content-type': 'application/json' } });
    const broken = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { 'content-type': 'application/json' }, payload: '{"email":' });
    for (const res of [empty, broken]) {
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ error: { code: expect.any(String), message: expect.any(String) } });
    }
  });

  it('accepts login with a query string', async () => {
    const user = await createUser('viewer');
    const res = await app.inject({ method: 'POST', url: '/api/auth/login?from=bookmark', payload: { email: user.email, password: user.password } });
    expect(res.statusCode).toBe(200);
  });

  it('rejects a wrong password and an inactive account alike', async () => {
    const user = await createUser('viewer');
    const inactive = await createUser('viewer', { active: false });
    expect((await login(app, user.email, 'wrong')).res.statusCode).toBe(401);
    expect((await login(app, inactive.email, inactive.password)).res.statusCode).toBe(401);
  });
});

describe('sessions', () => {
  it('issues a new session ID on login and retires the old one', async () => {
    const user = await createUser('owner');
    const first = await login(app, user.email, user.password);
    const second = await login(app, user.email, user.password, first.cookie);
    expect(second.cookie).toBeDefined();
    expect(second.cookie).not.toBe(first.cookie);
    expect((await client(app, first.cookie)('GET', '/api/auth/me')).status).toBe(401);
    expect((await client(app, second.cookie)('GET', '/api/auth/me')).status).toBe(200);
  });

  it('cuts off a deactivated user on their next request', async () => {
    const owner = await signedIn(app, 'owner');
    const viewer = await signedIn(app, 'viewer');
    expect((await viewer.api('GET', '/api/production/jobs')).status).toBe(200);

    expect((await owner.api('PATCH', `/api/users/${viewer.user.id}`, { active: false })).status).toBe(200);
    expect((await viewer.api('GET', '/api/production/jobs')).status).toBe(401);

    // The session was destroyed, so reactivation requires a fresh login
    await owner.api('PATCH', `/api/users/${viewer.user.id}`, { active: true });
    expect((await viewer.api('GET', '/api/production/jobs')).status).toBe(401);
    expect((await login(app, viewer.user.email, viewer.user.password)).res.statusCode).toBe(200);
  });

  it('deletes every session of a deactivated user immediately', async () => {
    const owner = await signedIn(app, 'owner');
    const viewer = await createUser('viewer');
    await login(app, viewer.email, viewer.password); // two devices
    await login(app, viewer.email, viewer.password);
    const sessionsOf = async () =>
      Number((await prisma.$queryRaw<Array<{ n: bigint }>>`SELECT COUNT(*) AS n FROM public.session WHERE sess->>'userId' = ${viewer.id}`)[0].n);
    expect(await sessionsOf()).toBe(2);
    await owner.api('PATCH', `/api/users/${viewer.id}`, { active: false });
    expect(await sessionsOf()).toBe(0);
  });

  it('applies a role change on the next request', async () => {
    const owner = await signedIn(app, 'owner');
    const other = await signedIn(app, 'owner');
    const newItem = () => other.api('POST', '/api/inventory/items', { name: 'Role test item', itemType: 'raw_material', unitOfMeasure: 'kg', lowStockThreshold: 0 });
    expect((await newItem()).status).toBe(201);

    await owner.api('PATCH', `/api/users/${other.user.id}`, { role: 'viewer' });
    expect((await newItem()).status).toBe(403);
    expect((await other.api('GET', '/api/inventory/items')).status).toBe(200);
  });
});

describe('user management', () => {
  it('forbids viewers from managing users', async () => {
    const viewer = await signedIn(app, 'viewer');
    expect((await viewer.api('GET', '/api/users')).status).toBe(403);
  });

  it('stops an owner from deactivating or demoting themselves', async () => {
    const owner = await signedIn(app, 'owner');
    const deactivate = await owner.api('PATCH', `/api/users/${owner.user.id}`, { active: false });
    const demote = await owner.api('PATCH', `/api/users/${owner.user.id}`, { role: 'viewer' });
    expect(deactivate.status).toBe(400);
    expect(demote.status).toBe(400);

    // Saving their own profile with the role unchanged still works
    expect((await owner.api('PATCH', `/api/users/${owner.user.id}`, { name: 'Renamed Owner', role: 'owner' })).status).toBe(200);
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: owner.user.id } });
    expect(stored).toMatchObject({ active: true, role: 'owner', name: 'Renamed Owner' });
  });

  it('requires new passwords of at least 8 characters', async () => {
    const owner = await signedIn(app, 'owner');
    const res = await owner.api('POST', '/api/users', { name: 'Short Pw', email: `short-${Date.now()}@test.local`, password: 'seven77', role: 'viewer' });
    expect(res.status).toBe(400);
    expect(res.body.error.fields).toHaveProperty('password');
  });

  it('rejects duplicate emails', async () => {
    const owner = await signedIn(app, 'owner');
    const body = { name: 'Dup User', email: `dup-${Date.now()}@test.local`, password: 'Crane-Lathe-Weld-42', role: 'viewer' };
    expect((await owner.api('POST', '/api/users', body)).status).toBe(201);
    expect((await owner.api('POST', '/api/users', body)).status).not.toBe(201);
  });
});
