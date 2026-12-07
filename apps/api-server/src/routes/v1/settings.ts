import { eq } from 'drizzle-orm';
import type { AppInstance } from '../../types.js';
import { organizations } from '@devproof/database';
import { updateOrganizationSchema } from '@devproof/shared-validation';
import { notFound } from '../../errors.js';
import { requireAuth, requireCapability } from '../../plugins/auth.js';

export async function settingsRoutes(app: AppInstance): Promise<void> {
  app.get('/settings', { preHandler: requireAuth(), schema: { tags: ['settings'], summary: 'Organization settings' } }, async (request) => {
    const auth = request.auth!;
    const [row] = await app.db.select().from(organizations).where(eq(organizations.id, auth.organizationId)).limit(1);
    if (!row) throw notFound('Organization not found');
    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      defaultLocale: row.defaultLocale,
      defaultTheme: row.defaultTheme,
      updatedAt: row.updatedAt,
    };
  });

  app.patch(
    '/settings',
    {
      preHandler: requireCapability('settings:write'),
      schema: { tags: ['settings'], summary: 'Update organization settings', body: updateOrganizationSchema },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const body = request.body as { name?: string; defaultLocale?: 'en' | 'ar'; defaultTheme?: 'dark' | 'light' };
      await app.db
        .update(organizations)
        .set({ ...body, updatedAt: new Date() })
        .where(eq(organizations.id, auth.organizationId));
      await app.services.activity.record({
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        action: 'SETTINGS_UPDATED',
        entityType: 'organization',
        entityId: auth.organizationId,
        summary: 'Updated workspace settings',
        metadata: { fields: Object.keys(body) },
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      return reply.status(204).send();
    },
  );
}
