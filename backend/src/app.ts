import Fastify, { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import fastifyCookie from '@fastify/cookie';
import fastifySession from '@fastify/session';
import fastifyCors from '@fastify/cors';
import fastifyHelmet from '@fastify/helmet';
import fastifyRateLimit from '@fastify/rate-limit';
import fastifyCompress from '@fastify/compress';
import { constants as zlibConstants } from 'node:zlib';
import { randomUUID } from 'node:crypto';
import { LOG_REDACT } from './lib/logging.js';
import fastifyMultipart from '@fastify/multipart';
import pgSimple from 'connect-pg-simple';
import pg from 'pg';
import path from 'node:path';
import { AppError } from './lib/errors.js';
import { adoptAccountLocale, runWithRequestLocale, t, tMaybe, waitTime, currentLocale, formatDate } from './i18n/index.js';
import { addDays, weekStart } from './lib/dates.js';
import prisma from './lib/prisma.js';
import { registerFrontend } from './frontend.js';
import { getUserById } from './modules/auth/service.js';
import { ZodError, z } from 'zod';

// Module route registrations
import { registerAuthRoutes } from './modules/auth/routes.js';
import { registerUserRoutes } from './modules/users/routes.js';
import { registerProductionRoutes } from './modules/production/routes.js';
import { registerInventoryRoutes } from './modules/inventory/routes.js';
import { registerOrderRoutes } from './modules/orders/routes.js';
import { registerReportRoutes } from './modules/reporting/routes.js';
import { registerFinanceRoutes } from './modules/finance/routes.js';
import { registerPurchasingRoutes } from './modules/purchasing/routes.js';

// Routes opt out of authentication with `config: { public: true }`
declare module 'fastify' {
  interface FastifyContextConfig {
    public?: boolean;
  }
  interface FastifyInstance {
    /** Every route as registered (method + path), so a test can check each one's permissions. */
    routeList: Array<{ method: string; url: string; public: boolean }>;
  }
}

// Extend Fastify session type
declare module '@fastify/session' {
  interface FastifySessionObject {
    userId?: string;
    userRole?: string;
    userName?: string;
    userEmail?: string;
    loginAt?: number; // ms; the absolute limit and password-change sign-out count from here
    lastSeenAt?: number; // ms; for the idle limit
  }
}

// Sessions end after this long however active the user is, and after this long idle
const SESSION_MAX_MS = Number(process.env.SESSION_MAX_HOURS ?? 8) * 60 * 60 * 1000;
const SESSION_IDLE_MS = Number(process.env.SESSION_IDLE_MINUTES ?? 60) * 60 * 1000;

const SESSION_SECRET_PLACEHOLDER = 'change-this-to-a-long-random-string-in-production';

function readSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('SESSION_SECRET must be set to a random string of at least 32 characters (e.g. `openssl rand -hex 32`).');
  }
  if (process.env.NODE_ENV === 'production' && secret === SESSION_SECRET_PLACEHOLDER) {
    throw new Error('SESSION_SECRET is still the .env.example placeholder; generate a real secret for production.');
  }
  return secret;
}

// Comma-separated CORS_ORIGINS allow-list. Without one, development allows the Vite
// dev server and production refuses cross-origin requests (UI is served same-origin).
function corsOrigins(): string[] | false {
  const configured = (process.env.CORS_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean);
  if (configured.length > 0) return configured;
  return process.env.NODE_ENV === 'production' ? false : ['http://localhost:3000', 'http://127.0.0.1:3000'];
}

// Behind a TLS-terminating load balancer (Render), trust X-Forwarded-* so request.ip
// is the real client (login rate limiting and logs would otherwise see only the
// balancer's address) and request.protocol reports https. TRUST_PROXY=true, or a hop count.
function trustProxy(): boolean | ((address: string, hop: number) => boolean) {
  const value = process.env.TRUST_PROXY;
  if (!value || value === 'false') return false;
  if (value === 'true') return true;
  const hops = Number(value);
  if (!Number.isInteger(hops) || hops < 0) {
    throw new Error(`TRUST_PROXY must be "true", "false", or a hop count, got "${value}".`);
  }
  // Trust the nearest `hops` proxies (Fastify's types no longer take a bare number)
  return (_address, hop) => hop < hops;
}

// The built UI is served in production, or wherever STATIC_DIR points
function staticDir(): string | null {
  if (process.env.STATIC_DIR) return path.resolve(process.env.STATIC_DIR);
  return process.env.NODE_ENV === 'production' ? path.resolve(process.cwd(), '..', 'dist') : null;
}

