import { z } from 'zod';
import type { AppInstance } from '../../types.js';
import {
  createProjectSchema,
  createVersionSchema,
  idParamSchema,
  paginationSchema,
  projectQuerySchema,
  updateProjectSchema,
  updateVersionSchema,
} from '@devproof/shared-validation';
import { requireCapability } from '../../plugins/auth.js';

const listQuery = paginationSchema.merge(projectQuerySchema);
const versionParams = idParamSchema.extend({ versionId: z.string().uuid() });
const activityQuery = paginationSchema;

export async function projectRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/projects',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['projects'], summary: 'List projects', querystring: listQuery } },
    async (request) => {
      const auth = request.auth!;
      return app.services.projects.list(auth.organizationId, request.query as z.infer<typeof listQuery>);
    },
  );

  app.post(
    '/projects',
    { preHandler: requireCapability('projects:write'), schema: { tags: ['projects'], summary: 'Create a project', body: createProjectSchema } },
    async (request, reply) => {
      const auth = request.auth!;
      const body = request.body as z.infer<typeof createProjectSchema>;
      const created = await app.services.projects.create(auth.organizationId, auth.userId, body, {
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      return reply.status(201).send(created);
    },
  );

  app.get(
    '/projects/:id',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['projects'], summary: 'Project detail', params: idParamSchema } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      return app.services.projects.get(auth.organizationId, id);
    },
  );

  app.patch(
    '/projects/:id',
    {
      preHandler: requireCapability('projects:write'),
      schema: { tags: ['projects'], summary: 'Update a project', params: idParamSchema, body: updateProjectSchema },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      await app.services.projects.update(auth.organizationId, auth.userId, id, request.body as z.infer<typeof updateProjectSchema>, {
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      return reply.status(204).send();
    },
  );

  app.delete(
    '/projects/:id',
    {
      preHandler: requireCapability('projects:delete'),
      schema: {
        tags: ['projects'],
        summary: 'Delete a project (soft delete, requires confirm=true)',
        params: idParamSchema,
        querystring: z.object({ confirm: z.literal('true') }),
      },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      await app.services.projects.delete(auth.organizationId, auth.userId, id, {
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      return reply.status(204).send();
    },
  );

  app.get(
    '/projects/:id/versions',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['project-versions'], summary: 'List versions', params: idParamSchema } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      return { items: await app.services.versions.list(auth.organizationId, id) };
    },
  );

  app.post(
    '/projects/:id/versions',
    {
      preHandler: requireCapability('projects:write'),
      schema: { tags: ['project-versions'], summary: 'Create a version', params: idParamSchema, body: createVersionSchema },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      const created = await app.services.versions.create(
        auth.organizationId,
        auth.userId,
        id,
        request.body as z.infer<typeof createVersionSchema>,
        { ip: request.ip, userAgent: request.headers['user-agent'] ?? null },
      );
      return reply.status(201).send(created);
    },
  );

  app.patch(
    '/projects/:id/versions/:versionId',
    {
      preHandler: requireCapability('projects:write'),
      schema: { tags: ['project-versions'], summary: 'Update a version', params: versionParams, body: updateVersionSchema },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { id, versionId } = request.params as z.infer<typeof versionParams>;
      await app.services.versions.update(
        auth.organizationId,
        auth.userId,
        id,
        versionId,
        request.body as z.infer<typeof updateVersionSchema>,
      );
      return reply.status(204).send();
    },
  );

  app.delete(
    '/projects/:id/versions/:versionId',
    {
      preHandler: requireCapability('projects:write'),
      schema: { tags: ['project-versions'], summary: 'Delete a version', params: versionParams },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { id, versionId } = request.params as z.infer<typeof versionParams>;
      await app.services.versions.delete(auth.organizationId, auth.userId, id, versionId);
      return reply.status(204).send();
    },
  );

  app.get(
    '/projects/:id/activity',
    {
      preHandler: requireCapability('activity:read'),
      schema: { tags: ['projects'], summary: 'Project activity', params: idParamSchema, querystring: activityQuery },
    },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      const query = request.query as z.infer<typeof activityQuery>;
      await app.services.projects.get(auth.organizationId, id);
      return app.services.activity.list(auth.organizationId, {
        page: query.page,
        pageSize: query.pageSize,
        entityType: 'project',
        entityId: id,
      });
    },
  );
}
