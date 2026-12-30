import { existsSync } from 'node:fs';

// Load backend/.env for local development. Imported first by server.ts so values are
// set before any module reads them. Never overrides variables already in the
// environment, and is a no-op in production where config comes from the host.
if (existsSync('.env')) {
  process.loadEnvFile('.env');
}