/** A zod issue's message in the request's language. */
function zodMessage(issue: ZodError['issues'][number]): string {
  const text = tMaybe(issue.message);
  if (text !== issue.message || currentLocale() === 'en') return text;
  switch (issue.code) {
    case 'invalid_type':
      return /received undefined$/.test(issue.message) ? t('zod.required') : t('zod.invalidType');
    case 'too_small':
      if (issue.origin === 'string' && Number(issue.minimum) === 1) return t('zod.required');
      return issue.origin === 'string' ? t('zod.tooShort', { minimum: String(issue.minimum) }) : issue.origin === 'array' ? t('zod.tooFew', { minimum: String(issue.minimum) }) : t('zod.tooSmall', { minimum: String(issue.minimum) });
    case 'too_big':
      return issue.origin === 'string' ? t('zod.tooLong', { maximum: String(issue.maximum) }) : issue.origin === 'array' ? t('zod.tooMany', { maximum: String(issue.maximum) }) : t('zod.tooBig', { maximum: String(issue.maximum) });
    case 'invalid_format':
      return issue.format === 'email' ? t('zod.email') : t('zod.invalidFormat');
    case 'invalid_value':
      return t('zod.invalidOption');
    case 'unrecognized_keys':
      return t('zod.unknownField');
    default:
      return t('zod.invalid');
  }
}

