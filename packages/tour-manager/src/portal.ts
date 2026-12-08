import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Database } from '@devproof/database';
import {
  approvals,
  clientPortals,
  tourEvents,
  tourPublications,
  tourSessions,
  tourSteps,
  tourVersions,
  tours,
} from '@devproof/database';
import type { TourEventType, TourLocale, TourMode } from '@devproof/shared-types';

/** A tour a client portal may open: published, not revoked, and still the content that was approved. */
export interface PortalTourView {
  tourId: string;
  versionId: string;
  name: string;
  mode: TourMode;
  defaultLocale: TourLocale;
  stepCount: number;
  durationMs: number;
  publishedAt: string;
}

export interface PortalTourStepView {
  id: string;
  position: number;
  title: Record<string, string>;
  description: Record<string, string> | null;
}

export interface PortalTourConfig {
  tourId: string;
  versionId: string;
  name: string;
  mode: TourMode;
  defaultLocale: TourLocale;
  steps: PortalTourStepView[];
}

export interface PortalEventInput {
  type: TourEventType;
  stepId: string | null;
  stepIndex: number;
  at: number;
}

export interface TourAnalytics {
  tourId: string;
  starts: number;
  completions: number;
  /** `null`, not 0, when nothing started: an empty tour has no rate, not a zero rate. */
  completionRate: number | null;
  averageDurationMs: number | null;
  sessions: number;
  failedInteractions: number;
  perStep: Array<{ position: number; stepId: string | null; abandoned: number }>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A runaway client cannot fill the table: past this many events the batch is refused. */
export const MAX_EVENTS_PER_SESSION = 500;

/**
 * The client-portal side of tours. Kept apart from the editor service because every
 * read here answers a link token, not a session: no organization context is trusted,
 * and the portal id comes from the resolved link.
 */
export class TourPortalService {
  constructor(private readonly db: Database) {}

  /**
   * Publications this portal may open right now. A version edited after approval drops
   * out because the approval no longer covers its current content hash.
   */
  async published(portalId: string): Promise<PortalTourView[]> {
    const rows = await this.db
      .select({
        tourId: tours.id,
        versionId: tourVersions.id,
        name: tours.name,
        mode: tourPublications.mode,
        defaultLocale: tours.defaultLocale,
        publishedAt: tourPublications.publishedAt,
      })
      .from(tourPublications)
      .innerJoin(tourVersions, eq(tourPublications.tourVersionId, tourVersions.id))
      .innerJoin(tours, eq(tourVersions.tourId, tours.id))
      .innerJoin(approvals, eq(tourPublications.approvalId, approvals.id))
      .where(
        and(
          eq(tourPublications.portalId, portalId),
          isNull(tourPublications.revokedAt),
          sql`${tourVersions.contentHash} = ANY(${approvals.contentHashes})`,
        ),
      )
      .orderBy(desc(tourPublications.publishedAt));

    const items: PortalTourView[] = [];
    for (const row of rows) {
      const steps = await this.stepsOf(row.versionId);
      items.push({
        tourId: row.tourId,
        versionId: row.versionId,
        name: row.name,
        mode: row.mode as TourMode,
        defaultLocale: row.defaultLocale as TourLocale,
        stepCount: steps.length,
        durationMs: steps.reduce((total, step) => total + (step.durationMs ?? 0), 0),
        publishedAt: row.publishedAt.toISOString(),
      });
    }
    return items;
  }

  /** One published tour, as the portal player needs it. `null` means: not for this portal. */
  async config(portalId: string, tourId: string): Promise<PortalTourConfig | null> {
    const [row] = await this.db
      .select({ versionId: tourVersions.id, name: tours.name, mode: tourPublications.mode, defaultLocale: tours.defaultLocale })
      .from(tourPublications)
      .innerJoin(tourVersions, eq(tourPublications.tourVersionId, tourVersions.id))
      .innerJoin(tours, eq(tourVersions.tourId, tours.id))
      .innerJoin(approvals, eq(tourPublications.approvalId, approvals.id))
      .where(
        and(
          eq(tourPublications.portalId, portalId),
          eq(tours.id, tourId),
          isNull(tourPublications.revokedAt),
          sql`${tourVersions.contentHash} = ANY(${approvals.contentHashes})`,
        ),
      )
      .limit(1);
    if (!row) return null;
    const steps = await this.stepsOf(row.versionId);
    return {
      tourId,
      versionId: row.versionId,
      name: row.name,
      mode: row.mode as TourMode,
      defaultLocale: row.defaultLocale as TourLocale,
      steps: steps.map((step) => ({
        id: step.id,
        position: step.position,
        title: step.title,
        description: step.description,
      })),
    };
  }

