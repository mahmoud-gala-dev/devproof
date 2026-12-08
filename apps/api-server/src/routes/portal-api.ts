import { z } from 'zod';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { accessState } from '@devproof/portal';
import { TOUR_DEVICE_CLASSES, TOUR_EVENT_TYPES, TOUR_LOCALES } from '@devproof/shared-types';
import type { AppInstance } from '../types.js';
import { badRequest, notFound } from '../errors.js';

const tokenParams = z.object({ token: z.string().min(10).max(200) });
const fileParams = z.object({ token: z.string().min(10).max(200), fileId: z.string().uuid() });
const unlockBody = z.object({ password: z.string().min(1).max(200) });
const tourParams = z.object({ token: z.string().min(10).max(200), tourId: z.string().uuid() });
const tourSessionParams = z.object({ token: z.string().min(10).max(200) });
const startSessionBody = z
  .object({
    clientSessionId: z.string().min(1).max(200),
    locale: z.enum(TOUR_LOCALES),
    deviceClass: z.enum(TOUR_DEVICE_CLASSES).nullish(),
  })
  .strict();
const tourEventSchema = z
  .object({
    type: z.enum(TOUR_EVENT_TYPES),
    stepId: z.string().max(64).nullable(),
    stepIndex: z.number().int().min(0).max(1000),
    at: z.number().int().nonnegative(),
  })
  .strict();
const tourEventsBody = z.object({ sessionId: z.string().min(1).max(200), events: z.array(tourEventSchema).min(1).max(50) }).strict();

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

  /**
   * One gate for every tour route below: the link must be live and unlocked before a
   * client sees anything about a tour, exactly as it must be for a file.
   */
  async function openPortal(request: FastifyRequest, reply: FastifyReply, path: string) {
    const { token } = request.params as { token: string };
    const resolved = await app.services.portals.resolveToken(token);
    if (!resolved) {
      deny(reply, 'ACCESS_UNKNOWN', 404);
      return null;
    }
    const decision = app.services.portals.decide(resolved.portal, resolved.access, new Date());
    const passwordRequired = Boolean(resolved.portal.passwordHash) && !(await sessionSatisfied(request, resolved.portal.id));
    const reason = decision.ok ? (passwordRequired ? 'PASSWORD_REQUIRED' : null) : decision.reason;
    if (reason) {
      await app.services.portals.recordVisit({
        portalId: resolved.portal.id,
        accessId: resolved.access.id,
        outcome: 'DENIED',
        reason,
        path,
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      deny(reply, reason, reason === 'PASSWORD_REQUIRED' ? 401 : 403);
      return null;
    }
    return resolved.portal;
  }

  app.get(
    '/:token/tours',
    { schema: { tags: ['portal'], summary: 'The tours published to this portal', params: tourSessionParams } },
    async (request, reply) => {
      const portal = await openPortal(request, reply, `/${(request.params as { token: string }).token}/tours`);
      if (!portal) return reply;
      const items = await app.services.tourPortal.published(portal.id);
      await app.services.portals.recordVisit({
        portalId: portal.id,
        outcome: 'GRANTED',
        path: `/${(request.params as { token: string }).token}/tours`,
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      reply.header('cache-control', 'no-store');
      return { tours: items };
    },
  );

  app.get(
    '/:token/tours/:tourId/config',
    { schema: { tags: ['portal'], summary: 'One published tour, as the player needs it', params: tourParams } },
    async (request, reply) => {
      const { token, tourId } = request.params as z.infer<typeof tourParams>;
      const portal = await openPortal(request, reply, `/${token}/tours/${tourId}/config`);
      if (!portal) return reply;
      const config = await app.services.tourPortal.config(portal.id, tourId);
      if (!config) throw notFound('This tour is not published to this portal');
      reply.header('cache-control', 'no-store');
      return config;
    },
  );

  app.post(
    '/:token/tours/:tourId/sessions',
    { schema: { tags: ['portal'], summary: 'Start a tour session', params: tourParams, body: startSessionBody } },
    async (request, reply) => {
      const { token, tourId } = request.params as z.infer<typeof tourParams>;
      const body = request.body as z.infer<typeof startSessionBody>;
      const portal = await openPortal(request, reply, `/${token}/tours/${tourId}/sessions`);
      if (!portal) return reply;
      const started = await app.services.tourPortal.startSession({
        portalId: portal.id,
        tourId,
        clientSessionId: body.clientSessionId,
        locale: body.locale,
        deviceClass: body.deviceClass ?? null,
      });
      if (!started) throw notFound('This tour is not published to this portal');
      return reply.status(201).send(started);
    },
  );

  app.post(
    '/:token/tour-sessions/events',
    { schema: { tags: ['portal'], summary: 'Record what the client did in a tour', params: tourSessionParams, body: tourEventsBody } },
    async (request, reply) => {
      const { token } = request.params as z.infer<typeof tourSessionParams>;
      const body = request.body as z.infer<typeof tourEventsBody>;
      const portal = await openPortal(request, reply, `/${token}/tour-sessions/events`);
      if (!portal) return reply;
      const result = await app.services.tourPortal.recordEvents({
        portalId: portal.id,
        clientSessionId: body.sessionId,
        events: body.events,
      });
      if (result === 'UNKNOWN_SESSION') throw notFound('This session does not belong to this portal');
      if (result === 'TOO_MANY_EVENTS') throw badRequest('This session has recorded as much as it may');
      return reply.status(202).send(result);
    },
  );
}