export async function buildApp(): Promise<FastifyInstance> {
  const sessionSecret = readSessionSecret();

  const app = Fastify({
    trustProxy: trustProxy(),
    // A random id per request, in every log line and in the X-Request-Id response header,
    // so an error a user reports ("Reference: 1a2b3c4d") leads straight to the log
    genReqId: () => randomUUID(),
    logger: {
      level: process.env.LOG_LEVEL || (process.env.NODE_ENV === 'test' ? 'warn' : 'info'),
      redact: LOG_REDACT, // secrets never reach the logs
      transport: process.env.NODE_ENV === 'development'
        ? { target: 'pino-pretty', options: { colorize: true } }
        : undefined,
    },
  });

  // Every request runs in its own language (i18n/index.ts); first, so all later hooks,
  // handlers and the error handler see it
  app.addHook('onRequest', (request, _reply, done) => runWithRequestLocale(request.headers, done));

  // Record routes as they are registered (before any route is added)
  const routeList: FastifyInstance['routeList'] = [];
  app.decorate('routeList', routeList);
  app.addHook('onRoute', (route) => {
    for (const method of [route.method].flat()) {
      if (method !== 'HEAD' && method !== 'OPTIONS') routeList.push({ method, url: route.url, public: route.config?.public === true });
    }
  });

  // ── Security headers ──────────────────────────────────
  // HSTS, nosniff, frame-ancestors etc. CSP allows only this origin plus Google Fonts
  // (index.html); React sets inline styles via the DOM, which CSP permits.
  await app.register(fastifyHelmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
  });

  // ── Rate limiting ─────────────────────────────────────
  // Opt-in per route (login). Counters are per instance; with N instances the
  // effective limit is up to N times higher, still ample against brute force.
  app.addHook('onSend', async (request, reply) => {
    reply.header('X-Request-Id', request.id);
  });

  // Compress API responses (JSON, CSV) over 1 kB. Static files are pre-compressed at
  // build time instead, so they skip this. Brotli at a light level keeps CPU low.
  await app.register(fastifyCompress, {
    global: true,
    threshold: 1024,
    encodings: ['br', 'gzip'],
    brotliOptions: { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 4 } },
  });

  // API-wide limit per signed-in user (per IP before sign-in); login has its own, stricter
  // one. Counted per instance. Off in tests unless API_RATE_LIMIT_PER_MINUTE is set.
  const apiLimit = Number(process.env.API_RATE_LIMIT_PER_MINUTE ?? (process.env.NODE_ENV === 'test' ? 0 : 1200));
  await app.register(
    fastifyRateLimit,
    apiLimit > 0
      ? {
          global: true,
          max: apiLimit,
          timeWindow: '1 minute',
          hook: 'preHandler', // after the session is loaded, so the key can be the user
          keyGenerator: (request: FastifyRequest) => request.session?.userId ?? request.ip,
          allowList: (request: FastifyRequest) => !request.url.startsWith('/api/'),
          errorResponseBuilder: (_request: FastifyRequest, context: { ttl: number }) =>
            new AppError('RATE_LIMITED', t('error.rateLimited', { wait: waitTime(context.ttl) }), 429),
        }
      : { global: false }
  );

  // Cross-site request protection, on top of SameSite cookies: a request that changes
  // data must come from this site (or a configured CORS origin). Browsers always send
  // Origin on such requests; tools without one (curl, scripts) are not browsers.
  const trustedOrigins = new Set((process.env.CORS_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean));
  app.addHook('onRequest', async (request, reply) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method) || !request.url.startsWith('/api/')) return;
    const origin = request.headers.origin;
    let allowed = true;
    if (origin) {
      let host = '';
      try {
        host = new URL(origin).host;
      } catch {
        // a malformed Origin is never same-site
      }
      const devLocal = process.env.NODE_ENV !== 'production' && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
      allowed = host === request.host || trustedOrigins.has(origin) || devLocal;
    } else if (request.headers['sec-fetch-site'] === 'cross-site') {
      allowed = false;
    }
    if (!allowed) {
      return reply.code(403).send({ error: { code: 'FORBIDDEN_ORIGIN', message: t('error.forbiddenOrigin') } });
    }
  });

  // ── File uploads (receipt photos) ─────────────────────
  // Parsed only on multipart requests; one file, 5 MB, no stray fields
  await app.register(fastifyMultipart, {
    limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0, parts: 1 },
  });

  // ── CORS ──────────────────────────────────────────────
  await app.register(fastifyCors, {
    origin: corsOrigins(),
    credentials: true,
  });

  // ── Cookie + Session ──────────────────────────────────
  await app.register(fastifyCookie);

  // connect-pg-simple expects the express-session module as its argument.
  // @fastify/session re-exports express-session internals, so we can
  // pass it directly (it has the compatible Store class).
  const PgSession = pgSimple(fastifySession as any);
  const pgPool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: Number(process.env.SESSION_POOL_SIZE ?? 5), // sessions only; see lib/prisma.ts for sizing
  });
  app.addHook('onClose', async () => {
    await pgPool.end();
  });

  await app.register(fastifySession, {
    secret: sessionSecret,
    store: new PgSession({
      pool: pgPool,
      tableName: 'session',
      schemaName: 'public',
      createTableIfMissing: true, // Auto-create if missing, safe for dev
    }) as any,
    cookie: {
      maxAge: 8 * 60 * 60 * 1000, // 8 hours (shift-aligned per NFR-2.2)
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
    },
    saveUninitialized: false,
  });

  // ── Auth preHandler hook ──────────────────────────────
  // Default-deny: every route requires a session unless it is marked public.
  // Decided by the matched route's config, not request.url, so encoded or
  // variant paths (e.g. /%61pi/...) can't slip past the check.
  app.addHook('preHandler', async (request: FastifyRequest, reply: FastifyReply) => {
    if (request.routeOptions.config?.public) {
      return;
    }

    // Re-check the account on every request so deactivation and role changes
    // take effect immediately rather than when the 8-hour session expires
    const user = request.session?.userId ? await getUserById(request.session.userId) : null;
    if (!user) {
      if (request.session?.userId) {
        await request.session.destroy();
      }
      return reply.code(401).send({
        error: {
          code: 'UNAUTHORIZED',
          message: t('error.unauthorized'),
        },
      });
    }

    adoptAccountLocale(user.locale);

    // Absolute limit, idle limit, and sign-out after a password change
    const now = Date.now();
    const { loginAt, lastSeenAt } = request.session;
    const expired =
      !loginAt ||
      now - loginAt > SESSION_MAX_MS ||
      (lastSeenAt !== undefined && now - lastSeenAt > SESSION_IDLE_MS) ||
      (user.passwordChangedAt !== null && loginAt < user.passwordChangedAt.getTime());
    if (expired) {
      await request.session.destroy();
      return reply.code(401).send({
        error: { code: 'SESSION_EXPIRED', message: t('error.sessionExpired') },
      });
    }
    // Record activity at most once a minute, so most requests don't rewrite the session
    if (!lastSeenAt || now - lastSeenAt > 60_000) request.session.lastSeenAt = now;

    if (request.session.userRole !== user.role) {
      request.session.userRole = user.role;
    }
  });

  // ── Global Error Handler ──────────────────────────────
  app.setErrorHandler((error, request, reply) => {
    // AppError (our custom errors)
    if (error instanceof AppError) {
      reply.code(error.statusCode).send(error.toJSON());
      return;
    }

    // Zod validation errors. Schemas give message keys; zod's own messages are English,
    // so other languages get a general one for the kind of problem
    if (error instanceof ZodError) {
      const fields: Record<string, string> = {};
      for (const issue of error.issues) {
        const path = issue.path.join('.');
        fields[path] = zodMessage(issue);
      }
      reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: t('error.validation'),
          fields,
        },
      });
      return;
    }

    // The database refuses money dated in a settled week (trigger on finance.entries)
    const settledDay = /WEEK_SETTLED:(\d{4}-\d{2}-\d{2})/.exec(String((error as Error).message ?? ''));
    if (settledDay) {
      const from = weekStart(settledDay[1]);
      reply.code(409).send({ error: { code: 'WEEK_SETTLED', message: t('settle.locked', { from: formatDate(from), to: formatDate(addDays(from, 6)) }) } });
      return;
    }

    // A malformed UUID in the URL can't match any record: report 404, not a server error
    // (Prisma P2023 from typed queries; Postgres 22P02 from raw ones)
    const prismaCode = (error as { code?: string }).code;
    const dbCode = (error as { meta?: { code?: string } }).meta?.code;
    if (prismaCode === 'P2023' || (prismaCode === 'P2010' && dbCode === '22P02' && /uuid/i.test(String((error as Error).message)))) {
      reply.code(404).send({ error: { code: 'NOT_FOUND', message: t('error.recordNotFound') } });
      return;
    }

    // Framework errors (malformed or empty JSON, payload too large, ...) carry their
    // own 4xx status: report them as client errors, not as server failures
    const { statusCode, code, message } = error as { statusCode?: number; code?: string; message?: string };
    if (typeof statusCode === 'number' && statusCode >= 400 && statusCode < 500) {
      reply.code(statusCode).send({
        error: {
          code: code || 'BAD_REQUEST',
          // Framework messages are English only
          message: (currentLocale() === 'en' && message) || t(statusCode === 413 ? 'error.tooLarge' : 'error.badRequest'),
        },
      });
      return;
    }

    // Log unexpected errors; the response carries the request id to quote
    request.log.error(error, 'Unhandled error');
    reply.code(500).send({
      error: {
        code: 'INTERNAL_ERROR',
        message: t('error.internal'),
        requestId: request.id,
      },
    });
  });

  // Unknown paths answer in the same error envelope as everything else (the built UI, when
  // served, takes over non-API paths in frontend.ts)
  app.setNotFoundHandler((_request, reply) => {
    reply.code(404).send({ error: { code: 'NOT_FOUND', message: t('error.routeNotFound') } });
  });

  // ── Health Check ──────────────────────────────────────
  // Liveness + readiness for the load balancer: 503 when the database is unreachable,
  // so a broken instance is taken out of rotation and restarted (NFR-3.1)
  app.get('/health', { config: { public: true } }, async (request, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return { status: 'ok', database: 'ok', timestamp: new Date().toISOString() };
    } catch (err) {
      request.log.error(err, 'Health check: database unreachable');
      return reply.code(503).send({ status: 'error', database: 'unreachable', timestamp: new Date().toISOString() });
    }
  });

  // ── Register Module Routes ────────────────────────────
  await registerAuthRoutes(app);
  await registerUserRoutes(app);
  await registerProductionRoutes(app);
  await registerInventoryRoutes(app);
  await registerOrderRoutes(app);
  await registerReportRoutes(app);
  await registerFinanceRoutes(app);
  await registerPurchasingRoutes(app);

  // ── Frontend (production build) ───────────────────────
  // Browser crash reports (the UI's error boundary). Public so a crash on the sign-in
  // page can be reported too; small, rate limited, and only ever logged.
  const ClientErrorBody = z.object({
    message: z.string().max(500),
    stack: z.string().max(4000).optional(),
    componentStack: z.string().max(4000).optional(),
    where: z.string().max(40),
    url: z.string().max(300),
    userAgent: z.string().max(300).optional(),
  });
  app.post('/api/client-errors', {
    bodyLimit: 16 * 1024,
    config: { public: true, rateLimit: { max: 20, timeWindow: '1 minute', keyGenerator: (request: FastifyRequest) => request.ip } },
  }, async (request, reply) => {
    const report = ClientErrorBody.parse(request.body);
    request.log.warn({ clientError: report, userId: request.session?.userId ?? null }, 'Browser error');
    return reply.code(204).send();
  });

  const frontendRoot = staticDir();
  if (frontendRoot && !(await registerFrontend(app, frontendRoot))) {
    app.log.warn({ frontendRoot }, 'No frontend build found; serving the API only');
  }

  return app;
}
