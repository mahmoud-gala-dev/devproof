import { z } from 'zod';
import type { AppInstance } from '../../types.js';
import { idParamSchema } from '@devproof/shared-validation';
import { requireCapability } from '../../plugins/auth.js';
import { badRequest, notFound } from '../../errors.js';

const createBody = z.object({ definitionKey: z.string().min(1).max(60).default('PROJECT_DELIVERY') });
const stepParams = z.object({ id: z.string().uuid(), key: z.string().min(1).max(80) });
const workflowParams = z.object({ id: z.string().uuid() });

export async function workflowRoutes(app: AppInstance): Promise<void> {
  app.post(
    '/projects/:id/workflows',
    {
      preHandler: requireCapability('projects:write'),
      schema: { tags: ['workflows'], summary: 'Create a delivery workflow run for a project', params: idParamSchema, body: createBody },
    },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      const { definitionKey } = request.body as z.infer<typeof createBody>;
      const project = await app.services.projects.get(auth.organizationId, id);
      if (!project) throw notFound('Project not found');
      try {
        return await app.services.workflows.create(auth.organizationId, id, definitionKey);
      } catch (error) {
        throw badRequest(error instanceof Error ? error.message : 'invalid workflow definition');
      }
    },
  );

  app.get(
    '/projects/:id/workflows',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['workflows'], summary: 'Workflow runs for a project', params: idParamSchema } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      return { items: await app.services.workflows.list(auth.organizationId, id) };
    },
  );

  app.get(
    '/workflows/:id',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['workflows'], summary: 'One workflow run with every step status', params: workflowParams } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof workflowParams>;
      try {
        return await app.services.workflows.view(auth.organizationId, id);
      } catch {
        throw notFound('Workflow not found');
      }
    },
  );

  app.post(
    '/workflows/:id/run',
    { preHandler: requireCapability('projects:write'), schema: { tags: ['workflows'], summary: 'Advance the workflow until it blocks, fails or waits for approval', params: workflowParams } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof workflowParams>;
      try {
        return await app.services.workflows.run(auth.organizationId, id);
      } catch {
        throw notFound('Workflow not found');
      }
    },
  );

  app.post(
    '/workflows/:id/steps/:key/retry',
    { preHandler: requireCapability('projects:write'), schema: { tags: ['workflows'], summary: 'Retry one step and resume the run', params: stepParams } },
    async (request) => {
      const auth = request.auth!;
      const { id, key } = request.params as z.infer<typeof stepParams>;
      try {
        return await app.services.workflows.retry(auth.organizationId, id, key);
      } catch {
        throw notFound('Workflow step not found');
      }
    },
  );
}
