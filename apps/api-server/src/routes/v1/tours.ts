import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { tourKeys } from '@devproof/database';
import type { AppInstance } from '../../types.js';
import { hashTourKey } from '../tour-api.js';
import {
  createTourSchema,
  createTourVersionSchema,
  generateTourSchema,
  generationPreviewSchema,
  narrateTourSchema,
  idParamSchema,
  recordScanRunSchema,
  recordValidationSchema,
  replaceTourStepsSchema,
  updateTourSchema,
} from '@devproof/shared-validation';
import { createCloudJobRunner } from '../../workflows/cloud-jobs.js';
import { previewGeneration } from '../../workflows/tour-jobs.js';
import { TourValidationError } from '@devproof/tour-manager';
import { requireCapability } from '../../plugins/auth.js';
import { badRequest, conflict } from '../../errors.js';

const projectParams = z.object({ projectId: z.string().uuid() });
const keyParams = z.object({ projectId: z.string().uuid(), keyId: z.string().uuid() });
const createKeyBody = z
  .object({
    origins: z.array(z.string().url().max(200)).min(1).max(20),
    mode: z.enum(['LIVE', 'SANDBOX', 'RECORDED']).default('LIVE'),
  })
  .strict();
const versionParams = z.object({ versionId: z.string().uuid() });
const publishBody = z
  .object({ portalId: z.string().uuid(), approvalId: z.string().uuid(), mode: z.enum(['LIVE', 'SANDBOX', 'RECORDED']).optional() })
  .strict();
const submitBody = z
  .object({ portalId: z.string().uuid(), mode: z.enum(['LIVE', 'SANDBOX', 'RECORDED']).default('LIVE') })
  .strict();
const publicationParams = z.object({ publicationId: z.string().uuid() });

/** A tour that breaks the model's rules is a 400 with the issues attached, not a 500. */
async function withIssues<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof TourValidationError) throw badRequest(error.message, error.issues);
    throw error;
  }
}

