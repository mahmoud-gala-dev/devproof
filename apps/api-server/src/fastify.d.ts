import type { AuthContext, SessionService, UserService } from '@devproof/authentication';
import type { Database } from '@devproof/database';
import type { JobService } from '@devproof/job-engine';
import type { ActivityService, ClientService, ProjectService, VersionService } from '@devproof/project-manager';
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
