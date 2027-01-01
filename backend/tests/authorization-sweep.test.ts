import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { resetDatabase, signedIn, startApp } from './helpers.js';
import { can, type Permission, type Role } from '../src/lib/permissions.js';

/**
 * Who may call every API route, enforced on the server (system.md working rules).
 * 'public': no session needed; 'signedIn': any role; otherwise the permission the
 * route requires (see lib/permissions.ts for which roles have it).
 *
 * Adding a route without adding it here fails the first test below, so every new
 * endpoint gets an explicit, reviewed permission.
 */
const RULES = new Map<string, 'public' | 'signedIn' | Permission>([
  ['POST /api/auth/login', 'public'],
  ['POST /api/auth/logout', 'public'],
  ['POST /api/auth/password', 'signedIn'], // your own password; needs the current one
  ['PUT /api/auth/locale', 'signedIn'], // your own display language
  ['POST /api/client-errors', 'public'], // browser crash reports: small, rate limited, logged only
  ['GET /api/auth/me', 'signedIn'],
  ['GET /api/finance/accounts', 'viewFinance'],
  ['GET /api/finance/accounts/:id/statement', 'viewFinance'],
  ['GET /api/finance/accounts/options', 'addExpense'],
  ['GET /api/finance/partners', 'viewFinance'],
  ['GET /api/finance/settlements/week', 'viewFinance'],
  ['GET /api/finance/settlements', 'viewFinance'],
  ['POST /api/finance/settlements/close', 'approveFinance'],
  ['POST /api/finance/settlements/reopen', 'manageFinanceSetup'],
  ['GET /api/finance/workers', 'viewFinance'],
  ['POST /api/finance/workers', 'addMoney'],
  ['PATCH /api/finance/workers/:id', 'addMoney'],
  ['GET /api/finance/workers/:id/records', 'viewFinance'],
  ['POST /api/finance/workers/:id/advances', 'addMoney'],
  ['POST /api/finance/workers/:id/payments', 'addMoney'],
  ['POST /api/finance/payroll/:id/void', 'addMoney'],
  ['POST /api/finance/accounts', 'addMoney'],
  ['PATCH /api/finance/accounts/:id', 'addMoney'],
  ['GET /api/finance/entries', 'addExpense'],
  ['GET /api/finance/entries/:id', 'addExpense'],
  ['POST /api/finance/entries/:id/reverse', 'approveFinance'],
  ['POST /api/finance/entries/:id/approve', 'approveFinance'],
  ['POST /api/finance/entries/:id/reject', 'approveFinance'],
  ['POST /api/finance/entries/:id/receipts', 'addExpense'],
  ['POST /api/finance/income', 'addMoney'],
  ['POST /api/finance/expenses', 'addExpense'],
  ['GET /api/finance/approvals', 'approveFinance'],
  ['POST /api/finance/claims/pay', 'addMoney'],
  ['POST /api/finance/receipts', 'addExpense'],
  ['GET /api/finance/receipts/:id', 'addExpense'],
  ['GET /api/finance/categories', 'addExpense'],
  ['GET /api/finance/budgets', 'viewFinance'],
  ['PUT /api/finance/budgets', 'manageFinanceSetup'],
  ['POST /api/finance/categories', 'manageFinanceSetup'],
  ['POST /api/finance/categories/:id/subcategories', 'manageFinanceSetup'],
  ['PATCH /api/finance/categories/:id', 'manageFinanceSetup'],
  ['PATCH /api/finance/subcategories/:id', 'manageFinanceSetup'],
  ['GET /api/finance/suppliers', 'addExpense'],
  ['POST /api/finance/suppliers', 'addMoney'],
  ['PATCH /api/finance/suppliers/:id', 'addMoney'],
  ['GET /api/finance/bills', 'viewFinance'],
  ['GET /api/finance/bills/due', 'viewFinance'],
  ['POST /api/finance/bills', 'addMoney'],
  ['POST /api/finance/bills/:id/void', 'addMoney'],
  ['POST /api/finance/bills/:id/payments', 'addMoney'],
  ['GET /api/finance/recurring-bills', 'viewFinance'],
  ['POST /api/finance/recurring-bills', 'addMoney'],
  ['PATCH /api/finance/recurring-bills/:id', 'addMoney'],
  ['GET /api/finance/orders/:id/payments', 'viewFinance'],
  ['GET /api/finance/owed/customers', 'viewFinance'],
  ['GET /api/finance/owed/suppliers', 'viewFinance'],
  ['GET /api/finance/reports/weekly', 'viewFinance'],
  ['GET /api/finance/reports/monthly', 'viewFinance'],
  ['POST /api/finance/transfers', 'addMoney'],
  ['GET /api/inventory/items', 'signedIn'],
  ['POST /api/inventory/items', 'manageOperations'],
  ['GET /api/inventory/items/:id', 'signedIn'],
  ['GET /api/inventory/items/:id/movements', 'signedIn'],
  ['GET /api/inventory/items/:id/reservations', 'signedIn'],
  ['POST /api/inventory/reservations/:id/release', 'manageOperations'],
  ['POST /api/inventory/movements', 'logProduction'],
  ['GET /api/orders/customers', 'signedIn'],
  ['POST /api/orders/customers', 'manageOperations'],
  ['GET /api/orders', 'signedIn'],
  ['POST /api/orders', 'manageOperations'],
  ['GET /api/orders/quotes', 'signedIn'],
  ['GET /api/orders/quotes/:id', 'signedIn'],
  ['POST /api/orders/quotes', 'manageOperations'],
  ['PATCH /api/orders/quotes/:id', 'manageOperations'],
  ['POST /api/orders/quotes/:id/send', 'manageOperations'],
  ['POST /api/orders/quotes/:id/reject', 'manageOperations'],
  ['POST /api/orders/quotes/:id/accept', 'manageOperations'],
  ['POST /api/orders/:id/delivery', 'manageOperations'],
  ['GET /api/orders/:id/stock', 'signedIn'],
  ['POST /api/orders/:id/reserve', 'manageOperations'],
  ['POST /api/orders/:id/jobs', 'manageOperations'],
  ['PATCH /api/orders/:id/pricing', 'manageOperations'],
  ['GET /api/orders/:id', 'signedIn'],
  ['PATCH /api/orders/:id', 'manageOperations'],
  ['GET /api/production/jobs/:id/costs', 'viewFinance'],
  ['GET /api/production/costs/items/:itemId', 'viewFinance'],
  ['PUT /api/production/costs/items/:itemId/standard', 'manageOperations'],
  ['GET /api/production/jobs/:id/materials', 'signedIn'],
  ['POST /api/production/jobs/:id/reserve-materials', 'manageOperations'],
  ['GET /api/production/recipes', 'signedIn'],
  ['GET /api/production/recipes/product/:finishedGoodId', 'signedIn'],
  ['POST /api/production/recipes', 'manageOperations'],
  ['POST /api/production/recipes/product/:finishedGoodId/retire', 'manageOperations'],
  ['GET /api/production/jobs', 'signedIn'],
  ['POST /api/production/jobs', 'manageOperations'],
  ['GET /api/production/jobs/:id', 'signedIn'],
  ['PATCH /api/production/jobs/:id', 'manageOperations'],
  ['POST /api/production/jobs/:id/runs', 'logProduction'],
  ['GET /api/purchasing/orders', 'signedIn'],
  ['GET /api/purchasing/orders/:id', 'signedIn'],
  ['POST /api/purchasing/orders', 'manageOperations'],
  ['PATCH /api/purchasing/orders/:id', 'manageOperations'],
  ['POST /api/purchasing/orders/:id/receipts', 'logProduction'],
  ['POST /api/purchasing/orders/:id/bills', 'addMoney'],
  ['POST /api/purchasing/orders/:id/send', 'manageOperations'],
  ['POST /api/purchasing/orders/:id/cancel', 'manageOperations'],
  ['POST /api/purchasing/orders/:id/close', 'manageOperations'],
  ['GET /api/reports/order-margins', 'viewFinance'],
  ['GET /api/reports/order-margins/:orderId', 'viewFinance'],
  ['GET /api/reports/today', 'signedIn'], // money sections filtered by role inside
  ['GET /api/reports/summary', 'signedIn'],
  ['GET /api/reports/production', 'signedIn'],
  ['GET /api/reports/inventory', 'signedIn'],
  ['GET /api/reports/orders', 'signedIn'],
  ['GET /api/users', 'manageUsers'],
  ['GET /api/users/login-events', 'manageUsers'],
  ['POST /api/users/:id/password', 'manageUsers'],
  ['POST /api/users', 'manageUsers'],
  ['PATCH /api/users/:id', 'manageUsers'],
  ['GET /health', 'public'],
]);

