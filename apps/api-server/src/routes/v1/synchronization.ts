import { z } from 'zod';
import { and, eq, inArray } from 'drizzle-orm';
import { artifacts, jobs, projects, syncConflicts } from '@devproof/database';
import { planSync, reconcileJobs, sha256Hex, SyncValidationError, type CloudArtifactState, type LocalManifestEntry } from '@devproof/sync';
import type { AppInstance } from '../../types.js';
import { idParamSchema } from '@devproof/shared-validation';
import { requireCapability } from '../../plugins/auth.js';
import { badRequest, conflict, notFound } from '../../errors.js';

const ARTIFACT_KINDS = ['SCREENSHOT', 'VIDEO', 'REPORT', 'DOCUMENT', 'LOG', 'OTHER'] as const;

const manifestItem = z.object({
  externalKey: z.string().min(1).max(200),
  kind: z.enum(ARTIFACT_KINDS),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  byteSize: z.number().int().positive().max(100 * 1024 * 1024),
  version: z.number().int().min(1).max(100000),
});

const planBody = z.object({
  projectId: z.string().uuid(),
  items: z.array(manifestItem).min(1).max(200),
  allowDownload: z.boolean().default(true),
});

const pushItem = manifestItem.extend({
  mimeType: z.string().min(3).max(120),
  originalName: z.string().min(1).max(200),
  dataBase64: z.string().min(1),
  /** Set only after a KEEP_LOCAL decision; the single path that replaces stored bytes. */
  conflictId: z.string().uuid().optional(),
});
const pushBody = z.object({ projectId: z.string().uuid(), items: z.array(pushItem).min(1).max(20) });

const projectQuery = z.object({ projectId: z.string().uuid() });
const historyQuery = z.object({ projectId: z.string().uuid().optional(), limit: z.coerce.number().int().min(1).max(200).default(50) });
const conflictQuery = z.object({ projectId: z.string().uuid().optional(), state: z.enum(['OPEN', 'RESOLVED']).optional() });
const resolveBody = z.object({ resolution: z.enum(['KEEP_LOCAL', 'KEEP_CLOUD', 'KEEP_BOTH']), note: z.string().max(2000).optional() });

const reconcileBody = z.object({
  projectId: z.string().uuid(),
  jobs: z
    .array(z.object({ jobId: z.string().uuid(), state: z.string().min(1).max(40), updatedAt: z.string().min(1).max(40) }))
    .min(1)
    .max(200),
});

