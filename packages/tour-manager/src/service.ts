import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Database } from '@devproof/database';
import {
  projectVersions,
  projects,
  tourBranches,
  tourNarrations,
  tourScanRuns,
  tourSteps,
  tourValidations,
  projectSources,
  tourPublications,
  clientPortals,
  approvals,
  tourVersions,
  tours,
} from '@devproof/database';
import type { TourKind, TourMode, TourStatus, TourValidationStatus, TourVersionStatus } from '@devproof/shared-types';
import type { CreateTourInput, RecordScanRunInput, ReplaceTourStepsInput, UpdateTourInput } from '@devproof/shared-validation';
import {
  contentHash,
  narrationScriptHash,
  validateTour,
  type TourBranchInput,
  type TourDefinitionInput,
  type TourIssue,
  type TourPlayerConfig,
  type TourStepInput,
} from '@devproof/tour-core';
import { ActivityService, ConflictError, NotFoundError, inTransaction } from '@devproof/project-manager';
import type {
  PublishGate,
  PublishRefusal,
  RecordNarrationInput,
  TourBranchView,
  TourDetail,
  TourListItem,
  TourNarrationView,
  TourScanRunView,
  TourStepView,
  TourVersionView,
} from './types.js';

/**
 * A tour that breaks the rules of `validateTour`. The route turns it into a 400
 * with the issues as details, so the editor can point at the offending step.
 */
export class TourValidationError extends Error {
  readonly code = 'VALIDATION_FAILED';
  constructor(readonly issues: TourIssue[]) {
    super(issues[0]?.message ?? 'This tour is not valid');
    this.name = 'TourValidationError';
  }
}

const NO_VERSION_MESSAGE =
  'This project has no version yet. A tour explains a specific build, so create a version first (for example "v1") and add the tour to it.';

function slug(input: string): string {
  const base = input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return base.length >= 3 ? base : `tour-${Math.random().toString(36).slice(2, 7)}`;
}

/** Fill the defaults once, so the stored row and the hash never disagree. */
function normalizeStep(step: TourStepInput): TourStepInput {
  return {
    position: step.position,
    kind: step.kind,
    route: step.route,
    selector: { primary: step.selector?.primary ?? '', fallbacks: [...(step.selector?.fallbacks ?? [])] },
    targetLabel: step.targetLabel ?? null,
    title: step.title ?? {},
    description: step.description ?? {},
    tooltipPosition: step.tooltipPosition ?? 'auto',
    spotlight: step.spotlight ?? {},
    durationMs: step.durationMs ?? 0,
    expectedAction: (step.expectedAction ?? {}) as Record<string, unknown>,
    completionCondition: step.completionCondition ?? {},
    narrationScript: step.narrationScript ?? {},
  };
}

export class TourService {
  private readonly activity: ActivityService;

  constructor(private readonly db: Database) {
    this.activity = new ActivityService(db);
  }

