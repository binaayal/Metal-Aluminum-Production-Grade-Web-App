import { defineConfig } from 'vitest/config';
import { resolveTestDatabaseUrl } from './tests/setup/testDatabase.js';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    globalSetup: ['tests/setup/globalSetup.ts'],
    // Files share one database and reset it in beforeAll, so run them one at a time
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
    env: {
      DATABASE_URL: resolveTestDatabaseUrl(),
      SESSION_SECRET: 'test-session-secret-at-least-32-characters-long',
      NODE_ENV: 'test',
    },
  },
});
