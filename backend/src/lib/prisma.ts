import { PrismaClient } from '@prisma/client';

/**
 * DATABASE_URL with an explicit connection pool size. Every instance holds up to
 * DB_POOL_SIZE connections here plus SESSION_POOL_SIZE for sessions (app.ts), so with N
 * instances the database must allow N × (DB_POOL_SIZE + SESSION_POOL_SIZE) plus a few
 * for migrations and admin. A pool size already in the URL wins.
 */
function databaseUrl(): string | undefined {
  const raw = process.env.DATABASE_URL;
  if (!raw) return undefined;
  const url = new URL(raw);
  if (!url.searchParams.has('connection_limit')) url.searchParams.set('connection_limit', process.env.DB_POOL_SIZE ?? '10');
  if (!url.searchParams.has('pool_timeout')) url.searchParams.set('pool_timeout', '20'); // seconds waiting for a free connection
  return url.toString();
}

// Singleton PrismaClient — reused across all modules
const prisma = new PrismaClient({
  datasources: { db: { url: databaseUrl() } },
  log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
});

export default prisma;

// Re-export Prisma namespace for transaction client typing
export type { PrismaClient } from '@prisma/client';
export { Prisma } from '@prisma/client';