  /**
   * Starts (or resumes) a client session. The row holds no IP, no user-agent string
   * and no access id: analytics answer "where do people stop", not "who was this".
   */
  async startSession(input: {
    portalId: string;
    tourId: string;
    clientSessionId: string;
    locale: TourLocale;
    deviceClass: string | null;
  }): Promise<{ sessionId: string; versionId: string } | null> {
    const config = await this.config(input.portalId, input.tourId);
    if (!config) return null;

    const [existing] = await this.db
      .select()
      .from(tourSessions)
      .where(and(eq(tourSessions.tourVersionId, config.versionId), eq(tourSessions.clientSessionId, input.clientSessionId)))
      .limit(1);
    if (existing) {
      if (existing.portalId !== input.portalId) return null;
      return { sessionId: existing.clientSessionId ?? input.clientSessionId, versionId: config.versionId };
    }

    await this.db
      .insert(tourSessions)
      .values({
        tourVersionId: config.versionId,
        portalId: input.portalId,
        clientSessionId: input.clientSessionId,
        locale: input.locale,
        deviceClass: input.deviceClass,
        startedAt: new Date(),
      })
      .onConflictDoNothing({ target: [tourSessions.tourVersionId, tourSessions.clientSessionId] });
    return { sessionId: input.clientSessionId, versionId: config.versionId };
  }

  /**
   * Appends a batch of events to a session that belongs to this portal. A session id
   * from another portal is not found here, which is the whole check.
   */
  async recordEvents(input: { portalId: string; clientSessionId: string; events: PortalEventInput[] }): Promise<{ accepted: number } | 'UNKNOWN_SESSION' | 'TOO_MANY_EVENTS'> {
    const [session] = await this.db
      .select()
      .from(tourSessions)
      .where(and(eq(tourSessions.clientSessionId, input.clientSessionId), eq(tourSessions.portalId, input.portalId)))
      .limit(1);
    if (!session) return 'UNKNOWN_SESSION';

    const [counted] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(tourEvents)
      .where(eq(tourEvents.sessionId, session.id));
    if ((counted?.total ?? 0) + input.events.length > MAX_EVENTS_PER_SESSION) return 'TOO_MANY_EVENTS';

    let completed = session.completed;
    let stepsSeen = session.stepsSeen;
    for (const event of input.events) {
      await this.db.insert(tourEvents).values({
        sessionId: session.id,
        stepId: event.stepId && UUID.test(event.stepId) ? event.stepId : null,
        type: event.type,
        at: new Date(event.at),
        meta: { stepIndex: event.stepIndex },
      });
      stepsSeen = Math.max(stepsSeen, event.stepIndex + 1);
      if (event.type === 'COMPLETE') completed = true;
    }
    const ending = input.events.some((event) => event.type === 'COMPLETE' || event.type === 'SKIP');
    await this.db
      .update(tourSessions)
      .set({ stepsSeen, completed, ...(ending ? { endedAt: new Date() } : {}) })
      .where(eq(tourSessions.id, session.id));
    return { accepted: input.events.length };
  }

