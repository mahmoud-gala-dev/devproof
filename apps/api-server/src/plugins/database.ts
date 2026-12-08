import type { AppInstance } from '../types.js';
import { createDatabase, runMigrations, type DatabaseHandle } from '@devproof/database';
import { SessionService, UserService } from '@devproof/authentication';
import { createJobQueue, JobService } from '@devproof/job-engine';
import { AgentService } from '@devproof/agent-control';
import { AnalysisService } from '@devproof/project-analyzer';
import { TestRunService } from '@devproof/qa-engine';
import { DocumentationService } from '@devproof/documentation';
import { ReportService } from '@devproof/reporting';
import { ApprovalService } from '@devproof/approvals';
import { SyncService } from '@devproof/sync';
import { PortalService } from '@devproof/portal';
import { AiService } from '@devproof/ai';
import { WorkflowService } from '@devproof/workflows';
import { TourPortalService, TourService } from '@devproof/tour-manager';
import { createDeliveryHandlers } from '../workflows/delivery-handlers.js';
import { ActivityService, ClientService, ProjectService, VersionService } from '@devproof/project-manager';
import { LocalFsStore, S3Store, type ArtifactStore } from '@devproof/storage';

export async function connectDatabase(
  app: AppInstance,
  existing?: DatabaseHandle,
): Promise<DatabaseHandle> {
  const handle = existing ?? (await createDatabase({ url: app.env.DATABASE_URL }));
  await runMigrations(handle);
  const db = handle.db;

  app.decorate('db', db);
  // One queue and one store, chosen here and shared by every service, so the
  // health check and the drivers endpoint report the driver that actually runs.
  const queue = createJobQueue(db, { driver: app.env.QUEUE_DRIVER, redisUrl: app.env.REDIS_URL });
  const store: ArtifactStore =
    app.env.STORAGE_DRIVER === 's3'
      ? new S3Store({
          bucket: app.env.S3_BUCKET ?? '',
          region: app.env.S3_REGION,
          endpoint: app.env.S3_ENDPOINT,
          credentials:
            app.env.S3_ACCESS_KEY && app.env.S3_SECRET_KEY
              ? { accessKeyId: app.env.S3_ACCESS_KEY, secretAccessKey: app.env.S3_SECRET_KEY }
              : undefined,
        })
      : new LocalFsStore(app.env.ARTIFACT_ROOT);
  app.decorate('services', {
    users: new UserService(db),
    sessions: new SessionService(db, { ttlHours: app.env.SESSION_TTL_HOURS }),
    clients: new ClientService(db),
    projects: new ProjectService(db),
    versions: new VersionService(db),
    jobs: new JobService(db, queue),
    activity: new ActivityService(db),
    agents: new AgentService(db, queue),
    analyses: new AnalysisService(db),
    tests: new TestRunService(db),
    documentation: new DocumentationService(db),
    reports: new ReportService(db),
    approvals: new ApprovalService(db),
    sync: new SyncService(db),
    portals: new PortalService(db, store),
    ai: new AiService(db, { encryptionKey: app.env.AI_ENCRYPTION_KEY ?? null, timeoutMs: app.env.AI_TIMEOUT_MS }),
    workflows: new WorkflowService(db, createDeliveryHandlers(app)),
    tours: new TourService(db),
    tourPortal: new TourPortalService(db),
  });
  app.decorate('artifacts', store);
  return handle;
}
