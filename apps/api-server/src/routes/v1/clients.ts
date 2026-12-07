import { z } from 'zod';
import type { AppInstance } from '../../types.js';
import {
  clientQuerySchema,
  createClientSchema,
  idParamSchema,
  paginationSchema,
  updateClientSchema,
} from '@devproof/shared-validation';
import { requireCapability } from '../../plugins/auth.js';

const listQuery = paginationSchema.merge(clientQuerySchema);

export async function clientRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/clients',
    { preHandler: requireCapability('clients:read'), schema: { tags: ['clients'], summary: 'List clients', querystring: listQuery } },
    async (request) => {
      const auth = request.auth!;
      const query = request.query as z.infer<typeof listQuery>;
      return app.services.clients.list(auth.organizationId, query);
    },
  );

  app.get(
    '/clients/:id',
    { preHandler: requireCapability('clients:read'), schema: { tags: ['clients'], summary: 'Client detail', params: idParamSchema } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      return app.services.clients.get(auth.organizationId, id);
    },
  );

  app.post(
    '/clients',
    { preHandler: requireCapability('clients:write'), schema: { tags: ['clients'], summary: 'Create a client', body: createClientSchema } },
    async (request, reply) => {
      const auth = request.auth!;
      const body = request.body as z.infer<typeof createClientSchema>;
      const created = await app.services.clients.create(auth.organizationId, auth.userId, body, {
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      return reply.status(201).send(created);
    },
  );

  app.patch(
    '/clients/:id',
    {
      preHandler: requireCapability('clients:write'),
      schema: { tags: ['clients'], summary: 'Update a client', params: idParamSchema, body: updateClientSchema },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      const body = request.body as z.infer<typeof updateClientSchema>;
      await app.services.clients.update(auth.organizationId, auth.userId, id, body, {
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      return reply.status(204).send();
    },
  );

  app.delete(
    '/clients/:id',
    {
      preHandler: requireCapability('clients:delete'),
      schema: {
        tags: ['clients'],
        summary: 'Delete a client (requires confirm=true and no linked projects)',
        params: idParamSchema,
        querystring: z.object({ confirm: z.literal('true') }),
      },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      await app.services.clients.delete(auth.organizationId, auth.userId, id, {
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      return reply.status(204).send();
    },
  );
}
