import prisma from '../../lib/prisma.js';
import type { Role } from '@prisma/client';
import type { UserResponse } from './types.js';

function toUserResponse(user: { id: string; name: string; email: string; role: Role; active: boolean; createdAt: Date; updatedAt: Date }): UserResponse {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    active: user.active,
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
  data: { name?: string; role?: Role; active?: boolean }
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
