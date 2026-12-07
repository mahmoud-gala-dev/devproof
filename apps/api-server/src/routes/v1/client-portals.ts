import { z } from 'zod';
import type { AppInstance } from '../../types.js';
import { idParamSchema } from '@devproof/shared-validation';
import { requireCapability } from '../../plugins/auth.js';
import { badRequest, notFound } from '../../errors.js';

const branding = z.object({
  title: z.string().min(2).max(120).optional(),
  companyName: z.string().max(120).nullish(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  introduction: z.string().max(4000).nullish(),
  features: z.array(z.object({ title: z.string().min(1).max(120), description: z.string().min(1).max(600) })).max(12).optional(),
  deliveryNotes: z.string().max(4000).nullish(),
  contactEmail: z.string().email().max(200).nullish(),
  contactPhone: z.string().max(40).nullish(),
  locale: z.enum(['en', 'ar']).optional(),
  theme: z.enum(['dark', 'light']).optional(),
  logoArtifactId: z.string().uuid().nullish(),
  expiresAt: z.string().datetime().nullish(),
});

const createBody = branding.extend({ title: z.string().min(2).max(120) });
const updateBody = branding.extend({ password: z.string().min(12).max(200).nullish() });
const publishBody = z.object({
  artifactIds: z.array(z.string().uuid()).min(1).max(60),
  labels: z.record(z.string()).optional(),
});
const accessBody = z.object({
  label: z.string().max(120).optional(),
  expiresInHours: z.number().int().min(1).max(24 * 365).optional(),
});
const portalParams = z.object({ id: z.string().uuid() });
const accessParams = z.object({ id: z.string().uuid(), accessId: z.string().uuid() });
const listQuery = z.object({ projectId: z.string().uuid().optional() });

/** Owner-side management of client portals. Nothing here is reachable by a client. */
export async function clientPortalRoutes(app: AppInstance): Promise<void> {
  async function requireProject(organizationId: string, projectId: string) {
    const project = await app.services.projects.get(organizationId, projectId);
    if (!project) throw notFound('This project does not exist');
    return project;
  }

  app.post(
    '/projects/:id/portals',
    { preHandler: requireCapability('projects:write'), schema: { tags: ['portals'], summary: 'Create a client portal draft', params: idParamSchema, body: createBody } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      const body = request.body as z.infer<typeof createBody>;
      await requireProject(auth.organizationId, id);
      return app.services.portals.create({
        organizationId: auth.organizationId,
        projectId: id,
        requestedBy: auth.userId,
        ...body,
        title: body.title,
        expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
      });
    },
  );

  app.get(
    '/client-portals',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['portals'], summary: 'Client portals', querystring: listQuery } },
    async (request) => {
      const auth = request.auth!;
      const { projectId } = request.query as z.infer<typeof listQuery>;
      return { items: await app.services.portals.list(auth.organizationId, projectId) };
    },
  );

  app.get(
    '/client-portals/:id',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['portals'], summary: 'One client portal', params: portalParams } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof portalParams>;
      const portal = await app.services.portals.get(auth.organizationId, id);
      if (!portal) throw notFound('This portal does not exist');
      return portal;
    },
  );

  app.patch(
    '/client-portals/:id',
    { preHandler: requireCapability('projects:write'), schema: { tags: ['portals'], summary: 'Update branding, password or expiry', params: portalParams, body: updateBody } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof portalParams>;
      const body = request.body as z.infer<typeof updateBody>;
      const updated = await app.services.portals.update(auth.organizationId, id, {
        ...body,
        expiresAt: body.expiresAt ? new Date(body.expiresAt) : body.expiresAt === null ? null : undefined,
      });
      if (!updated) throw notFound('This portal does not exist');
      return updated;
    },
  );

  app.post(
    '/client-portals/:id/publish',
    { preHandler: requireCapability('projects:write'), schema: { tags: ['portals'], summary: 'Publish approved artifacts only', params: portalParams, body: publishBody } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof portalParams>;
      const body = request.body as z.infer<typeof publishBody>;
      const result = await app.services.portals.publish({
        organizationId: auth.organizationId,
        portalId: id,
        artifactIds: body.artifactIds,
        labels: body.labels,
      });
      if (!result) throw notFound('This portal does not exist');
      if (result.published.length === 0) {
        throw badRequest('Nothing was published: every selected artifact must be covered by an approved, unexpired approval', result.rejected);
      }
      return result;
    },
  );

  app.post(
    '/client-portals/:id/access',
    { preHandler: requireCapability('projects:write'), schema: { tags: ['portals'], summary: 'Issue a unique sharing link', params: portalParams, body: accessBody } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof portalParams>;
      const body = request.body as z.infer<typeof accessBody>;
      const issued = await app.services.portals.issueAccess({ organizationId: auth.organizationId, portalId: id, label: body.label, expiresInHours: body.expiresInHours });
      if (!issued) throw notFound('This portal does not exist');
      return issued;
    },
  );

  app.get(
    '/client-portals/:id/access',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['portals'], summary: 'Links issued for a portal (never the tokens)', params: portalParams } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof portalParams>;
      const rows = await app.services.portals.listAccess(auth.organizationId, id);
      if (!rows) throw notFound('This portal does not exist');
      return { items: rows };
    },
  );

  app.post(
    '/client-portals/:id/access/:accessId/revoke',
    { preHandler: requireCapability('projects:write'), schema: { tags: ['portals'], summary: 'Revoke one link', params: accessParams } },
    async (request) => {
      const auth = request.auth!;
      const { id, accessId } = request.params as z.infer<typeof accessParams>;
      const revoked = await app.services.portals.revokeAccess(auth.organizationId, id, accessId);
      if (!revoked) throw notFound('This link does not exist');
      return { id: revoked.id, revoked: true };
    },
  );

  app.post(
    '/client-portals/:id/revoke',
    { preHandler: requireCapability('projects:write'), schema: { tags: ['portals'], summary: 'Revoke the whole portal', params: portalParams } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof portalParams>;
      const revoked = await app.services.portals.revokePortal(auth.organizationId, id);
      if (!revoked) throw notFound('This portal does not exist');
      return { id: revoked.id, revoked: true };
    },
  );

  app.get(
    '/client-portals/:id/visits',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['portals'], summary: 'Access log for a portal', params: portalParams } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof portalParams>;
      const rows = await app.services.portals.visits(auth.organizationId, id);
      if (!rows) throw notFound('This portal does not exist');
      return { items: rows };
    },
  );
}
