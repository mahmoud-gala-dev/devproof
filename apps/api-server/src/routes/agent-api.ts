import { z } from 'zod';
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
      request.log.info({ jobId: id, outcome: result.outcome }, 'agent reported job result');
      return reply.status(204).send();
    },
  );
}
