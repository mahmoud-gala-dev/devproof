import { z } from 'zod';
import { artifacts } from '@devproof/database';
import type { AppInstance } from '../types.js';
import { AgentPairingError } from '@devproof/agent-control';
import {
  heartbeatSchema,
  jobResultSchema,
  pairRequestSchema,
  pairResponseSchema,
  heartbeatResponseSchema,
} from '@devproof/agent-protocol';
import { requireAgent } from '../plugins/agent-auth.js';
import { conflict, notFound, unauthenticated } from '../errors.js';

const jobParams = z.object({ id: z.string().uuid() });

/**
 * Machine-facing surface used by the local agent. It lives outside /api/v1
 * because its caller is a paired device, not a signed-in person.
 */
export async function agentApiRoutes(app: AppInstance): Promise<void> {
  app.post(
    '/pair',
    {
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
      schema: { tags: ['agent'], summary: 'Exchange a pairing code for an agent credential', body: pairRequestSchema },
    },
    async (request) => {
      const body = request.body as z.infer<typeof pairRequestSchema>;
      try {
        const result = await app.services.agents.pair({
          code: body.code,
          name: body.name,
          platform: body.platform,
          version: body.version,
        });
        request.log.info({ agentId: result.agentId }, 'agent paired');
        return pairResponseSchema.parse(result);
      } catch (error) {
        if (error instanceof AgentPairingError) {
          if (error.code === 'INVALID_CODE') throw unauthenticated('That pairing code is not valid');
          throw conflict(error.message);
        }
        throw error;
      }
    },
  );

  app.post(
    '/heartbeat',
    { preHandler: requireAgent(), schema: { tags: ['agent'], summary: 'Report agent health', body: heartbeatSchema } },
    async (request) => {
      const identity = request.agent!;
      const beat = request.body as z.infer<typeof heartbeatSchema>;
      const result = await app.services.agents.heartbeat(identity, beat);
      return heartbeatResponseSchema.parse(result);
    },
  );

  app.get(
    '/folders',
    { preHandler: requireAgent(), schema: { tags: ['agent'], summary: 'Folders this agent is authorized to touch' } },
    async (request) => {
      const identity = request.agent!;
      return { items: await app.services.agents.listFolders(identity.agentId) };
    },
  );

  app.get(
    '/jobs/next',
    { preHandler: requireAgent(), schema: { tags: ['agent'], summary: 'Claim the next queued job' } },
    async (request) => {
      const identity = request.agent!;
      const job = await app.services.agents.claimJob(identity);
      return { job };
    },
  );

  const uploadSchema = z.object({
    projectId: z.string().uuid(),
    jobId: z.string().uuid().optional(),
    kind: z.enum(['SCREENSHOT', 'VIDEO', 'REPORT', 'DOCUMENT', 'LOG', 'OTHER']),
    mimeType: z.string().min(3).max(120),
    originalName: z.string().min(1).max(200),
    dataBase64: z.string().min(1),
  });

  app.post(
    '/artifacts',
    {
      preHandler: requireAgent(),
      bodyLimit: 40 * 1024 * 1024,
      schema: { tags: ['agent'], summary: 'Upload a captured artifact (screenshot, video, report)', body: uploadSchema },
    },
    async (request) => {
      const identity = request.agent!;
      const body = request.body as z.infer<typeof uploadSchema>;
      const data = Buffer.from(body.dataBase64, 'base64');
      const stored = await app.artifacts.put({
        data,
        originalName: body.originalName,
        mimeType: body.mimeType,
        projectId: body.projectId,
        kind: body.kind,
      });
      const [row] = await app.db
        .insert(artifacts)
        .values({
          organizationId: identity.organizationId,
          projectId: body.projectId,
          jobId: body.jobId ?? null,
          kind: body.kind,
          mimeType: stored.mimeType,
          byteSize: stored.byteSize,
          sha256: stored.sha256,
          storageKey: stored.storageKey,
          originalName: body.originalName,
        })
        .onConflictDoUpdate({
          target: [artifacts.projectId, artifacts.sha256],
          set: { originalName: body.originalName },
        })
        .returning();
      return { id: row!.id, url: `/api/v1/artifacts/${row!.id}/file`, byteSize: stored.byteSize };
    },
  );

  app.post(
    '/jobs/:id/result',
    {
      preHandler: requireAgent(),
      schema: { tags: ['agent'], summary: 'Report the outcome of a job', params: jobParams, body: jobResultSchema },
    },
    async (request, reply) => {
      const identity = request.agent!;
      const { id } = request.params as z.infer<typeof jobParams>;
      const result = request.body as z.infer<typeof jobResultSchema>;
      try {
        await app.services.agents.reportResult(identity, id, result);
      } catch {
        throw notFound('Job not found for this agent');
      }
      const analysis = (result.result as { analysis?: unknown; projectId?: string } | undefined)?.analysis;
      const projectId = (result.result as { projectId?: string } | undefined)?.projectId;
      if (result.outcome === 'COMPLETED' && analysis && projectId) {
        await app.services.analyses.save({
          organizationId: identity.organizationId,
          projectId,
          jobId: id,
          agentId: identity.agentId,
          report: analysis as Parameters<typeof app.services.analyses.save>[0]['report'],
        });
      }
      const testRun = (result.result as { testRun?: unknown } | undefined)?.testRun;
      const testProjectId = (result.result as { projectId?: string } | undefined)?.projectId;
      if (testRun && testProjectId) {
        const run = testRun as Parameters<typeof app.services.tests.save>[0]['run'];
        await app.services.tests.save({
          organizationId: identity.organizationId,
          projectId: testProjectId,
          jobId: id,
          agentId: identity.agentId,
          attempt: 1,
          run: { ...run, startedAt: new Date(run.startedAt), endedAt: new Date(run.endedAt) },
        });
      }
      const validation = result.result as
        | { tourVersionId?: string; contentHash?: string; status?: string; checks?: unknown[]; reason?: string | null; startedAt?: string; finishedAt?: string }
        | undefined;
      if (validation?.tourVersionId && validation.status && Array.isArray(validation.checks)) {
        // The run's own report becomes the row the publish gate reads. A job that
        // reported BLOCKED still records, because "could not run" is a result.
        // A failure here must not lose the job result the agent already reported.
        try {
          await app.services.tours.recordValidation({
            organizationId: identity.organizationId,
            versionId: validation.tourVersionId,
            status: validation.status as 'PASSED' | 'FAILED' | 'BLOCKED',
            contentHash: validation.contentHash ?? null,
            checks: validation.checks as Array<Record<string, unknown>>,
            reason: validation.reason ?? null,
            jobId: id,
            agentId: identity.agentId,
            startedAt: validation.startedAt ? new Date(validation.startedAt) : null,
            finishedAt: validation.finishedAt ? new Date(validation.finishedAt) : null,
          });
        } catch (error) {
          request.log.error({ err: error, jobId: id, tourVersionId: validation.tourVersionId }, 'could not record the validation row');
        }
      }

      request.log.info({ jobId: id, outcome: result.outcome }, 'agent reported job result');
      return reply.status(204).send();
    },
  );
}
