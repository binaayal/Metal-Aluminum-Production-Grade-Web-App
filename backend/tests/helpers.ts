import bcrypt from 'bcrypt';
import type { FastifyInstance, InjectOptions } from 'fastify';
import prisma from '../src/lib/prisma.js';
import { buildApp } from '../src/app.js';
import type { Role } from '../src/lib/permissions.js';

export { prisma };

let counter = 0;
/** Unique suffix so fixtures never collide within a run. */
export const uid = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;

export async function startApp(): Promise<FastifyInstance> {
  const app = await buildApp();
  await app.ready();
  return app;
}

/**
 * Empty every application table (keeps the migration history and the expense
 * categories, which are reference data loaded by a migration).
 *
 * Refuses unless connected to a database whose name ends in "_test". The config
 * guard in tests/setup only applies when Vitest runs with backend/vitest.config.ts;
 * running these files any other way (e.g. a root-level `vitest run`) would otherwise
 * reach whatever DATABASE_URL Prisma finds in .env and wipe it.
 */
export async function resetDatabase(): Promise<void> {
  const [{ db }] = await prisma.$queryRaw<Array<{ db: string }>>`SELECT current_database() AS db`;
  if (!db.endsWith('_test')) {
    throw new Error(`Refusing to wipe database "${db}": tests may only reset a database whose name ends in "_test".`);
  }
  await prisma.$executeRawUnsafe(`
    TRUNCATE
      inventory.stock_reservations, purchasing.goods_receipt_lines, purchasing.goods_receipts, purchasing.purchase_order_lines, purchasing.purchase_orders,
      orders.deliveries, orders.quote_line_items, orders.quotes,
      orders.order_line_items, orders.orders, orders.customers,
      production.production_run_materials, production.production_runs, production.jobs, production.recipe_lines, production.recipes,
      inventory.stock_movements, inventory.inventory_items,
      finance.entries, finance.supplier_bills, finance.recurring_bills, finance.budgets,
      finance.suppliers, finance.receipts, finance.accounts,
      public.session, public.users
    CASCADE
  `);
}

export async function createUser(role: Role, opts: { active?: boolean } = {}) {
  const password = `pw-${uid()}`;
  const user = await prisma.user.create({
    data: {
      name: `${role} ${uid()}`,
      email: `${role}-${uid()}@test.local`,
      role,
      active: opts.active ?? true,
      passwordHash: await bcrypt.hash(password, 4), // low cost keeps tests fast
    },
  });
  return { ...user, password };
}

/** Session cookie from a response — the last Set-Cookie wins (re-login clears, then sets). */
export function sessionCookie(res: { headers: Record<string, unknown> }): string | undefined {
  const raw = res.headers['set-cookie'];
  const cookies = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
  return cookies.at(-1)?.split(';')[0];
}

export async function login(app: FastifyInstance, email: string, password: string, cookie?: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email, password },
    headers: cookie ? { cookie } : {},
  });
  return { res, cookie: sessionCookie(res) };
}

/** A client bound to one session: `await as('GET', '/api/...')`. */
export function client(app: FastifyInstance, cookie?: string) {
  return async (method: InjectOptions['method'], url: string, payload?: object) => {
    const res = await app.inject({ method, url, payload, headers: cookie ? { cookie } : {} });
    return { status: res.statusCode, body: res.body ? res.json() : null, headers: res.headers };
  };
}

/** Log in a fresh user of the given role and return a bound client. */
export async function signedIn(app: FastifyInstance, role: Role = 'owner') {
  const user = await createUser(role);
  const { cookie } = await login(app, user.email, user.password);
  if (!cookie) throw new Error('login did not set a session cookie');
  return { user, cookie, api: client(app, cookie) };
}

export async function createItem(
  api: ReturnType<typeof client>,
  itemType: 'raw_material' | 'finished_good',
  opts: { stock?: number; threshold?: number; name?: string } = {}
) {
  const item = (await api('POST', '/api/inventory/items', {
    name: opts.name ?? `${itemType} ${uid()}`,
    itemType,
    unitOfMeasure: 'kg',
    lowStockThreshold: opts.threshold ?? 0,
  })).body;
  if (opts.stock) {
    await api('POST', '/api/inventory/movements', { itemId: item.id, movementType: 'receipt', quantity: opts.stock });
  }
  return item as { id: string; name: string };
}

/** A fresh idempotency key, as the UI generates one per form submission. */
export const key = () => `test-${uid()}-${Math.random().toString(36).slice(2, 10)}`;
