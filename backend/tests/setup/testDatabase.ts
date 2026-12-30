import { existsSync } from 'node:fs';

/**
 * Resolve the database the test suite runs against. Uses TEST_DATABASE_URL when
 * set, otherwise DATABASE_URL (from .env) with "_test" appended to the database
 * name. The suite wipes this database, so anything not ending in "_test" is refused.
 */
export function resolveTestDatabaseUrl(): string {
  if (!process.env.DATABASE_URL && existsSync('.env')) {
    process.loadEnvFile('.env');
  }

  const explicit = process.env.TEST_DATABASE_URL;
  const base = process.env.DATABASE_URL;
  if (!explicit && !base) {
    throw new Error('Set TEST_DATABASE_URL (or DATABASE_URL in backend/.env) to run the tests.');
  }

  const url = new URL(explicit ?? base!);
  if (!explicit) {
    url.pathname = `${url.pathname}_test`;
  }

  if (!url.pathname.endsWith('_test')) {
    throw new Error(`Refusing to run tests against "${url.pathname.slice(1)}": the test database name must end in "_test".`);
  }
  return url.toString();
}
