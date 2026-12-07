import type { AppInstance } from '../../types.js';
import {
  APPROVAL_OPERATIONS,
  ARTIFACT_KINDS,
  JOB_STATUSES,
  JOB_TYPES,
  PROJECT_STATUSES,
  PROJECT_TYPES,
  ROLES,
  SOURCE_KINDS,
  TEST_STATUSES,
} from '@devproof/shared-types';
import { capabilitiesFor } from '@devproof/authentication';
import { requireAuth } from '../../plugins/auth.js';


export async function metaRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/meta/drivers',
    { preHandler: requireAuth(), schema: { tags: ['meta'], summary: 'Which queue and storage driver is running, checked live' } },
    async () => {
      const items: Array<{ name: string; ran: boolean; detail: string }> = [];
      const queue = app.services.jobs.queue;
      if (queue.driver === 'redis') {
        const pinged = await (queue as unknown as { ping(): Promise<{ ok: boolean; detail: string }> }).ping();
        const depth = await (queue as unknown as { depth(): Promise<{ pending: number; processing: number; delayed: number }> }).depth();
        items.push({
          name: 'queue:redis',
          ran: pinged.ok,
          detail: pinged.ok
            ? `${pinged.detail}; ${depth.pending} pending, ${depth.processing} processing, ${depth.delayed} delayed`
            : pinged.detail,
        });
      } else {
        items.push({ name: 'queue:sql', ran: true, detail: 'Postgres-backed queue, claimed with FOR UPDATE SKIP LOCKED' });
      }
      if (app.artifacts.driver === 's3') {
        try {
          const objects = await app.artifacts.list('__health__/');
          items.push({ name: 'storage:s3', ran: true, detail: `bucket ${app.env.S3_BUCKET ?? '(unset)'} at ${app.env.S3_ENDPOINT ?? 'AWS S3'} answered a list (${objects.length} object(s) under the probe prefix)` });
        } catch (error) {
          items.push({ name: 'storage:s3', ran: false, detail: error instanceof Error ? error.message : 's3 unreachable' });
        }
      } else {
        items.push({ name: 'storage:local-fs', ran: true, detail: 'content-addressed local filesystem store' });
      }
      return { items };
    },
  );

  app.get('/meta', { preHandler: requireAuth(), schema: { tags: ['meta'], summary: 'Enumerations and the caller capabilities' } }, async (request) => {
    const auth = request.auth!;
    return {
      projectTypes: PROJECT_TYPES,
      projectStatuses: PROJECT_STATUSES,
      sourceKinds: SOURCE_KINDS,
      jobTypes: JOB_TYPES,
      jobStatuses: JOB_STATUSES,
      testStatuses: TEST_STATUSES,
      artifactKinds: ARTIFACT_KINDS,
      approvalOperations: APPROVAL_OPERATIONS,
      roles: ROLES,
      capabilities: capabilitiesFor(auth.role),
      phase: {
        part: 2,
        implemented: ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '15', '16'],
        pending: [],
      },
    };
  });
}
