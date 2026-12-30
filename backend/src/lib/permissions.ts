import type { FastifyRequest } from 'fastify';
import { ForbiddenError } from './errors.js';

export type Role = 'owner' | 'finance' | 'staff' | 'viewer';

/**
 * Who may do what (system.md §1.1). Enforced on the server for every write; the UI
 * only mirrors it. All signed-in roles can read the operations screens.
 */
export const PERMISSIONS = {
  manageUsers: ['owner'],
  manageOperations: ['owner'], // orders, customers, jobs, inventory catalog
  logProduction: ['owner', 'staff'], // production runs and stock movements
  viewFinance: ['owner', 'finance'], // staff see only their own submissions
  addMoney: ['owner', 'finance'], // income, transfers, bill payments, accounts
  addExpense: ['owner', 'finance', 'staff'], // staff: pending approval
  approveFinance: ['owner', 'finance'], // finance: never their own entry
  manageFinanceSetup: ['owner'], // categories, budgets
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: string | undefined, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly string[]).includes(role ?? '');
}

export function requirePermission(request: FastifyRequest, permission: Permission): void {
  if (!can(request.session.userRole, permission)) {
    throw new ForbiddenError();
  }
}
