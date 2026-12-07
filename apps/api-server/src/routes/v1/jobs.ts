import { z } from 'zod';
import type { AppInstance } from '../../types.js';
import { createCloudJobRunner } from '../../workflows/cloud-jobs.js';
import { createJobSchema, idParamSchema, jobLogQuerySchema, jobQuerySchema, paginationSchema } from '@devproof/shared-validation';
import { requireCapability } from '../../plugins/auth.js';

const listQuery = paginationSchema.merge(jobQuerySchema);

export async function jobRoutes(app: AppInstance): Promise<void> {
  const cloudJobs = createCloudJobRunner(app);
  app.get(
    '/jobs',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['jobs'], summary: 'List jobs', querystring: listQuery } },
    async (request) => {
      const auth = request.auth!;
      return app.services.jobs.list(auth.organizationId, request.query as z.infer<typeof listQuery>);
    },
  );

  app.post(
    '/jobs',
    { preHandler: requireCapability('projects:write'), schema: { tags: ['jobs'], summary: 'Enqueue a job', body: createJobSchema } },
    async (request, reply) => {
      const auth = request.auth!;
      const body = request.body as z.infer<typeof createJobSchema>;
      const result = await app.services.jobs.enqueue({
        organizationId: auth.organizationId,
        projectId: body.projectId,
        versionId: body.versionId ?? null,
        type: body.type,
        payload: body.payload ?? {},
        priority: body.priority,
        idempotencyKey: body.idempotencyKey ?? null,
        createdBy: auth.userId,
        executionEnvironment: cloudJobs.isCloud(body.type) ? 'CLOUD' : 'LOCAL',
      });
      if (result.created) {
        await app.services.activity.record({
          organizationId: auth.organizationId,
          actorUserId: auth.userId,
          action: 'JOB_ENQUEUED',
          entityType: 'job',
          entityId: result.job.id,
          summary: `Queued ${body.type} for project ${result.job.projectId}`,
          ip: request.ip,
          userAgent: request.headers['user-agent'] ?? null,
        });
      }
      if (cloudJobs.isCloud(body.type) && result.created) {
        const outcome = await cloudJobs.execute({
          id: result.job.id,
          organizationId: auth.organizationId,
          projectId: result.job.projectId,
          type: result.job.type,
          payload: result.job.payload ?? {},
        });
        return reply.status(201).send({ job: { ...result.job, status: outcome.status }, created: true, cloudRun: outcome });
      }
      return reply.status(result.created ? 201 : 200).send({ job: result.job, created: result.created });
    },
  );

  app.get(
    '/jobs/:id',
    { preHandler: requireCapability('projects:read'), schema: { tags: ['jobs'], summary: 'Job detail', params: idParamSchema } },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      return app.services.jobs.get(auth.organizationId, id);
    },
  );

  app.get(
    '/jobs/:id/logs',
    {
      preHandler: requireCapability('projects:read'),
      schema: { tags: ['jobs'], summary: 'Job logs', params: idParamSchema, querystring: jobLogQuerySchema },
    },
    async (request) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      const query = request.query as z.infer<typeof jobLogQuerySchema>;
      return { items: await app.services.jobs.logs(auth.organizationId, id, query.afterSeq, query.limit) };
    },
  );

  app.post(
    '/jobs/:id/cancel',
    { preHandler: requireCapability('projects:write'), schema: { tags: ['jobs'], summary: 'Cancel a queued job', params: idParamSchema } },
    async (request, reply) => {
      const auth = request.auth!;
      const { id } = request.params as z.infer<typeof idParamSchema>;
      await app.services.jobs.cancel(auth.organizationId, id, auth.userId);
      await app.services.activity.record({
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        action: 'JOB_CANCELLED',
        entityType: 'job',
        entityId: id,
        summary: 'Cancelled a queued job',
        ip: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      return reply.status(204).send();
    },
  );
}
