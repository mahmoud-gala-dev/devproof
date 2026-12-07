import { z } from 'zod';
import type { AppInstance } from '../../types.js';
import { createUserSchema, idParamSchema, updateUserSchema } from '@devproof/shared-validation';
import { requireCapability } from '../../plugins/auth.js';

export async function userRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/users',
    { preHandler: requireCapability('members:manage'), schema: { tags: ['users'], summary: 'List organization members' } },
    async (request) => {
      const auth = request.auth!;
      return { items: await app.services.users.list(auth.organizationId) };
    },
  );

  app.post(
    '/users',
    {
      preHandler: requireCapability('members:manage'),
      schema: { tags: ['users'], summary: 'Invite a member', body: createUserSchema },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const body = request.body as z.infer<typeof createUserSchema>;
      const created = await app.services.users.create({ organizationId: auth.organizationId, ...body });
      await app.services.activity.record({
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        action: 'USER_CREATED',
        entityType: 'user',
        entityId: created.id,
        summary: `Added ${body.email} as ${body.role}`,
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      return reply.status(201).send(created);
    },
  );

  app.patch(
    '/users/:id',
    {
      preHandler: requireCapability('members:manage'),
      schema: { tags: ['users'], summary: 'Update a member', params: idParamSchema, body: updateUserSchema },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      const body = request.body as z.infer<typeof updateUserSchema>;
      await app.services.users.update(auth.organizationId, id, body);
      return reply.status(204).send();
    },
  );
}
