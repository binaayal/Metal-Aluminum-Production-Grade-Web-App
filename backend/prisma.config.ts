import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// With a config file present the Prisma CLI no longer reads .env on its own.
// loadEnvFile never overrides variables already set, so an explicit DATABASE_URL
// (e.g. the test suite's _test database) always wins over .env.
if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    seed: 'tsx prisma/seed.ts',
  },
});
