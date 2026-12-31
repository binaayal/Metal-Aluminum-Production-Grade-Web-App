import '../src/env.js'; // load .env before PrismaClient and SEED_* are read
import { PrismaClient } from '@prisma/client';
import { hashPassword, passwordProblem } from '../src/lib/passwords.js';

/**
 * Production bootstrap (full-stack-design §3.3): create the first Owner and nothing
 * else — no sample data, no Viewer with a known password. Run once per environment:
 *
 *   SEED_OWNER_EMAIL=... SEED_OWNER_PASSWORD=... npm run seed:owner
 *
 * That Owner then provisions everyone else in the app. Deliberately not an API endpoint.
 */
const DEV_DEFAULT_PASSWORD = 'owner123456';

async function main() {
  const email = process.env.SEED_OWNER_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_OWNER_PASSWORD;
  const name = process.env.SEED_OWNER_NAME?.trim() || 'Plant Owner';

  if (!email || !password) {
    throw new Error('Set SEED_OWNER_EMAIL and SEED_OWNER_PASSWORD.');
  }
  if (password === DEV_DEFAULT_PASSWORD) throw new Error('SEED_OWNER_PASSWORD must not be the development default.');
  const problem = passwordProblem(password, { email, name });
  if (problem) throw new Error(`SEED_OWNER_PASSWORD: ${problem}`);

  const prisma = new PrismaClient();
  try {
    const owners = await prisma.user.count({ where: { role: 'owner' } });
    if (owners > 0) {
      console.log(`An owner account already exists (${owners}); nothing to do. Manage users in the app.`);
      return;
    }
    const owner = await prisma.user.create({
      data: { name, email, role: 'owner', passwordHash: await hashPassword(password) },
    });
    console.log(`✓ First owner created: ${owner.email}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(`✗ ${err.message}`);
  process.exit(1);
});