export async function synchronizationRoutes(app: AppInstance): Promise<void> {
  async function projectInOrganization(organizationId: string, projectId: string): Promise<void> {
    const [row] = await app.db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.id, projectId), eq(projects.organizationId, organizationId)))
      .limit(1);
    if (!row) throw notFound('This project does not exist');
  }

  async function cloudState(organizationId: string, projectId: string): Promise<CloudArtifactState[]> {
    const rows = await app.db
      .select()
      .from(artifacts)
      .where(and(eq(artifacts.organizationId, organizationId), eq(artifacts.projectId, projectId)));
    return rows.map((row) => ({
      id: row.id,
      externalKey: row.externalKey,
      sha256: row.sha256,
      byteSize: row.byteSize,
      version: row.contentVersion,
      updatedAt: row.createdAt.toISOString(),
    }));
  }

  /**
   * What would happen to this exact selection. The request names each item; the
   * server never scans a folder and never guesses what to synchronize.
   */
  app.post(
    '/synchronization/plan',
    {
      preHandler: requireCapability('projects:write'),
      schema: { tags: ['synchronization'], summary: 'Plan a synchronization for an explicit selection of items', body: planBody },
    },
    async (request) => {
      const auth = request.auth!;
      const body = request.body as z.infer<typeof planBody>;
      await projectInOrganization(auth.organizationId, body.projectId);
      const local: LocalManifestEntry[] = body.items.map((item) => ({
        externalKey: item.externalKey,
        kind: item.kind,
        sha256: item.sha256,
        byteSize: item.byteSize,
        version: item.version,
        updatedAt: new Date().toISOString(),
      }));
      try {
        const plan = planSync(local, await cloudState(auth.organizationId, body.projectId), { allowDownload: body.allowDownload });
        return { projectId: body.projectId, ...plan };
      } catch (error) {
        if (error instanceof SyncValidationError) throw badRequest(error.message);
        throw error;
      }
    },
  );

  /**
   * Push selected items. Bytes are verified against the declared hash before
   * anything is stored, identical bytes are never stored twice, and content the
   * cloud already holds at the same or a newer version is never replaced without
   * an explicit KEEP_LOCAL decision naming the conflict.
   */
  app.post(
    '/synchronization/push',
    {
      preHandler: requireCapability('projects:write'),
      bodyLimit: 60 * 1024 * 1024,
      schema: { tags: ['synchronization'], summary: 'Upload selected items, verifying every content hash', body: pushBody },
    },
    async (request) => {
      const auth = request.auth!;
      const body = request.body as z.infer<typeof pushBody>;
      await projectInOrganization(auth.organizationId, body.projectId);
      const results: Array<Record<string, unknown>> = [];

      for (const item of body.items) {
        const data = Buffer.from(item.dataBase64, 'base64');
        const actual = sha256Hex(data);
        if (actual !== item.sha256) {
          await app.services.sync.record({
            organizationId: auth.organizationId,
            projectId: body.projectId,
            entityType: 'ARTIFACT',
            entityId: item.externalKey,
            direction: 'UP',
            state: 'FAILED',
            contentHash: item.sha256,
            error: 'declared hash does not match the bytes received',
          });
          results.push({ externalKey: item.externalKey, action: 'REJECTED', reason: 'HASH_MISMATCH', detail: 'the declared sha256 does not match the bytes received' });
          continue;
        }

        const [duplicate] = await app.db
          .select({ id: artifacts.id })
          .from(artifacts)
          .where(and(eq(artifacts.organizationId, auth.organizationId), eq(artifacts.projectId, body.projectId), eq(artifacts.sha256, item.sha256)))
          .limit(1);
        if (duplicate && !item.conflictId) {
          await app.services.sync.record({
            organizationId: auth.organizationId,
            projectId: body.projectId,
            entityType: 'ARTIFACT',
            entityId: duplicate.id,
            direction: 'UP',
            state: 'SYNCED',
            contentHash: item.sha256,
          });
          results.push({ externalKey: item.externalKey, action: 'SKIP_DUPLICATE', artifactId: duplicate.id, reason: 'identical bytes are already stored' });
          continue;
        }

        const [current] = await app.db
          .select()
          .from(artifacts)
          .where(and(eq(artifacts.organizationId, auth.organizationId), eq(artifacts.projectId, body.projectId), eq(artifacts.externalKey, item.externalKey)))
          .limit(1);

        if (current) {
          if (item.conflictId) {
            const [row] = await app.db
              .select()
              .from(syncConflicts)
              .where(and(eq(syncConflicts.id, item.conflictId), eq(syncConflicts.organizationId, auth.organizationId), eq(syncConflicts.entityId, current.id)))
              .limit(1);
            if (!row) throw notFound('This conflict does not exist');
            if (row.state !== 'RESOLVED' || row.resolution !== 'KEEP_LOCAL') {
              throw conflict('The conflict must be resolved as KEEP_LOCAL before this content can replace the stored copy');
            }
            const stored = await app.artifacts.put({ data, originalName: item.originalName, mimeType: item.mimeType, projectId: body.projectId, kind: item.kind });
            await app.db
              .update(artifacts)
              .set({
                sha256: stored.sha256,
                byteSize: stored.byteSize,
                storageKey: stored.storageKey,
                mimeType: stored.mimeType,
                originalName: item.originalName,
                contentVersion: current.contentVersion + 1,
              })
              .where(eq(artifacts.id, current.id));
            await app.services.sync.record({
              organizationId: auth.organizationId,
              projectId: body.projectId,
              entityType: 'ARTIFACT',
              entityId: current.id,
              direction: 'UP',
              state: 'SYNCED',
              contentHash: item.sha256,
            });
            results.push({ externalKey: item.externalKey, action: 'REPLACED', artifactId: current.id, version: current.contentVersion + 1 });
            continue;
          }

          if (item.version <= current.contentVersion) {
            const opened = await app.services.sync.openConflict({
              organizationId: auth.organizationId,
              projectId: body.projectId,
              entityType: 'ARTIFACT',
              entityId: current.id,
              externalKey: item.externalKey,
              localHash: item.sha256,
              cloudHash: current.sha256,
              localVersion: item.version,
              cloudVersion: current.contentVersion,
              reason:
                item.version === current.contentVersion
                  ? 'both copies are the same version but hold different content'
                  : 'the cloud copy is newer than the local copy',
            });
            await app.services.sync.record({
              organizationId: auth.organizationId,
              projectId: body.projectId,
              entityType: 'ARTIFACT',
              entityId: current.id,
              direction: 'UP',
              state: 'CONFLICT',
              contentHash: item.sha256,
              error: 'cloud content is the same version or newer; nothing was replaced',
            });
            results.push({ externalKey: item.externalKey, action: 'CONFLICT', conflictId: opened.id, artifactId: current.id, reason: 'the stored copy was not replaced' });
            continue;
          }
        }

        const stored = await app.artifacts.put({ data, originalName: item.originalName, mimeType: item.mimeType, projectId: body.projectId, kind: item.kind });
        if (current) {
          await app.db
            .update(artifacts)
            .set({
              sha256: stored.sha256,
              byteSize: stored.byteSize,
              storageKey: stored.storageKey,
              mimeType: stored.mimeType,
              originalName: item.originalName,
              contentVersion: item.version,
            })
            .where(eq(artifacts.id, current.id));
          await app.services.sync.record({
            organizationId: auth.organizationId,
            projectId: body.projectId,
            entityType: 'ARTIFACT',
            entityId: current.id,
            direction: 'UP',
            state: 'SYNCED',
            contentHash: item.sha256,
          });
          results.push({ externalKey: item.externalKey, action: 'UPLOADED_NEWER', artifactId: current.id, version: item.version });
          continue;
        }

        const [inserted] = await app.db
          .insert(artifacts)
          .values({
            organizationId: auth.organizationId,
            projectId: body.projectId,
            kind: item.kind,
            mimeType: stored.mimeType,
            byteSize: stored.byteSize,
            sha256: stored.sha256,
            storageKey: stored.storageKey,
            originalName: item.originalName,
            externalKey: item.externalKey,
            contentVersion: item.version,
            createdBy: auth.userId,
          })
          .returning({ id: artifacts.id });
        await app.services.sync.record({
          organizationId: auth.organizationId,
          projectId: body.projectId,
          entityType: 'ARTIFACT',
          entityId: inserted!.id,
          direction: 'UP',
          state: 'SYNCED',
          contentHash: item.sha256,
        });
        results.push({ externalKey: item.externalKey, action: 'UPLOADED', artifactId: inserted!.id, version: item.version });
      }

      return { projectId: body.projectId, items: results };
    },
  );

  app.get(
    '/synchronization/status',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['synchronization'], summary: 'Sync status of one project', querystring: projectQuery } },
    async (request) => {
      const auth = request.auth!;
      const { projectId } = request.query as z.infer<typeof projectQuery>;
      await projectInOrganization(auth.organizationId, projectId);
      return app.services.sync.status(auth.organizationId, projectId);
    },
  );

  app.get(
    '/synchronization/records',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['synchronization'], summary: 'Sync history', querystring: historyQuery } },
    async (request) => {
      const auth = request.auth!;
      const { projectId, limit } = request.query as z.infer<typeof historyQuery>;
      return { items: await app.services.sync.history(auth.organizationId, projectId, limit) };
    },
  );

  /** The bytes the local agent downloads, with the hash it must verify them against. */
  app.get(
    '/synchronization/download/:id',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['synchronization'], summary: 'Download an artifact with its content hash', params: idParamSchema } },
    async (request, reply) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      const [row] = await app.db
        .select()
        .from(artifacts)
        .where(and(eq(artifacts.id, id), eq(artifacts.organizationId, auth.organizationId)))
        .limit(1);
      if (!row) throw notFound('This artifact does not exist');
      const bytes = await app.artifacts.get(row.storageKey);
      await app.services.sync.record({
        organizationId: auth.organizationId,
        projectId: row.projectId,
        entityType: 'ARTIFACT',
        entityId: row.id,
        direction: 'DOWN',
        state: 'SYNCED',
        contentHash: row.sha256,
      });
      return reply
        .header('content-type', row.mimeType)
        .header('x-content-sha256', row.sha256)
        .header('x-content-version', String(row.contentVersion))
        .send(bytes);
    },
  );

  app.get(
    '/sync-conflicts',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['synchronization'], summary: 'Conflicts between local and cloud content', querystring: conflictQuery } },
    async (request) => {
      const auth = request.auth!;
      const { projectId, state } = request.query as z.infer<typeof conflictQuery>;
      return { items: await app.services.sync.listConflicts(auth.organizationId, projectId, state) };
    },
  );

  app.post(
    '/sync-conflicts/:id/resolve',
    { preHandler: requireCapability('projects:write'), schema: { tags: ['synchronization'], summary: 'Decide which side wins a conflict', params: idParamSchema, body: resolveBody } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      const body = request.body as z.infer<typeof resolveBody>;
      const resolved = await app.services.sync.resolveConflict({
        organizationId: auth.organizationId,
        conflictId: id,
        resolution: body.resolution,
        resolvedBy: auth.userId,
        note: body.note ?? null,
      });
      if (!resolved) throw notFound('This conflict does not exist');
      return resolved;
    },
  );

  /** Compare the agent's local job states with the cloud's; the cloud owns job state. */
  app.post(
    '/synchronization/reconcile',
    { preHandler: requireCapability('projects:write'), schema: { tags: ['synchronization'], summary: 'Reconcile local and cloud job states', body: reconcileBody } },
    async (request) => {
      const auth = request.auth!;
      const body = request.body as z.infer<typeof reconcileBody>;
      await projectInOrganization(auth.organizationId, body.projectId);
      const ids = body.jobs.map((job) => job.jobId);
      const rows = await app.db
        .select({ id: jobs.id, status: jobs.status, updatedAt: jobs.updatedAt })
        .from(jobs)
        .where(and(eq(jobs.organizationId, auth.organizationId), eq(jobs.projectId, body.projectId), inArray(jobs.id, ids)));
      const result = reconcileJobs(
        body.jobs.map((job) => ({ jobId: job.jobId, state: job.state, updatedAt: job.updatedAt })),
        rows.map((row) => ({ jobId: row.id, status: row.status, updatedAt: row.updatedAt.toISOString() })),
      );
      return { projectId: body.projectId, ...result };
    },
  );
}
