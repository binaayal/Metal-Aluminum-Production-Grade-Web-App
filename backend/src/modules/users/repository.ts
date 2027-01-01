import prisma from '../../lib/prisma.js';
import type { Role } from '@prisma/client';
import type { UserResponse } from './types.js';

function toUserResponse(user: { id: string; name: string; email: string; role: Role; active: boolean; isPartner: boolean; lastLoginAt: Date | null; createdAt: Date; updatedAt: Date }): UserResponse {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    active: user.active,
    isPartner: user.isPartner,
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

export async function findAllUsers(): Promise<UserResponse[]> {
  const users = await prisma.user.findMany({
    orderBy: { createdAt: 'desc' },
  });
  return users.map(toUserResponse);
}

export async function findUserById(id: string) {
  return prisma.user.findUnique({ where: { id } });
}

/** Names of the accounts someone holds (a partner's money, for the settlement). */
export async function heldAccountNames(userId: string): Promise<string[]> {
  const rows = await prisma.financeAccount.findMany({ where: { holderId: userId }, select: { name: true }, orderBy: { name: 'asc' } });
  return rows.map((r) => r.name);
}

export async function findUserByEmail(email: string) {
  return prisma.user.findUnique({ where: { email: email.toLowerCase() } });
}

export async function createUser(data: {
  name: string;
  email: string;
  passwordHash: string;
  role: Role;
}): Promise<UserResponse> {
  const user = await prisma.user.create({
    data: {
      name: data.name,
      email: data.email.toLowerCase(),
      passwordHash: data.passwordHash,
      role: data.role,
      active: true,
    },
  });
  return toUserResponse(user);
}

export async function updateUser(
  id: string,
  data: { name?: string; role?: Role; active?: boolean; isPartner?: boolean }
): Promise<UserResponse> {
  // Deactivation and session revocation commit together, so a deactivated user
  // never keeps a usable session row (NFR-2.1)
  const user = await prisma.$transaction(async (tx) => {
    const updated = await tx.user.update({ where: { id }, data });
    if (data.active === false) {
      await tx.$executeRaw`DELETE FROM public.session WHERE sess->>'userId' = ${id}`;
    }
    return updated;
  });
  return toUserResponse(user);
}

export const setPassword = (id: string, passwordHash: string, changedAt: Date) =>
  prisma.user.update({ where: { id }, data: { passwordHash, passwordChangedAt: changedAt } });

/** Recent sign-in attempts, newest first (optionally for one user). */
export async function findLoginEvents(params: { userId?: string; limit: number }) {
  const rows = await prisma.loginEvent.findMany({
    where: params.userId ? { userId: params.userId } : {},
    include: { user: { select: { name: true } } },
    orderBy: { createdAt: 'desc' },
    take: params.limit,
  });
  return rows.map((e) => ({
    id: e.id,
    userId: e.userId,
    userName: e.user?.name ?? null,
    email: e.email,
    success: e.success,
    reason: e.reason,
    ip: e.ip,
    userAgent: e.userAgent,
    createdAt: e.createdAt.toISOString(),
  }));
}