export async function tourRoutes(app: AppInstance): Promise<void> {
  const cloudJobs = createCloudJobRunner(app);
  app.get(
    '/projects/:projectId/tours',
    {
      preHandler: requireCapability('tours:read'),
      schema: { tags: ['tours'], summary: 'List the tours of a project', params: projectParams },
    },
    async (request) => {
      const auth = request.auth!;
      const { projectId } = request.params as z.infer<typeof projectParams>;
      return app.services.tours.list(auth.organizationId, projectId);
    },
  );

  app.post(
    '/projects/:projectId/tours',
    {
      preHandler: requireCapability('tours:write'),
      schema: { tags: ['tours'], summary: 'Create a tour tied to a project version', params: projectParams, body: createTourSchema },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { projectId } = request.params as z.infer<typeof projectParams>;
      const body = request.body as z.infer<typeof createTourSchema>;
      const created = await withIssues(() =>
        app.services.tours.create(auth.organizationId, auth.userId, projectId, body, {
          ip: request.ip,
          userAgent: request.headers['user-agent'] ?? null,
        }),
      );
      return reply.status(201).send(created);
    },
  );

  app.get(
    '/tours/:id',
    { preHandler: requireCapability('tours:read'), schema: { tags: ['tours'], summary: 'Tour with its latest version', params: idParamSchema } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      return app.services.tours.get(auth.organizationId, id);
    },
  );

  app.patch(
    '/tours/:id',
    {
      preHandler: requireCapability('tours:write'),
      schema: { tags: ['tours'], summary: 'Rename, re-kind or archive a tour', params: idParamSchema, body: updateTourSchema },
    },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      return app.services.tours.update(auth.organizationId, auth.userId, id, request.body as z.infer<typeof updateTourSchema>, {
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
    },
  );

  app.post(
    '/tours/:id/versions',
    {
      preHandler: requireCapability('tours:write'),
      schema: { tags: ['tours'], summary: 'Create a draft from the latest version', params: idParamSchema, body: createTourVersionSchema },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      const body = request.body as z.infer<typeof createTourVersionSchema>;
      const created = await app.services.tours.createVersion(auth.organizationId, auth.userId, id, body.notes, {
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      return reply.status(201).send(created);
    },
  );

  /**
   * Queue a validation run for the paired local agent. With no agent online the
   * job would never be claimed, so the answer is a 409 that says so, not a job
   * that sits in the queue looking like work in progress.
   */
  app.post(
    '/tour-versions/:versionId/validate',
    {
      preHandler: requireCapability('tours:write'),
      schema: { tags: ['tours'], summary: 'Queue a validation run for the paired local agent', params: versionParams },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { versionId } = request.params as z.infer<typeof versionParams>;
      const plan = await app.services.tours.validationPayload(auth.organizationId, versionId);
      if (!plan) throw badRequest('This version has no steps, or its project has no website source, so there is nothing to open in a browser.');

      const agents = await app.services.agents.list(auth.organizationId);
      const agent = agents.find((candidate) => candidate.isOnline);
      if (!agent) {
        throw conflict('No local agent is paired and online, so this validation would never run. Pair an agent on the Local Agents page, then start it.');
      }

      const queued = await app.services.jobs.enqueue({
        organizationId: auth.organizationId,
        projectId: plan.projectId,
        versionId: null,
        type: 'TOUR_VALIDATE',
        payload: plan.payload,
        priority: 5,
        idempotencyKey: null,
        createdBy: auth.userId,
        executionEnvironment: 'LOCAL',
      });
      return reply.status(201).send({ job: queued.job, agent: { id: agent.id, name: agent.name }, contentHash: plan.contentHash });
    },
  );

  /** The checks a version has run, newest first. The screen reads this. */
  app.get(
    '/tour-versions/:versionId/validations',
    {
      preHandler: requireCapability('tours:read'),
      schema: { tags: ['tours'], summary: 'The validation history of a version', params: versionParams },
    },
    async (request) => {
      const auth = request.auth!;
      const { versionId } = request.params as z.infer<typeof versionParams>;
      return app.services.tours.validations(auth.organizationId, versionId);
    },
  );

  /**
   * Record what a validation run concluded. The row keeps the hash the run checked,
   * which is what the publish gate compares against the version later.
   */
  app.post(
    '/tour-versions/:versionId/validations',
    {
      preHandler: requireCapability('tours:write'),
      schema: { tags: ['tours'], summary: 'Record a validation run for a version', params: versionParams, body: recordValidationSchema },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { versionId } = request.params as z.infer<typeof versionParams>;
      const body = request.body as z.infer<typeof recordValidationSchema>;
      const recorded = await app.services.tours.recordValidation({
        organizationId: auth.organizationId,
        versionId,
        status: body.status,
        contentHash: body.contentHash,
        checks: body.checks as Array<Record<string, unknown>>,
        reason: body.reason,
        jobId: body.jobId ?? null,
        agentId: body.agentId ?? null,
        startedAt: body.startedAt ? new Date(body.startedAt) : null,
        finishedAt: body.finishedAt ? new Date(body.finishedAt) : null,
      });
      return reply.status(201).send(recorded);
    },
  );

  /** Why this version may not be published yet, without publishing anything. */
  app.get(
    '/tour-versions/:versionId/publish-gate',
    {
      preHandler: requireCapability('tours:read'),
      schema: { tags: ['tours'], summary: 'Whether a version may be published, and why not', params: versionParams },
    },
    async (request) => {
      const auth = request.auth!;
      const { versionId } = request.params as z.infer<typeof versionParams>;
      const gate = await app.services.tours.publishGate(auth.organizationId, versionId);
      return gate.ok ? { publishable: true, validationId: gate.validationId } : { publishable: false, code: gate.code, reason: gate.message };
    },
  );

  /**
   * Publish a validated version to a client portal. Three refusals, each a 409 with
   * its own code: not validated, not PASSED at this content hash, or no approval
   * covering the same hash.
   */
  app.post(
    '/tour-versions/:versionId/publish',
    {
      preHandler: requireCapability('tours:write'),
      schema: { tags: ['tours'], summary: 'Publish a validated version to a client portal', params: versionParams, body: publishBody },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { versionId } = request.params as z.infer<typeof versionParams>;
      const body = request.body as z.infer<typeof publishBody>;
      const result = await app.services.tours.publish(auth.organizationId, versionId, body);
      if ('ok' in result) {
        if (result.code === 'PORTAL_NOT_FOUND') throw badRequest(result.message);
        throw conflict(result.message);
      }
      return reply.status(201).send({ publicationId: result.publicationId });
    },
  );

  /**
   * What a generation would send and what it would cost, before anything is spent.
   * Reads the recorded scan only: no provider call happens here.
   */
  app.get(
    '/projects/:projectId/tours/generation-preview',
    {
      preHandler: requireCapability('tours:read'),
      schema: { tags: ['tours'], summary: 'Preview the reduced scan and the estimated cost of a generated draft', params: projectParams, querystring: generationPreviewSchema },
    },
    async (request) => {
      const auth = request.auth!;
      const { projectId } = request.params as z.infer<typeof projectParams>;
      const query = request.query as z.infer<typeof generationPreviewSchema>;
      return previewGeneration(app, auth.organizationId, projectId, {
        kind: query.kind,
        locale: query.locale,
        scanRunId: query.scanRunId,
      });
    },
  );

  /**
   * Generate a draft version. The job is queued and run server-side; the route
   * returns the job with whatever the run concluded, including BLOCKED.
   */
  app.post(
    '/projects/:projectId/tours/:tourId/generate',
    {
      preHandler: requireCapability('tours:write'),
      schema: {
        tags: ['tours'],
        summary: 'Generate a new DRAFT version from the recorded scan',
        params: projectParams.extend({ tourId: z.string().uuid() }),
        body: generateTourSchema,
      },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { projectId, tourId } = request.params as z.infer<typeof projectParams> & { tourId: string };
      const body = request.body as z.infer<typeof generateTourSchema>;
      const detail = await app.services.tours.get(auth.organizationId, tourId);
      if (detail.tour.projectId !== projectId) throw badRequest('That tour belongs to another project.');

      const queued = await app.services.jobs.enqueue({
        organizationId: auth.organizationId,
        projectId,
        versionId: null,
        type: 'TOUR_GENERATE',
        payload: {
          tourId,
          ...(body.kind ? { kind: body.kind } : {}),
          ...(body.locale ? { locale: body.locale } : {}),
          ...(body.provider ? { provider: body.provider } : {}),
          ...(body.scanRunId ? { scanRunId: body.scanRunId } : {}),
        },
        priority: 5,
        idempotencyKey: null,
        createdBy: auth.userId,
        executionEnvironment: 'CLOUD',
      });

      const cloudRun = await cloudJobs.execute({
        id: queued.job.id,
        organizationId: auth.organizationId,
        projectId,
        type: queued.job.type,
        payload: (queued.job.payload ?? {}) as Record<string, unknown>,
      });

      return reply.status(202).send({ job: { ...queued.job, status: cloudRun.status }, cloudRun });
    },
  );

  /** What narration exists for this version, and whether it still matches the script. */
  app.get(
    '/tour-versions/:versionId/narrations',
    { preHandler: requireCapability('tours:read'), schema: { tags: ['tours'], summary: 'Narration per step and locale, with a stale flag', params: versionParams } },
    async (request) => {
      const auth = request.auth!;
      const { versionId } = request.params as z.infer<typeof versionParams>;
      return app.services.tours.narrations(auth.organizationId, versionId);
    },
  );

  /** A publishable key. The secret is returned once, here, and only its hash is stored. */
  app.post(
    '/projects/:projectId/tour-keys',
    {
      preHandler: requireCapability('tours:write'),
      schema: {
        tags: ['tours'],
        summary: 'Create a publishable tour key for an origin',
        params: projectParams,
        body: createKeyBody,
      },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { projectId } = request.params as z.infer<typeof projectParams>;
      const body = request.body as z.infer<typeof createKeyBody>;
      const secret = `pk_live_${randomBytes(24).toString('hex')}`;
      const [row] = await app.db
        .insert(tourKeys)
        .values({
          organizationId: auth.organizationId,
          projectId,
          keyHash: hashTourKey(secret),
          keyPrefix: secret.slice(0, 14),
          allowedOrigins: body.origins,
          mode: body.mode,
          createdBy: auth.userId,
        })
        .returning();
      return reply.status(201).send({
        key: { id: row!.id, secret, prefix: row!.keyPrefix, origins: row!.allowedOrigins, mode: row!.mode },
        note: 'This is the only time the key is shown. Only its hash is stored.',
      });
    },
  );

  app.get(
    '/projects/:projectId/tour-keys',
    {
      preHandler: requireCapability('tours:read'),
      schema: { tags: ['tours'], summary: 'The publishable keys of a project', params: projectParams },
    },
    async (request) => {
      const auth = request.auth!;
      const { projectId } = request.params as z.infer<typeof projectParams>;
      const rows = await app.db
        .select()
        .from(tourKeys)
        .where(and(eq(tourKeys.organizationId, auth.organizationId), eq(tourKeys.projectId, projectId)));
      return {
        items: rows.map((row) => ({
          id: row.id,
          prefix: row.keyPrefix,
          origins: row.allowedOrigins,
          mode: row.mode,
          revokedAt: row.revokedAt,
          lastUsedAt: row.lastUsedAt,
          createdAt: row.createdAt,
        })),
      };
    },
  );

  app.delete(
    '/projects/:projectId/tour-keys/:keyId',
    {
      preHandler: requireCapability('tours:write'),
      schema: { tags: ['tours'], summary: 'Revoke a publishable key', params: keyParams },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { projectId, keyId } = request.params as z.infer<typeof keyParams>;
      const [row] = await app.db
        .update(tourKeys)
        .set({ revokedAt: new Date() })
        .where(and(eq(tourKeys.id, keyId), eq(tourKeys.organizationId, auth.organizationId), eq(tourKeys.projectId, projectId)))
        .returning();
      if (!row) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'No such key', requestId: request.id } });
      return { key: { id: row.id, revokedAt: row.revokedAt } };
    },
  );

  /** Speak the step scripts. Server-side job; BLOCKED when there is no key. */
  app.post(
    '/projects/:projectId/tours/:tourId/narrate',
    {
      preHandler: requireCapability('tours:write'),
      schema: {
        tags: ['tours'],
        summary: 'Generate narration audio for the step scripts',
        params: projectParams.extend({ tourId: z.string().uuid() }),
        body: narrateTourSchema,
      },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { projectId, tourId } = request.params as z.infer<typeof projectParams> & { tourId: string };
      const body = request.body as z.infer<typeof narrateTourSchema>;
      const detail = await app.services.tours.get(auth.organizationId, tourId);
      if (detail.tour.projectId !== projectId) throw badRequest('That tour belongs to another project.');

      const queued = await app.services.jobs.enqueue({
        organizationId: auth.organizationId,
        projectId,
        versionId: null,
        type: 'TOUR_NARRATE',
        payload: {
          tourId,
          ...(body.versionId ? { versionId: body.versionId } : {}),
          locales: body.locales,
          voice: body.voice,
          speed: body.speed,
          model: body.model,
          ...(body.stepIds ? { stepIds: body.stepIds } : {}),
        },
        priority: 5,
        idempotencyKey: null,
        createdBy: auth.userId,
        executionEnvironment: 'CLOUD',
      });

      const cloudRun = await cloudJobs.execute({
        id: queued.job.id,
        organizationId: auth.organizationId,
        projectId,
        type: queued.job.type,
        payload: (queued.job.payload ?? {}) as Record<string, unknown>,
      });
      return reply.status(202).send({ job: { ...queued.job, status: cloudRun.status }, cloudRun });
    },
  );

  app.get(
    '/projects/:projectId/tour-scans',
    {
      preHandler: requireCapability('tours:read'),
      schema: { tags: ['tours'], summary: 'The recorded scans of a project', params: projectParams },
    },
    async (request) => {
      const auth = request.auth!;
      const { projectId } = request.params as z.infer<typeof projectParams>;
      return app.services.tours.listScanRuns(auth.organizationId, projectId);
    },
  );

  app.post(
    '/projects/:projectId/tour-scans',
    {
      preHandler: requireCapability('tours:write'),
      schema: { tags: ['tours'], summary: 'Record what a scan of this project found', params: projectParams, body: recordScanRunSchema },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { projectId } = request.params as z.infer<typeof projectParams>;
      const recorded = await app.services.tours.recordScanRun(
        auth.organizationId,
        auth.userId,
        projectId,
        request.body as z.infer<typeof recordScanRunSchema>,
        { ip: request.ip, userAgent: request.headers['user-agent'] ?? null },
      );
      return reply.status(201).send(recorded);
    },
  );

  app.get(
    '/tours/:id/versions',
    { preHandler: requireCapability('tours:read'), schema: { tags: ['tours'], summary: 'Every version of a tour', params: idParamSchema } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      return app.services.tours.listVersions(auth.organizationId, id);
    },
  );

  app.get(
    '/tour-versions/:versionId',
    {
      preHandler: requireCapability('tours:read'),
      schema: { tags: ['tours'], summary: 'One tour version with its steps and branches', params: versionParams },
    },
    async (request) => {
      const auth = request.auth!;
      const { versionId } = request.params as z.infer<typeof versionParams>;
      return app.services.tours.getVersion(auth.organizationId, versionId);
    },
  );

  app.put(
    '/tour-versions/:versionId/steps',
    {
      preHandler: requireCapability('tours:write'),
      schema: {
        tags: ['tours'],
        summary: 'Replace the steps of a draft version',
        params: versionParams,
        body: replaceTourStepsSchema,
      },
    },
    async (request) => {
      const auth = request.auth!;
      const { versionId } = request.params as z.infer<typeof versionParams>;
      return withIssues(() =>
        app.services.tours.replaceSteps(auth.organizationId, auth.userId, versionId, request.body as z.infer<typeof replaceTourStepsSchema>, {
          ip: request.ip,
          userAgent: request.headers['user-agent'] ?? null,
        }),
      );
    },
  );

  /**
   * Ask for the approval that publishing needs. The request is bound to the version's
   * current content hash, so editing the tour afterwards voids it, and a recorded
   * publication carries its own flag: showing the client a recording is a different
   * disclosure from running the live application, and it is never assumed.
   */
  app.post(
    '/tour-versions/:versionId/submit',
    {
      preHandler: requireCapability('tours:write'),
      schema: { tags: ['tours'], summary: 'Request approval to publish a validated version', params: versionParams, body: submitBody },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { versionId } = request.params as z.infer<typeof versionParams>;
      const body = request.body as z.infer<typeof submitBody>;

      const gate = await app.services.tours.publishGate(auth.organizationId, versionId);
      if (!gate.ok) throw conflict(gate.message);

      const detail = await app.services.tours.getVersion(auth.organizationId, versionId);
      const portal = await app.services.portals.get(auth.organizationId, body.portalId);
      if (!portal) throw badRequest('That portal is not part of this organization.');

      const approval = await app.services.approvals.create({
        organizationId: auth.organizationId,
        projectId: detail.tour.projectId,
        operation: 'PUBLISH_TOUR',
        description: `Publish tour "${detail.tour.name}" v${detail.version.versionNumber} to ${portal.title} (${body.mode})`,
        requestedChanges: {
          tourVersionId: versionId,
          portalId: body.portalId,
          mode: body.mode,
          // Only a request that says so may later publish the recording.
          recording: body.mode === 'RECORDED',
        },
        contentHashes: [detail.version.contentHash],
        requestingModule: 'tour-studio',
        requestedBy: auth.userId,
      });
      return reply.status(201).send({ approval });
    },
  );

  /** Where this version is published right now, revoked rows included. */
  app.get(
    '/tour-versions/:versionId/publications',
    {
      preHandler: requireCapability('tours:read'),
      schema: { tags: ['tours'], summary: 'The portals this version is published to', params: versionParams },
    },
    async (request) => {
      const auth = request.auth!;
      const { versionId } = request.params as z.infer<typeof versionParams>;
      return { items: await app.services.tourPortal.publications(auth.organizationId, versionId) };
    },
  );

  app.delete(
    '/tour-publications/:publicationId',
    {
      preHandler: requireCapability('tours:write'),
      schema: { tags: ['tours'], summary: 'Revoke a tour publication', params: publicationParams },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { publicationId } = request.params as z.infer<typeof publicationParams>;
      const revoked = await app.services.tourPortal.revoke(auth.organizationId, publicationId);
      if (!revoked) throw badRequest('That publication does not exist in this organization.');
      return reply.status(204).send();
    },
  );

  /** Numbers for one tour, each a count over stored sessions and events. */
  app.get(
    '/tours/:id/analytics',
    {
      preHandler: requireCapability('tours:read'),
      schema: { tags: ['tours'], summary: 'Starts, completions and per-step abandonment for a tour', params: idParamSchema },
    },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      const analytics = await app.services.tourPortal.analytics(auth.organizationId, id);
      if (!analytics) throw badRequest('That tour is not part of this organization.');
      return analytics;
    },
  );

  app.get(
    '/tour-versions/:versionId/config',
    {
      preHandler: requireCapability('tours:read'),
      schema: { tags: ['tours'], summary: 'The player config for one version', params: versionParams },
    },
    async (request) => {
      const auth = request.auth!;
      const { versionId } = request.params as z.infer<typeof versionParams>;
      return app.services.tours.playerConfig(auth.organizationId, versionId);
    },
  );
}
