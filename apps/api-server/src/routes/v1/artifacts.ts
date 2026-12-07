import { z } from 'zod';
import { and, desc, eq } from 'drizzle-orm';
import { artifacts } from '@devproof/database';
import type { AppInstance } from '../../types.js';
import { idParamSchema } from '@devproof/shared-validation';
import { requireCapability } from '../../plugins/auth.js';
import { notFound } from '../../errors.js';

const listQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(50) });
const artifactParams = z.object({ id: z.string().uuid() });

/** Artifacts captured by an agent: screenshots, videos and reports, previewable in the product. */
export async function artifactRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/projects/:id/artifacts',
    {
      preHandler: requireCapability('projects:read'),
      schema: { tags: ['artifacts'], summary: 'Artifacts captured for a project', params: idParamSchema, querystring: listQuery },
    },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      const { limit } = request.query as z.infer<typeof listQuery>;
      const rows = await app.db
        .select()
        .from(artifacts)
        .where(and(eq(artifacts.organizationId, auth.organizationId), eq(artifacts.projectId, id)))
        .orderBy(desc(artifacts.createdAt))
        .limit(limit);
      return {
        items: rows.map((row) => ({
          id: row.id,
          kind: row.kind,
          mimeType: row.mimeType,
          byteSize: row.byteSize,
          originalName: row.originalName,
          sha256: row.sha256,
          jobId: row.jobId,
          createdAt: row.createdAt,
          url: `/api/v1/artifacts/${row.id}/file`,
        })),
      };
    },
  );

  app.get(
    '/artifacts/:id/file',
    {
      preHandler: requireCapability('projects:read'),
      schema: { tags: ['artifacts'], summary: 'The bytes of one artifact', params: artifactParams },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof artifactParams>;
      const [row] = await app.db
        .select()
        .from(artifacts)
        .where(and(eq(artifacts.id, id), eq(artifacts.organizationId, auth.organizationId)))
        .limit(1);
      if (!row) throw notFound('This artifact does not exist');
      const bytes = await app.artifacts.get(row.storageKey);
      return reply
        .header('content-type', row.mimeType)
        .header('content-disposition', `inline; filename="${row.originalName.replace(/["\\]/g, '')}"`)
        .header('cache-control', 'private, max-age=3600')
        .send(bytes);
    },
  );
}