  /**
   * Numbers for one tour, every one of them a count over rows. A tour with no
   * sessions answers zeros and a null rate, never an estimate.
   */
  async analytics(organizationId: string, tourId: string): Promise<TourAnalytics | null> {
    const [tour] = await this.db
      .select({ id: tours.id })
      .from(tours)
      .where(and(eq(tours.id, tourId), eq(tours.organizationId, organizationId)))
      .limit(1);
    if (!tour) return null;

    const versions = await this.db.select({ id: tourVersions.id }).from(tourVersions).where(eq(tourVersions.tourId, tourId));
    const versionIds = versions.map((row) => row.id);
    if (versionIds.length === 0) {
      return { tourId, starts: 0, completions: 0, completionRate: null, averageDurationMs: null, sessions: 0, failedInteractions: 0, perStep: [] };
    }

    const [totals] = await this.db
      .select({
        starts: sql<number>`count(*)::int`,
        completions: sql<number>`count(*) filter (where ${tourSessions.completed})::int`,
        averageDurationMs: sql<number | null>`avg(extract(epoch from (${tourSessions.endedAt} - ${tourSessions.startedAt})) * 1000) filter (where ${tourSessions.endedAt} is not null)`,
      })
      .from(tourSessions)
      .where(inArray(tourSessions.tourVersionId, versionIds));

    const abandoned = await this.db
      .select({ stepsSeen: tourSessions.stepsSeen, total: sql<number>`count(*)::int` })
      .from(tourSessions)
      .where(and(inArray(tourSessions.tourVersionId, versionIds), eq(tourSessions.completed, false)))
      .groupBy(tourSessions.stepsSeen)
      .orderBy(asc(tourSessions.stepsSeen));

    const [failed] = await this.db
      .select({ total: sql<number>`count(*)::int` })
      .from(tourEvents)
      .innerJoin(tourSessions, eq(tourEvents.sessionId, tourSessions.id))
      .where(and(inArray(tourSessions.tourVersionId, versionIds), eq(tourEvents.type, 'INTERACTION_FAILED')));

    const latest = versionIds[versionIds.length - 1]!;
    const steps = await this.stepsOf(latest);

    const starts = totals?.starts ?? 0;
    const completions = totals?.completions ?? 0;
    const average = totals?.averageDurationMs;
    return {
      tourId,
      starts,
      completions,
      completionRate: starts === 0 ? null : completions / starts,
      averageDurationMs: average === null || average === undefined ? null : Math.round(Number(average)),
      sessions: starts,
      failedInteractions: failed?.total ?? 0,
      perStep: steps.map((step, index) => ({
        position: index,
        stepId: step.id,
        // A session that stopped after seeing step N abandons at step N+1.
        abandoned: abandoned.find((row) => row.stepsSeen === index + 1)?.total ?? 0,
      })),
    };
  }

  /** Where a version currently sits in client portals, for the dashboard's "published to" list. */
  async publications(organizationId: string, versionId: string) {
    const rows = await this.db
      .select({
        id: tourPublications.id,
        portalId: tourPublications.portalId,
        portalTitle: clientPortals.title,
        mode: tourPublications.mode,
        approvalId: tourPublications.approvalId,
        publishedAt: tourPublications.publishedAt,
        revokedAt: tourPublications.revokedAt,
      })
      .from(tourPublications)
      .innerJoin(tourVersions, eq(tourPublications.tourVersionId, tourVersions.id))
      .innerJoin(tours, eq(tourVersions.tourId, tours.id))
      .innerJoin(clientPortals, eq(tourPublications.portalId, clientPortals.id))
      .where(and(eq(tourPublications.tourVersionId, versionId), eq(tours.organizationId, organizationId)))
      .orderBy(desc(tourPublications.publishedAt));
    return rows.map((row) => ({
      ...row,
      publishedAt: row.publishedAt.toISOString(),
      revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    }));
  }

  /** Revocation is read on the next request: no cache stands between this and the portal. */
  async revoke(organizationId: string, publicationId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: tourPublications.id })
      .from(tourPublications)
      .innerJoin(tourVersions, eq(tourPublications.tourVersionId, tourVersions.id))
      .innerJoin(tours, eq(tourVersions.tourId, tours.id))
      .where(and(eq(tourPublications.id, publicationId), eq(tours.organizationId, organizationId)))
      .limit(1);
    if (!row) return false;
    await this.db.update(tourPublications).set({ revokedAt: new Date() }).where(eq(tourPublications.id, row.id));
    return true;
  }

  private async stepsOf(versionId: string) {
    const rows = await this.db
      .select()
      .from(tourSteps)
      .where(eq(tourSteps.tourVersionId, versionId))
      .orderBy(asc(tourSteps.position));
    return rows.map((row, index) => ({
      id: row.id,
      position: index,
      title: row.title as Record<string, string>,
      description: (row.description as Record<string, string> | null) ?? null,
      durationMs: row.durationMs,
    }));
  }
}
