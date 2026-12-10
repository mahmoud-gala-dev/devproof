import type { AuthContext, SessionService, UserService } from '@devproof/authentication';
import type { Database } from '@devproof/database';
import type { JobService } from '@devproof/job-engine';
import type { ActivityService, ClientService, ProjectService, VersionService } from '@devproof/project-manager';
import type { AgentService } from '@devproof/agent-control';
import type { AnalysisService } from '@devproof/project-analyzer';
import type { TestRunService } from '@devproof/qa-engine';
import type { DocumentationService } from '@devproof/documentation';
import type { ReportService } from '@devproof/reporting';
import type { ApprovalService } from '@devproof/approvals';
import type { SyncService } from '@devproof/sync';
import type { PortalService } from '@devproof/portal';
import type { WorkflowService } from '@devproof/workflows';
import type { TourPortalService, TourService } from '@devproof/tour-manager';
import type { AiService } from '@devproof/ai';
import type { ArtifactStore } from '@devproof/storage';
import type { Env } from './env.js';

export interface Services {
  users: UserService;
  sessions: SessionService;
  clients: ClientService;
  projects: ProjectService;
  versions: VersionService;
  jobs: JobService;
  activity: ActivityService;
  agents: AgentService;
  analyses: AnalysisService;
  tests: TestRunService;
  documentation: DocumentationService;
  reports: ReportService;
  approvals: ApprovalService;
  sync: SyncService;
  portals: PortalService;
  ai: AiService;
  workflows: WorkflowService;
  tours: TourService;
  tourPortal: TourPortalService;
}

declare module 'fastify' {
  interface FastifyInstance {
    env: Env;
    db: Database;
    services: Services;
    artifacts: ArtifactStore;
  }
  interface FastifyRequest {
    auth: AuthContext | null;
  }
}
