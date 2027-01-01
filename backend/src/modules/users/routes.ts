import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { requirePermission } from '../../lib/permissions.js';
import * as userService from './service.js';

const CreateUserBody = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(1).max(200), // rules in lib/passwords.ts
  role: z.enum(['owner', 'finance', 'staff', 'viewer']),
});

const UpdateUserBody = z.object({
  name: z.string().min(2).optional(),
  role: z.enum(['owner', 'finance', 'staff', 'viewer']).optional(),
  active: z.boolean().optional(),
  isPartner: z.boolean().optional(),
});

export async function registerUserRoutes(app: FastifyInstance): Promise<void> {

  // GET /api/users — Owner only
  app.get('/api/users', async (request: FastifyRequest, reply: FastifyReply) => {
    requirePermission(request, 'manageUsers');
    const users = await userService.listUsers();
    return reply.send(users);
  });

  // POST /api/users — Owner only
  app.post('/api/users', async (request: FastifyRequest, reply: FastifyReply) => {
    requirePermission(request, 'manageUsers');
    const body = CreateUserBody.parse(request.body);
    const user = await userService.createUser(body);
    return reply.code(201).send(user);
  });

  // GET /api/users/login-events — Owner only: recent sign-in attempts
  app.get('/api/users/login-events', async (request) => {
    requirePermission(request, 'manageUsers');
    const q = z.object({ userId: z.string().uuid().optional(), limit: z.coerce.number().int().min(1).max(500).default(100) }).parse(request.query);
    return userService.listLoginEvents(q);
  });

  // POST /api/users/:id/password — Owner only: set a new password for someone else
  app.post<{ Params: { id: string } }>('/api/users/:id/password', async (request, reply) => {
    requirePermission(request, 'manageUsers');
    const { newPassword } = z.object({ newPassword: z.string().min(1).max(200) }).parse(request.body);
    await userService.resetPassword(request.params.id, newPassword, request.session.userId!);
    return reply.code(204).send();
  });

  // PATCH /api/users/:id — Owner only
  app.patch<{ Params: { id: string } }>('/api/users/:id', async (request, reply) => {
    requirePermission(request, 'manageUsers');
    const body = UpdateUserBody.parse(request.body);
    const user = await userService.updateUser(request.params.id, body, request.session.userId!);
    return reply.send(user);
  });
}
