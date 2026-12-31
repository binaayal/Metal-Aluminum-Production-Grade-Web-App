import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { client, login, prisma, resetDatabase, signedIn, startApp } from './helpers.js';

let app: FastifyInstance;

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
});
afterAll(async () => {
  await app.close();
});

describe('display language per user (L.1)', () => {
  it('starts in English and comes back with the signed-in user', async () => {
    const { api } = await signedIn(app, 'staff');
    expect((await api('GET', '/api/auth/me')).body.user.locale).toBe('en');
  });

  it('saves your choice on your account, so it follows you to a new sign-in', async () => {
    const { user, api } = await signedIn(app, 'viewer'); // any role may choose its own language
    const res = await api('PUT', '/api/auth/locale', { locale: 'am' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ locale: 'am' });
    expect((await api('GET', '/api/auth/me')).body.user.locale).toBe('am');

    const again = await login(app, user.email, user.password); // e.g. another device
    expect(again.res.json().user.locale).toBe('am');
  });

  it('changes only your own account', async () => {
    const a = await signedIn(app, 'owner');
    const b = await signedIn(app, 'owner');
    await a.api('PUT', '/api/auth/locale', { locale: 'am' });
    expect((await b.api('GET', '/api/auth/me')).body.user.locale).toBe('en');
  });

  it('accepts only the supported languages', async () => {
    const { api } = await signedIn(app, 'finance');
    for (const locale of ['fr', 'AM', '', null]) {
      expect((await api('PUT', '/api/auth/locale', { locale })).status).toBe(400);
    }
  });

  it('needs a session', async () => {
    expect((await client(app)('PUT', '/api/auth/locale', { locale: 'am' })).status).toBe(401);
  });

  it('is enforced by the database too', async () => {
    const { user } = await signedIn(app, 'staff');
    await expect(prisma.$executeRaw`UPDATE public.users SET locale = 'xx' WHERE id = ${user.id}::uuid`).rejects.toThrow(/users_locale_check/);
  });
});
