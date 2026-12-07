import { z } from 'zod';
import type { AppInstance } from '../../types.js';
import { idParamSchema } from '@devproof/shared-validation';
import { requireCapability } from '../../plugins/auth.js';
import { notFound } from '../../errors.js';

const historyQuery = z.object({ limit: z.coerce.number().int().min(1).max(50).default(20) });

export async function testRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/projects/:id/tests',
    {
      preHandler: requireCapability('projects:read'),
      schema: { tags: ['tests'], summary: 'Recent test runs for a project', params: idParamSchema, querystring: historyQuery },
    },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      const { limit } = request.query as z.infer<typeof historyQuery>;
      return { items: await app.services.tests.list(auth.organizationId, id, limit) };
    },
  );

  app.get(
    '/projects/:id/tests/:runId',
    {
      preHandler: requireCapability('projects:read'),
      schema: { tags: ['tests'], summary: 'One test run with its cases', params: idParamSchema.extend({ runId: z.string().uuid() }) },
    },
    async (request) => {
      const auth = request.auth!;
      const { id, runId } = request.params as z.infer<typeof idParamSchema> & { runId: string };
      const runs = await app.services.tests.list(auth.organizationId, id, 50);
      const run = runs.find((item) => item.id === runId);
      if (!run) throw notFound('This test run does not exist for this project');
      return run;
    },
  );
}
