import type { Role } from '../types/domain';

// Mirrors backend/src/lib/permissions.ts (system.md §1.1). The server enforces every
// rule; the UI uses this only to decide what to show.
export const PERMISSIONS = {
  manageUsers: ['owner'],
  manageOperations: ['owner'],
  logProduction: ['owner', 'staff'],
  viewFinance: ['owner', 'finance'],
  addMoney: ['owner', 'finance'],
  addExpense: ['owner', 'finance', 'staff'],
  approveFinance: ['owner', 'finance'],
  manageFinanceSetup: ['owner']
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role | undefined, permission: Permission): boolean {
  return !!role && (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Owner',
  finance: 'Finance',
  staff: 'Staff',
  viewer: 'Viewer'
};
