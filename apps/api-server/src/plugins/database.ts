import type { AppInstance } from '../types.js';
import { createDatabase, runMigrations, type DatabaseHandle } from '@devproof/database';
import { SessionService, UserService } from '@devproof/authentication';
import { JobService } from '@devproof/job-engine';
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
import { createDeliveryHandlers } from '../workflows/delivery-handlers.js';
import { ActivityService, ClientService, ProjectService, VersionService } from '@devproof/project-manager';
import { LocalFsStore, type ArtifactStore } from '@devproof/storage';

export async function connectDatabase(
  app: AppInstance,
  existing?: DatabaseHandle,
): Promise<DatabaseHandle> {
  const handle = existing ?? (await createDatabase({ url: app.env.DATABASE_URL }));
  await runMigrations(handle);
  const db = handle.db;

  app.decorate('db', db);
  const store: ArtifactStore = new LocalFsStore(app.env.ARTIFACT_ROOT);
  app.decorate('services', {
    users: new UserService(db),
    sessions: new SessionService(db, { ttlHours: app.env.SESSION_TTL_HOURS }),
    clients: new ClientService(db),
    projects: new ProjectService(db),
    versions: new VersionService(db),
    jobs: new JobService(db),
    activity: new ActivityService(db),
    agents: new AgentService(db),
    analyses: new AnalysisService(db),
    tests: new TestRunService(db),
    documentation: new DocumentationService(db),
    reports: new ReportService(db),
    approvals: new ApprovalService(db),
    sync: new SyncService(db),
    portals: new PortalService(db, store),
    ai: new AiService(db, { encryptionKey: app.env.AI_ENCRYPTION_KEY ?? null, timeoutMs: app.env.AI_TIMEOUT_MS }),
    workflows: new WorkflowService(db, createDeliveryHandlers(app)),
  });
  app.decorate('artifacts', store);
  return handle;
}
