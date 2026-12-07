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
import { describeDrivers } from '@devproof/cloud';

export async function metaRoutes(app: AppInstance): Promise<void> {
  app.get(
    '/meta/drivers',
    { preHandler: requireAuth(), schema: { tags: ['meta'], summary: 'Which queue and storage drivers are active, and which are only written' } },
    async () => ({ items: await describeDrivers({ queue: app.env.QUEUE_DRIVER, storage: app.env.STORAGE_DRIVER }) }),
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
