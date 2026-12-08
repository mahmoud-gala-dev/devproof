import { createHash } from 'node:crypto';
import { z } from 'zod';
import { and, eq, isNull } from 'drizzle-orm';
import { tourEvents, tourKeys, tourPublications, tourSessions, tours, tourVersions } from '@devproof/database';
import { TOUR_EVENT_TYPES } from '@devproof/shared-types';
import type { AppInstance } from '../types.js';

const keyQuery = z.object({ key: z.string().min(8).max(200) });

const eventSchema = z
  .object({
    type: z.enum(TOUR_EVENT_TYPES),
    tourId: z.string().min(1).max(64),
    tourKey: z.string().min(1).max(120),
    stepIndex: z.number().int().min(0).max(1000),
    stepId: z.string().max(64).nullable(),
    at: z.number().int().nonnegative(),
    sessionId: z.string().min(1).max(200),
  })
  .strict();

const eventsBody = z.object({ events: z.array(eventSchema).min(1).max(50) }).strict();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function hashTourKey(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

function originAllowed(allowed: string[], origin: string | undefined): boolean {
  if (!origin) return false;
  // Exact match only: a wildcard would turn a public key into a key for the whole web.
  return allowed.some((entry) => entry.trim().toLowerCase() === origin.toLowerCase());
}

/**
 * The public tour API: no session, no capabilities, no organization context. A
 * request proves itself with a publishable key plus the Origin the key allows,
 * and every answer is assembled from fields a visitor's browser may see.
 */
export async function tourApiRoutes(app: AppInstance): Promise<void> {
  function cors(reply: { header: (name: string, value: string) => unknown }, origin: string): void {
    reply.header('access-control-allow-origin', origin);
    reply.header('vary', 'origin');
    reply.header('access-control-allow-headers', 'content-type, x-devproof-key');
    reply.header('access-control-allow-methods', 'GET, POST, OPTIONS');
  }

  function deny(reply: any, code: string, message: string) {
    // No CORS header on a denial: the browser blocks the body, and the SDK only
    // needs the status to report a typed refusal.
    return reply.status(403).send({ error: { code, message, requestId: reply.request.id } });
  }

  async function resolveKey(rawKey: string | undefined, origin: string | undefined) {
    if (!rawKey) return { ok: false as const, reason: 'KEY_MISSING' as const };
    const [key] = await app.db.select().from(tourKeys).where(eq(tourKeys.keyHash, hashTourKey(rawKey))).limit(1);
    if (!key) return { ok: false as const, reason: 'KEY_UNKNOWN' as const };
    if (key.revokedAt) return { ok: false as const, reason: 'KEY_REVOKED' as const };
    if (!originAllowed(key.allowedOrigins ?? [], origin)) return { ok: false as const, reason: 'ORIGIN_NOT_ALLOWED' as const };
    return { ok: true as const, key, origin: origin! };
  }

  app.options('/config', async (_request, reply) => reply.status(204).send());
  app.options('/events', async (_request, reply) => reply.status(204).send());

  app.get(
    '/config',
    { schema: { tags: ['tour-public'], summary: 'The published tours for a publishable key', querystring: keyQuery } },
    async (request, reply) => {
      const { key: rawKey } = request.query as z.infer<typeof keyQuery>;
      const resolved = await resolveKey(rawKey, request.headers.origin);
      if (!resolved.ok) return deny(reply, resolved.reason, 'This key cannot read tours from here.');
      cors(reply, resolved.origin);

      const published = await app.db
        .select({ versionId: tourPublications.tourVersionId, mode: tourPublications.mode, tourId: tours.id, tourKey: tours.key })
        .from(tourPublications)
        .innerJoin(tourVersions, eq(tourPublications.tourVersionId, tourVersions.id))
        .innerJoin(tours, eq(tourVersions.tourId, tours.id))
        .where(and(eq(tours.projectId, resolved.key.projectId), isNull(tourPublications.revokedAt)));

      const items = [];
      for (const row of published) {
        // The player config is the same shape the dashboard preview uses, so the SDK
        // cannot drift from what the editor showed.
        const config = await app.services.tours.playerConfig(resolved.key.organizationId, row.versionId);
        // `id` is the tour, not the version: the SDK sends it back with every event,
        // and a version id there would stop matching after the next publish.
        items.push({ ...config, id: row.tourId, key: row.tourKey, versionId: row.versionId, mode: row.mode });
      }

      await app.db.update(tourKeys).set({ lastUsedAt: new Date() }).where(eq(tourKeys.id, resolved.key.id));
      reply.header('cache-control', 'no-store');
      return { tours: items };
    },
  );

  app.post(
    '/events',
    { schema: { tags: ['tour-public'], summary: 'Record what a visitor did in a tour', body: eventsBody } },
    async (request, reply) => {
      const body = request.body as z.infer<typeof eventsBody>;
      const rawKey = (request.headers['x-devproof-key'] as string | undefined) ?? undefined;
      const resolved = await resolveKey(rawKey, request.headers.origin);
      if (!resolved.ok) return deny(reply, resolved.reason, 'This key cannot record events from here.');
      cors(reply, resolved.origin);

      const tourId = body.events[0]!.tourId;
      const [publication] = await app.db
        .select({ versionId: tourPublications.tourVersionId })
        .from(tourPublications)
        .innerJoin(tourVersions, eq(tourPublications.tourVersionId, tourVersions.id))
        .innerJoin(tours, eq(tourVersions.tourId, tours.id))
        .where(and(eq(tours.id, tourId), eq(tours.projectId, resolved.key.projectId), isNull(tourPublications.revokedAt)))
        .limit(1);
      if (!publication) return deny(reply, 'TOUR_NOT_PUBLISHED', 'That tour is not published for this key.');

      const sessionId = body.events[0]!.sessionId;
      let [session] = await app.db
        .select()
        .from(tourSessions)
        .where(and(eq(tourSessions.tourVersionId, publication.versionId), eq(tourSessions.clientSessionId, sessionId)))
        .limit(1);
      if (!session) {
        [session] = await app.db
          .insert(tourSessions)
          .values({ tourVersionId: publication.versionId, clientSessionId: sessionId, startedAt: new Date() })
          .returning();
      }

      let completed = session!.completed;
      let stepsSeen = session!.stepsSeen;
      for (const event of body.events) {
        await app.db.insert(tourEvents).values({
          sessionId: session!.id,
          stepId: event.stepId && UUID.test(event.stepId) ? event.stepId : null,
          type: event.type,
          at: new Date(event.at),
          meta: { stepIndex: event.stepIndex, tourKey: event.tourKey },
        });
        stepsSeen = Math.max(stepsSeen, event.stepIndex + 1);
        if (event.type === 'COMPLETE') completed = true;
      }
      const ending = body.events.some((event) => event.type === 'COMPLETE' || event.type === 'SKIP');
      await app.db
        .update(tourSessions)
        .set({ stepsSeen, completed, ...(ending ? { endedAt: new Date() } : {}) })
        .where(eq(tourSessions.id, session!.id));

      return reply.status(202).send({ accepted: body.events.length });
    },
  );
}
