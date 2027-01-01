import prisma from '../../lib/prisma.js';
import { UnauthorizedError, ValidationError } from '../../lib/errors.js';
import { hashPassword, passwordProblem, verifyPassword } from '../../lib/passwords.js';
import { t } from '../../i18n/index.js';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: string;
  active: boolean;
  locale: string;
  passwordChangedAt: Date | null;
}

export { LOCALES, type Locale } from '../../i18n/index.js';
import type { Locale } from '../../i18n/index.js';

export interface LoginMeta {
  ip?: string;
  userAgent?: string;
}

let lastPrune = 0;
/** Keep a year of sign-in history; pruned at most once a day per instance. */
async function pruneLoginEvents() {
  if (Date.now() - lastPrune < 86_400_000) return;
  lastPrune = Date.now();
  await prisma.loginEvent.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 365 * 86_400_000) } } });
}

export async function authenticateUser(email: string, password: string, meta: LoginMeta = {}): Promise<SessionUser> {
  const user = await prisma.user.findUnique({
    where: { email: email.toLowerCase() },
  });
  // Always run the hash comparison, so unknown emails take as long as wrong passwords
  const validPassword = await verifyPassword(password, user?.passwordHash ?? null);
  const reason = !user ? 'unknown_email' : !validPassword ? 'bad_password' : !user.active ? 'inactive' : 'ok';
  await prisma.loginEvent.create({
    data: {
      userId: user?.id ?? null,
      email: email.toLowerCase().slice(0, 255),
      success: reason === 'ok',
      reason,
      ip: meta.ip?.slice(0, 64) ?? null,
      userAgent: meta.userAgent?.slice(0, 300) ?? null,
    },
  });
  if (reason !== 'ok') {
    throw new UnauthorizedError(t('auth.invalidLogin'));
  }
  await prisma.user.update({ where: { id: user!.id }, data: { lastLoginAt: new Date() } });
  await pruneLoginEvents().catch(() => undefined);

  return {
    id: user!.id,
    name: user!.name,
    email: user!.email,
    role: user!.role,
    active: user!.active,
    locale: user!.locale,
    passwordChangedAt: user!.passwordChangedAt,
  };
}

/** Change your own password. Your other sessions are signed out; returns the change time. */
export async function changeOwnPassword(userId: string, currentPassword: string, newPassword: string): Promise<Date> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.active) throw new UnauthorizedError(t('auth.signInAgain'));
  if (!(await verifyPassword(currentPassword, user.passwordHash))) {
    throw new ValidationError(t('auth.wrongCurrentPassword'), { currentPassword: t('field.incorrect') });
  }
  if (await verifyPassword(newPassword, user.passwordHash)) {
    throw new ValidationError(t('auth.samePassword'), { newPassword: t('field.sameAsCurrent') });
  }
  const problem = passwordProblem(newPassword, { email: user.email, name: user.name });
  if (problem) throw new ValidationError(problem, { newPassword: problem });
  const changedAt = new Date();
  await prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(newPassword), passwordChangedAt: changedAt } });
  return changedAt;
}

export async function getUserById(id: string): Promise<SessionUser | null> {
  const user = await prisma.user.findUnique({
    where: { id },
  });

  if (!user || !user.active) {
    return null;
  }

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    active: user.active,
    locale: user.locale,
    passwordChangedAt: user.passwordChangedAt,
  };
}

/** Your own display language; kept on your account so it follows you to any device. */
export async function setOwnLocale(userId: string, locale: Locale): Promise<void> {
  await prisma.user.update({ where: { id: userId }, data: { locale } });
}
