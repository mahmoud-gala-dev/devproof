import { z } from 'zod';
import type { AppInstance } from '../../types.js';
import { idParamSchema } from '@devproof/shared-validation';
import { requireCapability } from '../../plugins/auth.js';
import { badRequest, conflict, notFound } from '../../errors.js';

/**
 * Job types a paired local agent can run, keyed by the kind a person picks in the
 * dashboard. The payloads below are exactly what apps/local-agent reads in
 * src/handlers/tests.ts and src/handlers/capture.ts; nothing here invents a field.
 */
const JOB_TYPE_BY_KIND = {
  UNIT: 'UNIT_TEST',
  INTEGRATION: 'INTEGRATION_TEST',
  E2E: 'E2E_TEST',
  RESPONSIVE: 'RESPONSIVE_TEST',
} as const;

const testKindSchema = z.enum(['UNIT', 'INTEGRATION', 'E2E', 'RESPONSIVE']);

const startRunBody = z.object({
  kind: testKindSchema.default('E2E'),
  /** URL of the running app. Required for E2E and RESPONSIVE runs. */
  baseUrl: z.string().trim().url().optional(),
  /** Project folder on the agent machine. Required for UNIT and INTEGRATION runs. */
  folderPath: z.string().trim().min(1).max(400).optional(),
  routes: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
  viewports: z.array(z.number().int().min(200).max(3840)).max(10).optional(),
  testPath: z.string().trim().min(1).max(400).optional(),
  timeoutSeconds: z.number().int().min(5).max(3600).optional(),
});

const captureBody = z.object({
  baseUrl: z.string().trim().url(),
  width: z.number().int().min(200).max(3840).default(1440),
  height: z.number().int().min(200).max(2160).default(900),
  fullPage: z.boolean().default(true),
  scenario: z.string().trim().min(1).max(80).optional(),
  selector: z.string().trim().min(1).max(200).optional(),
});

/** Drop undefined keys so the agent sees only what was asked for. */
function compact(input: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
}

/**
 * Dashboard actions that queue work for the paired local agent.
 *
 * Every action checks for an online agent first and refuses with a plain 409 when
 * there is none: a queued job nobody can claim would sit in the queue looking
 * like progress. The agent itself still re-checks its own folder authorisation
 * and reports BLOCKED when a path is not allowed.
 */
export async function projectActionRoutes(app: AppInstance): Promise<void> {
  async function requireProject(organizationId: string, projectId: string): Promise<void> {
    const project = await app.services.projects.get(organizationId, projectId);
    if (!project) throw notFound('This project does not exist');
  }

  async function requireOnlineAgent(organizationId: string) {
    const agents = await app.services.agents.list(organizationId);
    const online = agents.find((agent) => agent.isOnline);
    if (!online) {
      throw conflict(
        'No local agent is paired and online, so this job would never be claimed. Pair an agent on the Local Agents page, then start it.',
      );
    }
    return online;
  }

  app.post(
    '/projects/:id/test-runs',
    {
      preHandler: requireCapability('projects:write'),
      schema: { tags: ['tests'], summary: 'Queue a test run for the paired local agent', params: idParamSchema, body: startRunBody },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      const body = request.body as z.infer<typeof startRunBody>;
      const isBrowser = body.kind === 'E2E' || body.kind === 'RESPONSIVE';

      if (isBrowser && !body.baseUrl) {
        throw badRequest('A browser test run needs the URL of the running app (baseUrl).');
      }
      if (!isBrowser && !body.folderPath) {
        throw badRequest('Unit and integration runs need the project folder path on the agent (folderPath).');
      }
      await requireProject(auth.organizationId, id);
      const agent = await requireOnlineAgent(auth.organizationId);

      const payload = isBrowser
        ? compact({
            baseUrl: body.baseUrl,
            routes: body.routes,
            viewports: body.kind === 'RESPONSIVE' ? body.viewports : undefined,
            timeoutSeconds: body.timeoutSeconds,
          })
        : compact({ folderPath: body.folderPath, testPath: body.testPath, timeoutSeconds: body.timeoutSeconds });

      const result = await app.services.jobs.enqueue({
        organizationId: auth.organizationId,
        projectId: id,
        versionId: null,
        type: JOB_TYPE_BY_KIND[body.kind],
        payload,
        priority: 5,
        idempotencyKey: null,
        createdBy: auth.userId,
        executionEnvironment: 'LOCAL',
      });
      await app.services.activity.record({
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        action: 'JOB_ENQUEUED',
        entityType: 'job',
        entityId: result.job.id,
        summary: `Queued ${body.kind} test run for ${agent.name}`,
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      return reply.status(201).send({ job: result.job, agent: { id: agent.id, name: agent.name } });
    },
  );

  app.post(
    '/projects/:id/captures',
    {
      preHandler: requireCapability('projects:write'),
      schema: { tags: ['artifacts'], summary: 'Queue a screenshot capture for the paired local agent', params: idParamSchema, body: captureBody },
    },
    async (request, reply) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      const body = request.body as z.infer<typeof captureBody>;
      await requireProject(auth.organizationId, id);
      const agent = await requireOnlineAgent(auth.organizationId);

      const result = await app.services.jobs.enqueue({
        organizationId: auth.organizationId,
        projectId: id,
        versionId: null,
        type: 'SCREENSHOT_CAPTURE',
        payload: compact({
          baseUrl: body.baseUrl,
          viewport: { width: body.width, height: body.height },
          fullPage: body.fullPage,
          scenario: body.scenario,
          selector: body.selector,
        }),
        priority: 5,
        idempotencyKey: null,
        createdBy: auth.userId,
        executionEnvironment: 'LOCAL',
      });
      await app.services.activity.record({
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        action: 'JOB_ENQUEUED',
        entityType: 'job',
        entityId: result.job.id,
        summary: `Queued a ${body.width}x${body.height} screenshot for ${agent.name}`,
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      return reply.status(201).send({ job: result.job, agent: { id: agent.id, name: agent.name } });
    },
  );
}
