import { z } from 'zod';
import type { AppInstance } from '../../types.js';
import { idParamSchema } from '@devproof/shared-validation';
import { requireCapability } from '../../plugins/auth.js';
import { notFound } from '../../errors.js';

const historyQuery = z.object({ limit: z.coerce.number().int().min(1).max(50).default(10) });

export async function analysisRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/projects/:id/analysis',
    {
      preHandler: requireCapability('projects:read'),
      schema: { tags: ['analysis'], summary: 'Latest static analysis for a project', params: idParamSchema },
    },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      const latest = await app.services.analyses.latest(auth.organizationId, id);
      if (!latest) throw notFound('This project has no analysis yet');
      return latest;
    },
  );

  app.get(
    '/projects/:id/analysis/history',
    {
      preHandler: requireCapability('projects:read'),
      schema: { tags: ['analysis'], summary: 'Analysis history for a project', params: idParamSchema, querystring: historyQuery },
    },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      const { limit } = request.query as z.infer<typeof historyQuery>;
      return { items: await app.services.analyses.history(auth.organizationId, id, limit) };
    },
  );
}