  private async assertProject(organizationId: string, projectId: string): Promise<{ id: string; name: string }> {
    const [row] = await this.db
      .select({ id: projects.id, name: projects.name })
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.organizationId, organizationId), isNull(projects.deletedAt)))
      .limit(1);
    if (!row) throw new NotFoundError('Project not found');
    return row;
  }

  private async assertTour(organizationId: string, tourId: string) {
    const [row] = await this.db
      .select()
      .from(tours)
      .where(and(eq(tours.id, tourId), eq(tours.organizationId, organizationId)))
      .limit(1);
    if (!row) throw new NotFoundError('Tour not found');
    return row;
  }

  private async assertVersion(organizationId: string, versionId: string) {
    const [row] = await this.db
      .select({ version: tourVersions, tour: tours })
      .from(tourVersions)
      .innerJoin(tours, eq(tours.id, tourVersions.tourId))
      .where(and(eq(tourVersions.id, versionId), eq(tours.organizationId, organizationId)))
      .limit(1);
    if (!row) throw new NotFoundError('Tour version not found');
    return row;
  }

  /** Steps and branches of one version, in display order. */
  private async stepsOf(versionId: string): Promise<{ steps: TourStepView[]; branches: TourBranchView[] }> {
    const stepRows = await this.db
      .select()
      .from(tourSteps)
      .where(eq(tourSteps.tourVersionId, versionId))
      .orderBy(asc(tourSteps.position));
    const branchRows = await this.db
      .select()
      .from(tourBranches)
      .where(eq(tourBranches.tourVersionId, versionId))
      .orderBy(asc(tourBranches.createdAt));
    return {
      steps: stepRows.map((row) => ({
        id: row.id,
        position: row.position,
        kind: row.kind as TourStepView['kind'],
        route: row.route,
        selector: row.selector,
        targetLabel: row.targetLabel,
        title: row.title,
        description: row.description,
        tooltipPosition: row.tooltipPosition as TourStepView['tooltipPosition'],
        spotlight: row.spotlight,
        durationMs: row.durationMs,
        expectedAction: row.expectedAction,
        completionCondition: row.completionCondition,
        narrationScript: row.narrationScript,
        screenshotArtifactId: row.screenshotArtifactId,
        narrationArtifactId: row.narrationArtifactId,
      })),
      branches: branchRows.map((row) => ({
        id: row.id,
        fromStepId: row.fromStepId,
        toStepId: row.toStepId,
        condition: row.condition,
      })),
    };
  }

  private async lastValidation(versionId: string): Promise<{ status: TourValidationStatus; at: Date | null } | null> {
    const [row] = await this.db
      .select({ status: tourValidations.status, finishedAt: tourValidations.finishedAt, createdAt: tourValidations.createdAt })
      .from(tourValidations)
      .where(eq(tourValidations.tourVersionId, versionId))
      .orderBy(desc(tourValidations.createdAt))
      .limit(1);
    if (!row) return null;
    return { status: row.status as TourValidationStatus, at: row.finishedAt ?? row.createdAt };
  }

  /**
   * What a validation run needs, built from the version itself: the steps the
   * server holds, the version's content hash, and the project's own website source
   * as the base URL. The client sends none of this, so it cannot widen the run.
   */
  async validationPayload(organizationId: string, versionId: string): Promise<{
    projectId: string;
    contentHash: string;
    payload: Record<string, unknown>;
  } | null> {
    const { version, tour } = await this.assertVersion(organizationId, versionId);
    const { steps } = await this.stepsOf(versionId);
    if (steps.length === 0) return null;

    const [source] = await this.db
      .select()
      .from(projectSources)
      .where(and(eq(projectSources.projectId, tour.projectId), eq(projectSources.kind, 'PUBLIC_WEBSITE')))
      .limit(1);
    const baseUrl = source?.locator ?? null;
    if (!baseUrl) return null;

    const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/i.test(baseUrl);
    return {
      projectId: tour.projectId,
      contentHash: version.contentHash,
      payload: {
        projectId: tour.projectId,
        tourVersionId: version.id,
        contentHash: version.contentHash,
        baseUrl,
        allowLocal: local,
        projectVersionId: version.projectVersionId,
        defaultLocale: tour.defaultLocale,
        allowedEmails: [],
        // The agent reads the job payload as it was stored, so the viewports travel with
        // it; the schema's defaults never reach the handler.
        viewport: { width: 1440, height: 900 },
        mobile: { width: 390, height: 844 },
        steps: steps
          .sort((a, b) => a.position - b.position)
          .map((step) => ({
            position: step.position,
            route: step.route,
            selector: { primary: step.selector.primary, fallbacks: step.selector.fallbacks ?? [] },
            kind: step.kind,
            title: step.title,
            description: step.description,
            tooltipPosition: step.tooltipPosition ?? 'bottom',
            durationMs: step.durationMs ?? 0,
            spotlight: step.spotlight ?? {},
            // A step without an action stores an empty object; sending that fails the
            // agent's strict schema on `type`. Only a real action is sent.
            expectedAction:
              step.expectedAction && typeof step.expectedAction.type === 'string'
                ? { type: step.expectedAction.type, selector: (step.expectedAction.selector as string | null | undefined) ?? null }
                : null,
          })),
      },
    };
  }

  /** The validation history of one version, newest first, for the checks screen. */
  async validations(
    organizationId: string,
    versionId: string,
  ): Promise<{ items: Array<{ id: string; status: string; contentHash: string | null; checks: Array<Record<string, unknown>>; reason: string | null; finishedAt: Date | null; createdAt: Date }> }> {
    await this.assertVersion(organizationId, versionId);
    const rows = await this.db
      .select()
      .from(tourValidations)
      .where(eq(tourValidations.tourVersionId, versionId))
      .orderBy(desc(tourValidations.createdAt))
      .limit(20);
    return {
      items: rows.map((row) => ({
        id: row.id,
        status: row.status,
        contentHash: row.contentHash,
        checks: row.checks,
        reason: row.reason,
        finishedAt: row.finishedAt,
        createdAt: row.createdAt,
      })),
    };
  }

  /**
   * Whether a version may be published, and if not, why. Three conditions, in the
   * order the spec fixes them: a validation exists, it passed, and it ran against
   * exactly the content this version holds now.
   */
  async publishGate(organizationId: string, versionId: string): Promise<PublishGate> {
    const { version } = await this.assertVersion(organizationId, versionId);
    const [validation] = await this.db
      .select()
      .from(tourValidations)
      .where(eq(tourValidations.tourVersionId, versionId))
      .orderBy(desc(tourValidations.createdAt))
      .limit(1);

    if (!validation) {
      return { ok: false, code: 'NOT_VALIDATED', message: 'This version has never been validated, so it cannot be published.' };
    }
    if (validation.status !== 'PASSED') {
      return {
        ok: false,
        code: 'NOT_PASSED',
        message: `The latest validation of this version is ${validation.status}, not PASSED.`,
      };
    }
    if (!validation.contentHash) {
      return {
        ok: false,
        code: 'NOT_BOUND',
        message: 'The latest validation is not bound to a content hash, so it cannot vouch for this version. Validate it again.',
      };
    }
    if (validation.contentHash !== version.contentHash) {
      return {
        ok: false,
        code: 'HASH_CHANGED',
        message: 'The tour changed after it was validated. Validate it again before publishing.',
      };
    }
    return { ok: true, validationId: validation.id };
  }

  /** Records a validation run. The hash is what makes the result bindable later. */
  async recordValidation(input: {
    organizationId: string;
    versionId: string;
    status: TourValidationStatus;
    contentHash: string | null;
    checks: Array<Record<string, unknown>>;
    reason: string | null;
    jobId?: string | null;
    agentId?: string | null;
    startedAt?: Date | null;
    finishedAt?: Date | null;
  }): Promise<{ id: string }> {
    const { version } = await this.assertVersion(input.organizationId, input.versionId);
    const [row] = await this.db
      .insert(tourValidations)
      .values({
        organizationId: input.organizationId,
        tourVersionId: version.id,
        jobId: input.jobId ?? null,
        agentId: input.agentId ?? null,
        status: input.status,
        contentHash: input.contentHash,
        checks: input.checks,
        reason: input.reason,
        startedAt: input.startedAt ?? null,
        finishedAt: input.finishedAt ?? null,
      })
      .returning({ id: tourValidations.id });
    return { id: row!.id };
  }

  /**
   * Publishes a version to a client portal. The approval must be approved, live,
   * and bound to this version's current content hash: an approval for other
   * content is not an approval for this.
   */
  async publish(
    organizationId: string,
    versionId: string,
    input: { portalId: string; approvalId: string; mode?: TourMode },
  ): Promise<{ publicationId: string } | PublishRefusal> {
    const gate = await this.publishGate(organizationId, versionId);
    if (!gate.ok) return gate;

    const { version } = await this.assertVersion(organizationId, versionId);
    const [portal] = await this.db
      .select()
      .from(clientPortals)
      .where(and(eq(clientPortals.id, input.portalId), eq(clientPortals.organizationId, organizationId)))
      .limit(1);
    if (!portal) return { ok: false, code: 'PORTAL_NOT_FOUND', message: 'That portal is not part of this organization.' };

    const [approval] = await this.db
      .select()
      .from(approvals)
      .where(and(eq(approvals.id, input.approvalId), eq(approvals.organizationId, organizationId)))
      .limit(1);
    if (!approval) return { ok: false, code: 'APPROVAL_NOT_FOUND', message: 'That approval does not exist.' };
    if (approval.status !== 'APPROVED') {
      return { ok: false, code: 'NOT_APPROVED', message: `The approval is ${approval.status}, not APPROVED.` };
    }
    if (approval.expiresAt.getTime() <= Date.now()) {
      return { ok: false, code: 'APPROVAL_EXPIRED', message: 'The approval has expired.' };
    }
    if (!approval.contentHashes.includes(version.contentHash)) {
      return { ok: false, code: 'APPROVAL_HASH_MISMATCH', message: 'The approval does not cover this version content.' };
    }

    // A recorded tour shows the client a recording, not their live application. That
    // is a different disclosure from publishing a live tour, so it needs an approval
    // that names it: the submit route sets `recording` when it asks for one.
    const mode = input.mode ?? 'LIVE';
    if (mode === 'RECORDED' && approval.requestedChanges?.recording !== true) {
      return {
        ok: false,
        code: 'RECORDING_NOT_APPROVED',
        message: 'Publishing a recorded tour needs its own approval. Submit it with mode RECORDED and approve that request first.',
      };
    }

    const [publication] = await this.db
      .insert(tourPublications)
      .values({
        organizationId,
        tourVersionId: version.id,
        portalId: portal.id,
        approvalId: approval.id,
        mode,
      })
      .onConflictDoUpdate({
        target: [tourPublications.tourVersionId, tourPublications.portalId],
        set: { approvalId: approval.id, mode, publishedAt: new Date(), revokedAt: null },
      })
      .returning({ id: tourPublications.id });

    await this.db.update(tourVersions).set({ status: 'PUBLISHED' }).where(eq(tourVersions.id, version.id));
    return { publicationId: publication!.id };
  }

  private async versionView(row: typeof tourVersions.$inferSelect): Promise<TourVersionView> {
    const [projectVersion] = await this.db
      .select({ label: projectVersions.label })
      .from(projectVersions)
      .where(eq(projectVersions.id, row.projectVersionId))
      .limit(1);
    return {
      id: row.id,
      tourId: row.tourId,
      projectVersionId: row.projectVersionId,
      projectVersionLabel: projectVersion?.label ?? null,
      versionNumber: row.versionNumber,
      status: row.status as TourVersionStatus,
      contentHash: row.contentHash,
      notes: row.notes,
      createdAt: row.createdAt,
      lastValidation: await this.lastValidation(row.id),
    };
  }

  private definitionOf(steps: TourStepView[], branches: TourBranchView[]): TourDefinitionInput {
    const positionById = new Map(steps.map((step) => [step.id, step.position]));
    return {
      steps: steps.map((step) => normalizeStep(step as unknown as TourStepInput)),
      branches: branches.map((branch) => ({
        fromPosition: positionById.get(branch.fromStepId) ?? 0,
        toPosition: positionById.get(branch.toStepId) ?? 0,
        condition: branch.condition,
      })),
    };
  }

  async list(organizationId: string, projectId: string): Promise<{ items: TourListItem[] }> {
    await this.assertProject(organizationId, projectId);
    const tourRows = await this.db
      .select()
      .from(tours)
      .where(and(eq(tours.organizationId, organizationId), eq(tours.projectId, projectId)))
      .orderBy(desc(tours.createdAt));
    if (tourRows.length === 0) return { items: [] };

    const versionRows = await this.db
      .select()
      .from(tourVersions)
      .where(
        inArray(
          tourVersions.tourId,
          tourRows.map((row) => row.id),
        ),
      )
      .orderBy(desc(tourVersions.versionNumber));

    const latestByTour = new Map<string, (typeof tourVersions.$inferSelect)>();
    for (const version of versionRows) {
      if (!latestByTour.has(version.tourId)) latestByTour.set(version.tourId, version);
    }

    const latestIds = [...latestByTour.values()].map((version) => version.id);
    const stepCounts = new Map<string, number>();
    const validationByVersion = new Map<string, TourValidationStatus>();
    if (latestIds.length > 0) {
      const counts = await this.db
        .select({ versionId: tourSteps.tourVersionId, count: sql<number>`count(*)::int` })
        .from(tourSteps)
        .where(inArray(tourSteps.tourVersionId, latestIds))
        .groupBy(tourSteps.tourVersionId);
      for (const row of counts) stepCounts.set(row.versionId, row.count);

      const validations = await this.db
        .select({ versionId: tourValidations.tourVersionId, status: tourValidations.status, createdAt: tourValidations.createdAt })
        .from(tourValidations)
        .where(inArray(tourValidations.tourVersionId, latestIds))
        .orderBy(desc(tourValidations.createdAt));
      for (const row of validations) {
        if (!validationByVersion.has(row.versionId)) validationByVersion.set(row.versionId, row.status as TourValidationStatus);
      }
    }

    const items: TourListItem[] = tourRows.map((tour) => {
      const version = latestByTour.get(tour.id) ?? null;
      return {
        id: tour.id,
        key: tour.key,
        name: tour.name,
        kind: tour.kind as TourKind,
        status: tour.status as TourStatus,
        defaultLocale: tour.defaultLocale,
        projectId: tour.projectId,
        versionId: version?.id ?? null,
        versionNumber: version?.versionNumber ?? null,
        versionStatus: (version?.status as TourVersionStatus | undefined) ?? null,
        contentHash: version?.contentHash ?? null,
        stepCount: version ? (stepCounts.get(version.id) ?? 0) : 0,
        lastValidationStatus: version ? (validationByVersion.get(version.id) ?? null) : null,
        updatedAt: tour.updatedAt,
        createdAt: tour.createdAt,
      };
    });

    return { items };
  }

  async create(
    organizationId: string,
    actorUserId: string,
    projectId: string,
    input: CreateTourInput,
    context: { ip?: string | null; userAgent?: string | null } = {},
  ): Promise<TourDetail> {
    const project = await this.assertProject(organizationId, projectId);

    let projectVersionId = input.projectVersionId ?? null;
    if (projectVersionId) {
      const [version] = await this.db
        .select({ id: projectVersions.id })
        .from(projectVersions)
        .where(and(eq(projectVersions.id, projectVersionId), eq(projectVersions.projectId, projectId)))
        .limit(1);
      if (!version) throw new NotFoundError('Project version not found');
    } else {
      const [current] = await this.db
        .select({ id: projectVersions.id })
        .from(projectVersions)
        .where(and(eq(projectVersions.projectId, projectId), eq(projectVersions.isCurrent, true)))
        .limit(1);
      projectVersionId = current?.id ?? null;
    }
    if (!projectVersionId) throw new ConflictError(NO_VERSION_MESSAGE);

    const steps = input.steps.map(normalizeStep);
    const branches = (input.branches ?? []) as TourBranchInput[];
    const definition: TourDefinitionInput = { steps, branches };
    if (steps.length > 0) {
      const issues = validateTour(definition, { defaultLocale: input.defaultLocale });
      if (issues.length > 0) throw new TourValidationError(issues);
    }

    const existingKeys = new Set(
      (
        await this.db.select({ key: tours.key }).from(tours).where(eq(tours.projectId, projectId))
      ).map((row) => row.key),
    );
    let key = slug(input.name);
    if (existingKeys.has(key)) {
      for (let suffix = 2; suffix < 200; suffix += 1) {
        const candidate = `${key.slice(0, 36)}-${suffix}`;
        if (!existingKeys.has(candidate)) {
          key = candidate;
          break;
        }
      }
    }

    const tourId = await inTransaction(this.db, async (tx) => {
      const [tour] = await tx
        .insert(tours)
        .values({
          organizationId,
          projectId,
          key,
          name: input.name,
          kind: input.kind,
          defaultLocale: input.defaultLocale,
          createdBy: actorUserId,
        })
        .returning({ id: tours.id });
      const [version] = await tx
        .insert(tourVersions)
        .values({
          tourId: tour!.id,
          projectVersionId: projectVersionId!,
          versionNumber: 1,
          status: 'DRAFT',
          contentHash: contentHash(definition),
          notes: input.notes ?? null,
          createdBy: actorUserId,
        })
        .returning({ id: tourVersions.id });
      await this.insertSteps(tx, version!.id, steps, branches);
      return tour!.id;
    });

    await this.activity.record({
      organizationId,
      actorUserId,
      action: 'TOUR_CREATED',
      entityType: 'tour',
      entityId: tourId,
      summary: `Created tour "${input.name}" for ${project.name}`,
      ...context,
    });

    return this.get(organizationId, tourId);
  }

  private async insertSteps(
    db: Database,
    versionId: string,
    steps: TourStepInput[],
    branches: TourBranchInput[],
  ): Promise<void> {
    if (steps.length === 0) return;
    const inserted = await db
      .insert(tourSteps)
      .values(
        steps.map((step) => ({
          tourVersionId: versionId,
          position: step.position,
          kind: step.kind,
          route: step.route,
          selector: step.selector,
          targetLabel: step.targetLabel ?? null,
          title: step.title,
          description: step.description,
          tooltipPosition: step.tooltipPosition ?? 'auto',
          spotlight: step.spotlight ?? {},
          durationMs: step.durationMs ?? 0,
          expectedAction: (step.expectedAction ?? {}) as Record<string, unknown>,
          completionCondition: step.completionCondition ?? {},
          narrationScript: step.narrationScript ?? {},
        })),
      )
      .returning({ id: tourSteps.id, position: tourSteps.position });

    if (branches.length === 0) return;
    const idByPosition = new Map(inserted.map((row) => [row.position, row.id]));
    const rows: Array<{ tourVersionId: string; fromStepId: string; toStepId: string; condition: Record<string, unknown> }> = [];
    for (const branch of branches) {
      const from = idByPosition.get(branch.fromPosition);
      const to = idByPosition.get(branch.toPosition);
      if (!from || !to) continue;
      rows.push({ tourVersionId: versionId, fromStepId: from, toStepId: to, condition: branch.condition });
    }
    if (rows.length > 0) await db.insert(tourBranches).values(rows);
  }

  async get(organizationId: string, tourId: string): Promise<TourDetail> {
    const tour = await this.assertTour(organizationId, tourId);
    const [version] = await this.db
      .select()
      .from(tourVersions)
      .where(eq(tourVersions.tourId, tour.id))
      .orderBy(desc(tourVersions.versionNumber))
      .limit(1);
    if (!version) throw new NotFoundError('This tour has no version');
    return this.detail(tour, version);
  }

  private async detail(tour: typeof tours.$inferSelect, version: typeof tourVersions.$inferSelect): Promise<TourDetail> {
    const { steps, branches } = await this.stepsOf(version.id);
    return {
      tour: {
        id: tour.id,
        key: tour.key,
        name: tour.name,
        kind: tour.kind as TourKind,
        status: tour.status as TourStatus,
        defaultLocale: tour.defaultLocale,
        projectId: tour.projectId,
        projectVersionId: version.projectVersionId,
        createdAt: tour.createdAt,
        updatedAt: tour.updatedAt,
      },
      version: await this.versionView(version),
      steps,
      branches,
    };
  }

  async update(
    organizationId: string,
    actorUserId: string,
    tourId: string,
    patch: UpdateTourInput,
    context: { ip?: string | null; userAgent?: string | null } = {},
  ): Promise<TourDetail> {
    const tour = await this.assertTour(organizationId, tourId);
    await this.db
      .update(tours)
      .set({
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.kind !== undefined ? { kind: patch.kind } : {}),
        ...(patch.defaultLocale !== undefined ? { defaultLocale: patch.defaultLocale } : {}),
        ...(patch.status !== undefined
          ? { status: patch.status, archivedAt: patch.status === 'ARCHIVED' ? new Date() : null }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(tours.id, tour.id));

    await this.activity.record({
      organizationId,
      actorUserId,
      action: patch.status === 'ARCHIVED' ? 'TOUR_ARCHIVED' : 'TOUR_UPDATED',
      entityType: 'tour',
      entityId: tour.id,
      summary: `Updated tour "${patch.name ?? tour.name}"`,
      ...context,
    });

    return this.get(organizationId, tour.id);
  }

  /** A new draft that copies the latest version, so editing never rewrites history. */
  async createVersion(
    organizationId: string,
    actorUserId: string,
    tourId: string,
    notes: string | undefined,
    context: { ip?: string | null; userAgent?: string | null } = {},
  ): Promise<TourDetail> {
    const tour = await this.assertTour(organizationId, tourId);
    const [latest] = await this.db
      .select()
      .from(tourVersions)
      .where(eq(tourVersions.tourId, tour.id))
      .orderBy(desc(tourVersions.versionNumber))
      .limit(1);
    if (!latest) throw new NotFoundError('This tour has no version');

    const { steps, branches } = await this.stepsOf(latest.id);
    const definition = this.definitionOf(steps, branches);
    const positionById = new Map(steps.map((step) => [step.id, step.position]));
    const branchInputs: TourBranchInput[] = branches.map((branch) => ({
      fromPosition: positionById.get(branch.fromStepId) ?? 0,
      toPosition: positionById.get(branch.toStepId) ?? 0,
      condition: branch.condition,
    }));

    const newVersionId = await inTransaction(this.db, async (tx) => {
      const [created] = await tx
        .insert(tourVersions)
        .values({
          tourId: tour.id,
          projectVersionId: latest.projectVersionId,
          versionNumber: latest.versionNumber + 1,
          status: 'DRAFT',
          contentHash: contentHash(definition),
          notes: notes ?? null,
          createdBy: actorUserId,
        })
        .returning({ id: tourVersions.id });
      await this.insertSteps(
        tx,
        created!.id,
        definition.steps.map(normalizeStep),
        branchInputs,
      );
      return created!.id;
    });

    await this.activity.record({
      organizationId,
      actorUserId,
      action: 'TOUR_VERSION_CREATED',
      entityType: 'tour_version',
      entityId: newVersionId,
      summary: `Created version ${latest.versionNumber + 1} of "${tour.name}"`,
      ...context,
    });

    return this.get(organizationId, tour.id);
  }

  async getVersion(organizationId: string, versionId: string): Promise<TourDetail> {
    const { version, tour } = await this.assertVersion(organizationId, versionId);
    return this.detail(tour, version);
  }

  async replaceSteps(
    organizationId: string,
    actorUserId: string,
    versionId: string,
    input: ReplaceTourStepsInput,
    context: { ip?: string | null; userAgent?: string | null } = {},
  ): Promise<TourDetail> {
    const { version, tour } = await this.assertVersion(organizationId, versionId);
    if (version.status !== 'DRAFT') {
      throw new ConflictError(
        `Version ${version.versionNumber} is ${version.status}. Create a new draft to change it; a reviewed version is never edited in place.`,
      );
    }
    if (version.contentHash !== input.expectedContentHash) {
      throw new ConflictError('This tour changed since you loaded it. Reload the newer version before saving.');
    }

    const steps = input.steps.map(normalizeStep);
    const branches = (input.branches ?? []) as TourBranchInput[];
    const definition: TourDefinitionInput = { steps, branches };
    const issues = validateTour(definition, { defaultLocale: tour.defaultLocale });
    if (issues.length > 0) throw new TourValidationError(issues);

    const hash = contentHash(definition);
    await inTransaction(this.db, async (tx) => {
      /**
       * Replacing steps deletes the rows, and narration hangs off a step row. The
       * audio is carried over by position and locale, but only when the script it
       * was spoken from still matches: otherwise it is dropped, and the step shows
       * as having no narration rather than playing words that changed.
       */
      const before = await tx
        .select({
          position: tourSteps.position,
          locale: tourNarrations.locale,
          provider: tourNarrations.provider,
          voice: tourNarrations.voice,
          speed: tourNarrations.speed,
          scriptHash: tourNarrations.scriptHash,
          artifactId: tourNarrations.artifactId,
          status: tourNarrations.status,
        })
        .from(tourNarrations)
        .innerJoin(tourSteps, eq(tourSteps.id, tourNarrations.tourStepId))
        .where(eq(tourSteps.tourVersionId, version.id));
      const kept = new Map(before.map((row) => [`${row.position}:${row.locale}`, row]));

      await tx.delete(tourSteps).where(eq(tourSteps.tourVersionId, version.id));
      await this.insertSteps(tx, version.id, steps, branches);

      const inserted = await tx
        .select({ id: tourSteps.id, position: tourSteps.position, narrationScript: tourSteps.narrationScript })
        .from(tourSteps)
        .where(eq(tourSteps.tourVersionId, version.id));
      const rows: Array<typeof tourNarrations.$inferInsert> = [];
      for (const step of inserted) {
        const script = (step.narrationScript ?? {}) as Record<string, string>;
        for (const [locale, text] of Object.entries(script)) {
          const previous = kept.get(`${step.position}:${locale}`);
          if (!previous || previous.scriptHash !== narrationScriptHash(text ?? '')) continue;
          rows.push({
            tourStepId: step.id,
            locale,
            provider: previous.provider,
            voice: previous.voice,
            speed: previous.speed,
            scriptHash: previous.scriptHash,
            artifactId: previous.artifactId,
            status: previous.status,
          });
        }
      }
      if (rows.length > 0) await tx.insert(tourNarrations).values(rows);

      await tx.update(tourVersions).set({ contentHash: hash }).where(eq(tourVersions.id, version.id));
      await tx.update(tours).set({ updatedAt: new Date() }).where(eq(tours.id, tour.id));
    });

    await this.activity.record({
      organizationId,
      actorUserId,
      action: 'TOUR_STEPS_UPDATED',
      entityType: 'tour_version',
      entityId: version.id,
      summary: `Updated the steps of "${tour.name}" version ${version.versionNumber}`,
      metadata: { steps: steps.length, branches: branches.length, contentHash: hash },
      ...context,
    });

    return this.getVersion(organizationId, version.id);
  }



  /** Every version of a tour, newest first, for the editor's history panel. */
  async listVersions(organizationId: string, tourId: string): Promise<{ items: TourVersionView[] }> {
    await this.assertTour(organizationId, tourId);
    const rows = await this.db
      .select()
      .from(tourVersions)
      .where(eq(tourVersions.tourId, tourId))
      .orderBy(desc(tourVersions.versionNumber));
    const items: TourVersionView[] = [];
    for (const row of rows) items.push(await this.versionView(row));
    return { items };
  }

  /**
   * What the local agent found. A scan that reports PASSED without a single page
   * is refused: an empty crawl is a blocked crawl, and storing it as success
   * would let an untested tour look covered.
   */
  async recordScanRun(
    organizationId: string,
    actorUserId: string,
    projectId: string,
    input: RecordScanRunInput,
    context: { ip?: string | null; userAgent?: string | null } = {},
  ): Promise<TourScanRunView> {
    await this.assertProject(organizationId, projectId);
    if (input.status === 'PASSED' && input.pageCount === 0) {
      throw new ConflictError('A scan that found no page cannot be recorded as PASSED; record it as BLOCKED with the reason.');
    }
    if (input.projectVersionId) {
      const [version] = await this.db
        .select({ id: projectVersions.id })
        .from(projectVersions)
        .where(and(eq(projectVersions.id, input.projectVersionId), eq(projectVersions.projectId, projectId)))
        .limit(1);
      if (!version) throw new NotFoundError('Project version not found');
    }

    const [row] = await this.db
      .insert(tourScanRuns)
      .values({
        organizationId,
        projectId,
        projectVersionId: input.projectVersionId ?? null,
        baseUrl: input.baseUrl,
        status: input.status,
        pageCount: input.pageCount,
        elementCount: input.elementCount,
        resultArtifactId: input.artifactId ?? null,
        reason: input.reason ?? (input.truncated ? 'The scan stopped at the page cap; routes beyond it were not visited.' : null),
        startedAt: input.startedAt ? new Date(input.startedAt) : null,
        finishedAt: input.finishedAt ? new Date(input.finishedAt) : null,
      })
      .returning();

    await this.activity.record({
      organizationId,
      actorUserId,
      action: 'TOUR_SCAN_RECORDED',
      entityType: 'project',
      entityId: projectId,
      summary: `Recorded a ${input.status} scan of ${input.baseUrl} (${input.pageCount} pages, ${input.elementCount} elements)`,
      ...context,
    });

    return this.scanRunView(row!);
  }

  async listScanRuns(organizationId: string, projectId: string): Promise<{ items: TourScanRunView[] }> {
    await this.assertProject(organizationId, projectId);
    const rows = await this.db
      .select()
      .from(tourScanRuns)
      .where(and(eq(tourScanRuns.organizationId, organizationId), eq(tourScanRuns.projectId, projectId)))
      .orderBy(desc(tourScanRuns.createdAt))
      .limit(50);
    return { items: rows.map((row) => this.scanRunView(row)) };
  }

  private scanRunView(row: typeof tourScanRuns.$inferSelect): TourScanRunView {
    return {
      id: row.id,
      projectId: row.projectId,
      projectVersionId: row.projectVersionId,
      baseUrl: row.baseUrl,
      status: row.status as TourScanRunView['status'],
      pageCount: row.pageCount,
      elementCount: row.elementCount,
      reason: row.reason,
      artifactId: row.resultArtifactId,
      startedAt: row.startedAt,
      finishedAt: row.finishedAt,
      createdAt: row.createdAt,
    };
  }

  /**
   * The narration each step has, and whether it still matches the script. Stale is
   * computed against the text on the step right now, not against what was stored,
   * so an edited script can never play old audio as if it matched.
   */
  async narrations(organizationId: string, versionId: string): Promise<{ items: TourNarrationView[] }> {
    const { version } = await this.assertVersion(organizationId, versionId);
    const steps = await this.db
      .select()
      .from(tourSteps)
      .where(eq(tourSteps.tourVersionId, version.id))
      .orderBy(asc(tourSteps.position));
    const rows =
      steps.length === 0
        ? []
        : await this.db.select().from(tourNarrations).where(inArray(tourNarrations.tourStepId, steps.map((step) => step.id)));
    const byStep = new Map(rows.map((row) => [`${row.tourStepId}:${row.locale}`, row]));
    const items: TourNarrationView[] = [];
    for (const step of steps) {
      const script = (step.narrationScript ?? {}) as Record<string, string>;
      for (const locale of Object.keys(script)) {
        const text = script[locale] ?? '';
        if (text.trim().length === 0) continue;
        const row = byStep.get(`${step.id}:${locale}`);
        const hash = narrationScriptHash(text);
        items.push({
          stepId: step.id,
          position: step.position,
          locale,
          scriptHash: hash,
          storedHash: row?.scriptHash ?? null,
          stale: row ? row.scriptHash !== hash : true,
          artifactId: row?.artifactId ?? null,
          provider: row?.provider ?? null,
          voice: row?.voice ?? null,
          speed: row ? Number(row.speed) : null,
          createdAt: row?.createdAt ?? null,
        });
      }
    }
    return { items };
  }

  /** One row per step and locale; a regenerate replaces the audio, not the script. */
  async recordNarration(
    organizationId: string,
    actorUserId: string,
    versionId: string,
    input: RecordNarrationInput,
    context: { ip?: string | null; userAgent?: string | null } = {},
  ): Promise<TourNarrationView[]> {
    const { version, tour } = await this.assertVersion(organizationId, versionId);
    const [step] = await this.db
      .select()
      .from(tourSteps)
      .where(and(eq(tourSteps.id, input.stepId), eq(tourSteps.tourVersionId, version.id)))
      .limit(1);
    if (!step) throw new NotFoundError('Step not found in this version');

    const values = {
      tourStepId: step.id,
      locale: input.locale,
      provider: input.provider,
      voice: input.voice,
      speed: String(input.speed),
      scriptHash: input.scriptHash,
      artifactId: input.artifactId,
      status: 'READY',
    };
    await this.db
      .insert(tourNarrations)
      .values(values)
      .onConflictDoUpdate({ target: [tourNarrations.tourStepId, tourNarrations.locale], set: values });

    await this.activity.record({
      organizationId,
      actorUserId,
      action: 'TOUR_STEPS_UPDATED',
      entityType: 'tour_version',
      entityId: version.id,
      summary: `Recorded ${input.locale} narration for step ${step.position} of "${tour.name}"`,
      ...context,
    });
    const listed = await this.narrations(organizationId, version.id);
    return listed.items;
  }

  /** The exact shape the player and the SDK consume: no rows, no timestamps. */
  async playerConfig(organizationId: string, versionId: string): Promise<TourPlayerConfig> {
    const { version, tour } = await this.assertVersion(organizationId, versionId);
    const { steps } = await this.stepsOf(version.id);
    // Only audio that still matches its script is offered; stale audio is never played.
    const narration = await this.narrations(organizationId, version.id);
    const byStep = new Map<string, Array<{ locale: string; url: string }>>();
    for (const item of narration.items) {
      if (item.stale || !item.artifactId) continue;
      const list = byStep.get(item.stepId) ?? [];
      list.push({ locale: item.locale, url: `/api/v1/artifacts/${item.artifactId}/file` });
      byStep.set(item.stepId, list);
    }
    return {
      id: version.id,
      key: tour.key,
      name: tour.name,
      defaultLocale: tour.defaultLocale,
      steps: steps.map((step) => ({
        id: step.id,
        position: step.position,
        kind: step.kind,
        route: step.route,
        selector: step.selector,
        targetLabel: step.targetLabel,
        title: step.title,
        description: step.description,
        tooltipPosition: step.tooltipPosition,
        spotlight: step.spotlight,
        durationMs: step.durationMs,
        expectedAction:
          typeof step.expectedAction?.type === 'string'
            ? {
                type: step.expectedAction.type as 'click' | 'input' | 'navigate',
                selector: (step.expectedAction.selector as string | null | undefined) ?? null,
              }
            : null,
        narration: byStep.get(step.id) ?? [],
      })),
    };
  }
}
