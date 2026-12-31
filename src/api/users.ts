import { apiGet, apiPost, apiPatch } from './client';
import type { User } from '../types/domain';
import type { CreateUserInput, UpdateUserInput } from '../schemas/validation';

export async function getUsers(): Promise<User[]> {
  return apiGet<User[]>('/api/users');
}

export async function createUser(input: CreateUserInput): Promise<User> {
  return apiPost<User>('/api/users', input);
}

export async function updateUser(id: string, input: UpdateUserInput): Promise<User> {
  return apiPatch<User>(`/api/users/${id}`, input);
}

export interface LoginEvent {
  id: string;
  userId: string | null;
  userName: string | null;
  email: string;
  success: boolean;
  reason: 'ok' | 'bad_password' | 'unknown_email' | 'inactive';
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
}

export const getLoginEvents = (params: { userId?: string; limit?: number } = {}) =>
  apiGet<LoginEvent[]>('/api/users/login-events', { userId: params.userId, limit: params.limit ? String(params.limit) : undefined });

/** Owner sets a new password for someone else; they are signed out everywhere. */
export const resetPassword = (id: string, newPassword: string) => apiPost<void>(`/api/users/${id}/password`, { newPassword });

/** Change your own password; your other sessions are signed out. */
export const changeOwnPassword = (currentPassword: string, newPassword: string) => apiPost<void>('/api/auth/password', { currentPassword, newPassword });
