import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import { LOCALES, authenticateUser, changeOwnPassword, getUserById, setOwnLocale } from './service.js';
import { t, waitTime } from '../../i18n/index.js';

const ChangePasswordBody = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(1).max(200),
});

const LocaleBody = z.object({ locale: z.enum(LOCALES) });

const LoginBodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {

  // POST /api/auth/login
  // Brute-force protection: 10 attempts per 15 minutes per client IP + email.
  // Keyed on both so one office NAT doesn't lock out everyone at shift change.
  app.post('/api/auth/login', {
    config: {
      public: true,
      rateLimit: {
        max: 10,
        timeWindow: '15 minutes',
        hook: 'preHandler', // after body parsing, so the key can include the email
        keyGenerator: (request: FastifyRequest) => {
          const email = (request.body as { email?: unknown } | undefined)?.email;
          return `${request.ip}|${typeof email === 'string' ? email.toLowerCase() : ''}`;
        },
        errorResponseBuilder: (_request: FastifyRequest, context: { ttl: number }) =>
          new AppError('RATE_LIMITED', t('auth.tooManyLogins', { wait: waitTime(context.ttl) }), 429),
      },
    },
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const body = LoginBodySchema.parse(request.body);
    const user = await authenticateUser(body.email, body.password, { ip: request.ip, userAgent: request.headers['user-agent'] });

    // Issue a fresh session ID on login to prevent session fixation, and drop
    // the previous session from the store so its ID can't be reused
    const previousSessionId = request.session.sessionId;
    await request.session.regenerate();
    await new Promise<void>((resolve, reject) =>
      request.sessionStore.destroy(previousSessionId, (err) => (err ? reject(err) : resolve()))
    );

    // Set session data
    request.session.userId = user.id;
    request.session.userRole = user.role;
    request.session.userName = user.name;
    request.session.userEmail = user.email;
    request.session.loginAt = Date.now(); // absolute session limit and password-change sign-out count from here
    request.session.lastSeenAt = Date.now(); // idle limit

    await request.session.save();

    const { passwordChangedAt: _omit, ...publicUser } = user;
    return reply.code(200).send({ user: publicUser });
  });

  // POST /api/auth/password — change your own password; your other sessions are signed out
  app.post('/api/auth/password', async (request: FastifyRequest, reply: FastifyReply) => {
    const body = ChangePasswordBody.parse(request.body);
    const changedAt = await changeOwnPassword(request.session.userId!, body.currentPassword, body.newPassword);
    request.session.loginAt = changedAt.getTime(); // this session stays signed in
    await request.session.save();
    return reply.code(204).send();
  });

  // PUT /api/auth/locale — your display language
  app.put('/api/auth/locale', async (request: FastifyRequest, reply: FastifyReply) => {
    const { locale } = LocaleBody.parse(request.body);
    await setOwnLocale(request.session.userId!, locale);
    return reply.send({ locale });
  });

  // POST /api/auth/logout
  app.post('/api/auth/logout', { config: { public: true } }, async (request: FastifyRequest, reply: FastifyReply) => {
    await request.session.destroy();
    return reply.code(204).send();
  });

  // GET /api/auth/me
  app.get('/api/auth/me', async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.session?.userId) {
      reply.code(401).send({
        error: { code: 'UNAUTHORIZED', message: t('error.unauthorized') },
      });
      return;
    }

    const user = await getUserById(request.session.userId);
    if (!user) {
      await request.session.destroy();
      reply.code(401).send({
        error: { code: 'UNAUTHORIZED', message: t('auth.userGone') },
      });
      return;
    }

    const { passwordChangedAt: _omit, ...publicUser } = user;
    return reply.send({ user: publicUser });
  });
}
