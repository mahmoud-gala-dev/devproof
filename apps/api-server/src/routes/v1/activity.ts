import { z } from 'zod';
import type { AppInstance } from '../../types.js';
import { paginationSchema } from '@devproof/shared-validation';
import { requireCapability } from '../../plugins/auth.js';

const query = paginationSchema.extend({ entityType: z.string().max(60).optional() });

export async function activityRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/activity',
    { preHandler: requireCapability('activity:read'), schema: { tags: ['activity'], summary: 'Organization activity', querystring: query } },
    async (request) => {
      const auth = request.auth!;
      const parsed = request.query as z.infer<typeof query>;
      return app.services.activity.list(auth.organizationId, parsed);
    },
  );
}