const ROLES: Role[] = ['owner', 'finance', 'staff', 'viewer'];
const ZERO = '00000000-0000-0000-0000-000000000000';
const concrete = (url: string) => url.replace(/:[A-Za-z]+/g, ZERO);

let app: FastifyInstance;
let sessions: Record<Role, Awaited<ReturnType<typeof signedIn>>>;

beforeAll(async () => {
  await resetDatabase();
  app = await startApp();
  const list = await Promise.all(ROLES.map((r) => signedIn(app, r)));
  sessions = Object.fromEntries(ROLES.map((r, i) => [r, list[i]])) as typeof sessions;
});
afterAll(async () => {
  await app.close();
});

describe('authorization sweep: every route', () => {
  it('has an explicit rule for every registered route, and no stale rules', () => {
    const registered = app.routeList.filter((r) => r.url.startsWith('/api/') || r.url === '/health').map((r) => `${r.method} ${r.url}`);
    expect(registered.filter((r) => !RULES.has(r))).toEqual([]); // add new routes to RULES
    expect([...RULES.keys()].filter((r) => !registered.includes(r))).toEqual([]); // remove rules for routes that are gone
  });

  it('marks as public only the routes that really are', () => {
    const publicRoutes = app.routeList.filter((r) => r.public).map((r) => `${r.method} ${r.url}`).sort();
    const listed = [...RULES].filter(([, rule]) => rule === 'public').map(([route]) => route).sort();
    expect(publicRoutes).toEqual(listed);
    expect(listed).toEqual(['GET /health', 'POST /api/auth/login', 'POST /api/auth/logout', 'POST /api/client-errors'].sort());
  });

  it('refuses every non-public route without a session', async () => {
    const leaks: string[] = [];
    for (const [route, rule] of RULES) {
      if (rule === 'public') continue;
      const [method, url] = route.split(' ');
      const res = await app.inject({ method: method as InjectOptions['method'], url: concrete(url), ...(method !== 'GET' && { payload: {} }) });
      if (res.statusCode !== 401) leaks.push(`${route} → ${res.statusCode}`);
    }
    expect(leaks).toEqual([]);
  });

  it('gives each role 403 exactly where it lacks the permission, and never a server error', async () => {
    const wrong: string[] = [];
    for (const [route, rule] of RULES) {
      if (rule === 'public' || rule === 'signedIn') continue;
      const [method, url] = route.split(' ');
      for (const role of ROLES) {
        const res = await sessions[role].api(method as InjectOptions['method'], concrete(url), method === 'GET' ? undefined : {});
        const allowed = can(role, rule);
        if (res.status >= 500) wrong.push(`${route} as ${role} → ${res.status}`);
        else if (!allowed && res.status !== 403) wrong.push(`${route} as ${role} → ${res.status}, expected 403`);
        else if (allowed && res.status === 403) wrong.push(`${route} as ${role} → 403, but ${role} has ${rule}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('lets every role read the routes open to any signed-in user without a server error', async () => {
    const wrong: string[] = [];
    for (const [route, rule] of RULES) {
      if (rule !== 'signedIn' || !route.startsWith('GET ')) continue;
      for (const role of ROLES) {
        const res = await sessions[role].api('GET', concrete(route.slice(4)));
        if (res.status === 401 || res.status === 403 || res.status >= 500) wrong.push(`${route} as ${role} → ${res.status}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});
