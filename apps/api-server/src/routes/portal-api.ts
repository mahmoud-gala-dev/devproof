import { z } from 'zod';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { accessState } from '@devproof/portal';
import type { AppInstance } from '../types.js';
import { badRequest, notFound } from '../errors.js';

const tokenParams = z.object({ token: z.string().min(10).max(200) });
const fileParams = z.object({ token: z.string().min(10).max(200), fileId: z.string().uuid() });
const unlockBody = z.object({ password: z.string().min(1).max(200) });

export const PORTAL_COOKIE = 'devproof_portal';

/**
 * The client-facing portal API. Deliberately separate from /api/v1: no session, no
 * capabilities, no organization context. A request proves itself with a link
 * token, and every answer is assembled from allow-listed fields only.
 */
export async function portalApiRoutes(app: AppInstance): Promise<void> {
  async function sessionSatisfied(request: FastifyRequest, portalId: string): Promise<boolean> {
    const raw = request.cookies[PORTAL_COOKIE];
    if (!raw) return false;
    const resolved = await app.services.portals.resolveToken(raw);
    if (!resolved || resolved.portal.id !== portalId) return false;
    return accessState(resolved.access, new Date()) === 'VALID';
  }

  function deny(reply: FastifyReply, reason: string, status: number, extra: Record<string, unknown> = {}) {
    return reply.status(status).send({
      error: { code: reason, message: 'This link cannot open the portal', requestId: reply.request.id },
      ...extra,
    });
  }

  app.get(
    '/:token',
    { schema: { tags: ['portal'], summary: 'Open a shared portal link', params: tokenParams } },
    async (request, reply) => {
      const { token } = request.params as z.infer<typeof tokenParams>;
      const resolved = await app.services.portals.resolveToken(token);
      if (!resolved) return deny(reply, 'ACCESS_UNKNOWN', 404);

      const decision = app.services.portals.decide(resolved.portal, resolved.access, new Date());
      const passwordRequired = Boolean(resolved.portal.passwordHash) && !(await sessionSatisfied(request, resolved.portal.id));
      // Revocation and expiry are answered before the password question: a dead
      // link must not look like a live one that merely wants a password.
      const reason = decision.ok ? (passwordRequired ? 'PASSWORD_REQUIRED' : null) : decision.reason;

      if (reason) {
        await app.services.portals.recordVisit({
          portalId: resolved.portal.id,
          accessId: resolved.access.id,
          outcome: 'DENIED',
          reason,
          path: `/${token}`,
          ip: request.ip,
          userAgent: request.headers['user-agent'] ?? null,
        });
        if (reason === 'PASSWORD_REQUIRED') {
          return deny(reply, reason, 401, {
            requiresPassword: true,
            branding: {
              title: resolved.portal.title,
              companyName: resolved.portal.companyName,
              accentColor: resolved.portal.accentColor,
              locale: resolved.portal.locale,
            },
          });
        }
        return deny(reply, reason, 403);
      }

      await app.services.portals.recordVisit({
        portalId: resolved.portal.id,
        accessId: resolved.access.id,
        outcome: 'GRANTED',
        path: `/${token}`,
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      const payload = await app.services.portals.clientPayload(resolved.portal, token);
      return reply.header('cache-control', 'no-store').send(payload);
    },
  );

  app.post(
    '/:token/unlock',
    { schema: { tags: ['portal'], summary: 'Enter the portal password', params: tokenParams, body: unlockBody } },
    async (request, reply) => {
      const { token } = request.params as z.infer<typeof tokenParams>;
      const { password } = request.body as z.infer<typeof unlockBody>;
      const resolved = await app.services.portals.resolveToken(token);
      if (!resolved) return deny(reply, 'ACCESS_UNKNOWN', 404);
      if (!resolved.portal.passwordHash) throw badRequest('This portal does not use a password');
      const session = await app.services.portals.openPasswordSession(resolved.portal.id, password, resolved.portal.passwordHash);
      if (!session) {
        await app.services.portals.recordVisit({
          portalId: resolved.portal.id,
          accessId: resolved.access.id,
          outcome: 'DENIED',
          reason: 'PASSWORD_INVALID',
          path: `/${token}/unlock`,
          ip: request.ip,
          userAgent: request.headers['user-agent'] ?? null,
        });
        return deny(reply, 'PASSWORD_INVALID', 401, { requiresPassword: true });
      }
      return reply
        .setCookie(PORTAL_COOKIE, session.token, {
          path: '/',
          httpOnly: true,
          sameSite: 'lax',
          secure: app.env.NODE_ENV === 'production',
          maxAge: 12 * 3600,
        })
        .send({ ok: true });
    },
  );

  app.get(
    '/:token/file/:fileId',
    { schema: { tags: ['portal'], summary: 'Download one approved file', params: fileParams } },
    async (request, reply) => {
      const { token, fileId } = request.params as z.infer<typeof fileParams>;
      const resolved = await app.services.portals.resolveToken(token);
      if (!resolved) return deny(reply, 'ACCESS_UNKNOWN', 404);
      const decision = app.services.portals.decide(resolved.portal, resolved.access, new Date());
      const passwordRequired = Boolean(resolved.portal.passwordHash) && !(await sessionSatisfied(request, resolved.portal.id));
      const reason = decision.ok ? (passwordRequired ? 'PASSWORD_REQUIRED' : null) : decision.reason;
      if (reason) {
        await app.services.portals.recordVisit({
          portalId: resolved.portal.id,
          accessId: resolved.access.id,
          outcome: 'DENIED',
          reason,
          path: `/${token}/file/${fileId}`,
          ip: request.ip,
          userAgent: request.headers['user-agent'] ?? null,
        });
        return deny(reply, reason, reason === 'PASSWORD_REQUIRED' ? 401 : 403);
      }
      const file = await app.services.portals.fileForClient(resolved.portal.id, fileId);
      if (!file) throw notFound('This file is not part of the portal');
      await app.services.portals.recordVisit({
        portalId: resolved.portal.id,
        accessId: resolved.access.id,
        outcome: 'GRANTED',
        path: `/${token}/file/${fileId}`,
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      const safeName = file.label.replace(/[^a-zA-Z0-9._-]+/g, '-');
      return reply
        .header('content-type', file.mimeType)
        .header('content-disposition', `attachment; filename="${safeName}"`)
        .header('x-content-sha256', file.sha256)
        .header('cache-control', 'private, max-age=300')
        .send(file.bytes);
    },
  );

  app.get(
    '/:token/logo',
    { schema: { tags: ['portal'], summary: 'The portal logo', params: tokenParams } },
    async (request, reply) => {
      const { token } = request.params as z.infer<typeof tokenParams>;
      const resolved = await app.services.portals.resolveToken(token);
      if (!resolved) return deny(reply, 'ACCESS_UNKNOWN', 404);
      const logo = await app.services.portals.logoForClient(resolved.portal);
      if (!logo) throw notFound('This portal has no logo');
      return reply.header('content-type', logo.mimeType).header('cache-control', 'public, max-age=600').send(logo.bytes);
    },
  );
}
