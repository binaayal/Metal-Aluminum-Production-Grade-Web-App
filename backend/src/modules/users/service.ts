import { hashPassword, passwordProblem } from '../../lib/passwords.js';
import { ValidationError, NotFoundError } from '../../lib/errors.js';
import * as repo from './repository.js';
import type { Role } from '@prisma/client';
import type { UserResponse } from './types.js';
import { t } from '../../i18n/index.js';

export async function listUsers(): Promise<UserResponse[]> {
  return repo.findAllUsers();
}

export async function createUser(data: {
  name: string;
  email: string;
  password: string;
  role: string;
}): Promise<UserResponse> {
  // Check for duplicate email
  const existing = await repo.findUserByEmail(data.email);
  if (existing) {
    throw new ValidationError(t('users.emailExists'), {
      email: t('field.emailTaken'),
    });
  }

  const problem = passwordProblem(data.password, { email: data.email, name: data.name });
  if (problem) throw new ValidationError(problem, { password: problem });
  const passwordHash = await hashPassword(data.password);
  return repo.createUser({
    name: data.name,
    email: data.email,
    passwordHash,
    role: data.role as Role,
  });
}

export async function updateUser(
  id: string,
  data: { name?: string; role?: string; active?: boolean; isPartner?: boolean },
  actorId: string
): Promise<UserResponse> {
  const existing = await repo.findUserById(id);
  if (!existing) {
    throw new NotFoundError('User', id);
  }

  // Owners can't lock themselves out. Since the actor always remains an active
  // owner, this also guarantees at least one active owner exists.
  if (id === actorId) {
    if (data.active === false) {
      throw new ValidationError(t('users.cannotDeactivateSelf'));
    }
    if (data.role !== undefined && data.role !== existing.role) {
      throw new ValidationError(t('users.cannotChangeOwnRole'));
    }
  }

  // A partner's accounts would silently become shared money; move them first
  if (data.isPartner === false && existing.isPartner) {
    const held = await repo.heldAccountNames(id);
    if (held.length > 0) throw new ValidationError(t('users.partnerHoldsAccounts', { accounts: held.join(', ') }), { isPartner: t('field.holdsAccounts') });
  }

  return repo.updateUser(id, {
    name: data.name,
    role: data.role as Role | undefined,
    active: data.active,
    isPartner: data.isPartner,
  });
}

/**
 * Owner sets a new password for someone else (they forgot theirs). All of that user's
 * sessions are signed out. Your own password is changed with your current one instead.
 */
export async function resetPassword(id: string, newPassword: string, actorId: string): Promise<void> {
  if (id === actorId) throw new ValidationError(t('users.useChangePassword'));
  const user = await repo.findUserById(id);
  if (!user) throw new NotFoundError('User', id);
  const problem = passwordProblem(newPassword, { email: user.email, name: user.name });
  if (problem) throw new ValidationError(problem, { newPassword: problem });
  await repo.setPassword(id, await hashPassword(newPassword), new Date());
}

export const listLoginEvents = (params: { userId?: string; limit: number }) => repo.findLoginEvents(params);
