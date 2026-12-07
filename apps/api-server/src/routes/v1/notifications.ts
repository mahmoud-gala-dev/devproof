import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AppInstance } from '../../types.js';
import { notifications } from '@devproof/database';
import { paginationSchema } from '@devproof/shared-validation';
import { notFound } from '../../errors.js';
import { requireAuth } from '../../plugins/auth.js';

export async function notificationRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/notifications',
    { preHandler: requireAuth(), schema: { tags: ['notifications'], summary: 'List notifications', querystring: paginationSchema } },
    async (request) => {
      const auth = request.auth!;
      const query = request.query as z.infer<typeof paginationSchema>;
      const where = and(eq(notifications.organizationId, auth.organizationId));
      const [countRow] = await app.db
        .select({
          total: sql<number>`count(*)::int`,
          unread: sql<number>`count(*) filter (where ${notifications.readAt} is null)::int`,
        })
        .from(notifications)
        .where(where);
      const items = await app.db
        .select()
        .from(notifications)
        .where(where)
        .orderBy(desc(notifications.createdAt))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize);
      return {
        items,
        unread: countRow?.unread ?? 0,
        page: query.page,
        pageSize: query.pageSize,
        total: countRow?.total ?? 0,
        totalPages: Math.max(1, Math.ceil((countRow?.total ?? 0) / query.pageSize)),
      };
    },
  );

  app.post(
    '/notifications/:id/read',
    { preHandler: requireAuth(), schema: { tags: ['notifications'], summary: 'Mark one notification read', params: z.object({ id: z.string().uuid() }) } },
    async (request, reply) => {
      const auth = request.auth!;
      const { id } = request.params as { id: string };
      const updated = await app.db
        .update(notifications)
        .set({ readAt: new Date() })
        .where(and(eq(notifications.id, id), eq(notifications.organizationId, auth.organizationId)))
        .returning({ id: notifications.id });
      if (updated.length === 0) throw notFound('Notification not found');
      return reply.status(204).send();
    },
  );

  app.post(
    '/notifications/read-all',
    { preHandler: requireAuth(), schema: { tags: ['notifications'], summary: 'Mark all notifications read' } },
    async (request, reply) => {
      const auth = request.auth!;
      await app.db
        .update(notifications)
        .set({ readAt: new Date() })
        .where(and(eq(notifications.organizationId, auth.organizationId), isNull(notifications.readAt)));
      return reply.status(204).send();
    },
  );
}
