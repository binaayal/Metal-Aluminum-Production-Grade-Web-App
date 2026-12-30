import { execSync } from 'node:child_process';
import pg from 'pg';
import { resolveTestDatabaseUrl } from './testDatabase.js';

// Runs once before the suite: create the test database if needed, then rebuild
// it from prisma/migrations so every run also proves the migrations apply cleanly.
export default async function setup(): Promise<void> {
  const testUrl = new URL(resolveTestDatabaseUrl());
  const dbName = decodeURIComponent(testUrl.pathname.slice(1));

  const adminUrl = new URL(testUrl);
  adminUrl.pathname = '/postgres';
  adminUrl.search = '';
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (rowCount === 0) {
      // template0 avoids collation-version mismatches inherited from template1
      await admin.query(`CREATE DATABASE "${dbName.replace(/"/g, '""')}" TEMPLATE template0`);
    }
  } finally {
    await admin.end();
  }

  execSync('npx prisma migrate reset --force --skip-seed --skip-generate', {
    env: { ...process.env, DATABASE_URL: testUrl.toString() },
    stdio: 'pipe',
  });
}
