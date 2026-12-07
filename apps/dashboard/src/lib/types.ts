import type {
  ActivityAction,
  JobStatus,
  JobType,
  ProjectStatus,
  ProjectType,
  Role,
  SessionUser,
  SourceKind,
} from '@devproof/shared-types';

export type { ActivityAction, JobStatus, JobType, ProjectStatus, ProjectType, Role, SessionUser, SourceKind };

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface Overview {
  projects: { total: number; active: number; archived: number };
  clients: { total: number };
  agents: { total: number; online: number };
  jobs: { queued: number; running: number; failed: number };
  tests: { runs: number; failedResults: number; artifacts: number };
  pendingApprovals: number;
  recentActivity: ActivityRow[];
}

export interface ActivityRow {
  id: string;
  action: ActivityAction;
  entityType: string;
  entityId: string | null;
  summary: string;
  actorName: string | null;
  createdAt: string;
}

export interface ClientListItem {
  id: string;
  name: string;
  company: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  archivedAt: string | null;
  createdAt: string;
  projectCount: number;
}

export interface ClientDetail extends ClientListItem {
  notes: string | null;
  updatedAt: string;
  projects: Array<{ id: string; name: string; key: string; status: ProjectStatus }>;
}

export interface ProjectListItem {
  id: string;
  key: string;
  name: string;
  description: string;
  type: ProjectType;
  status: ProjectStatus;
  technologyTags: string[];
  clientId: string | null;
  clientName: string | null;
  versionCount: number;
  currentVersion: string | null;
  sourceCount: number;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectVersion {
  id: string;
  label: string;
  notes: string | null;
  commitSha: string | null;
  isCurrent: boolean;
  createdAt: string;
}

export interface ProjectDetail extends ProjectListItem {
  sources: Array<{ id: string; kind: SourceKind; locator: string; label: string | null; isPrimary: boolean }>;
  versions: ProjectVersion[];
  client: { id: string; name: string; company: string | null } | null;
  counts: { jobs: number; jobsRunning: number; testRuns: number; artifacts: number };
}

export interface JobItem {
  id: string;
  type: JobType;
  status: JobStatus;
  progress: number;
  attempts: number;
  maxAttempts: number;
  projectId: string;
  projectName: string;
  projectKey: string;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface NotificationItem {
  id: string;
  title: string;
  body: string | null;
  kind: string;
  readAt: string | null;
  createdAt: string;
}

export interface Settings {
  id: string;
  name: string;
  slug: string;
  defaultLocale: 'en' | 'ar';
  defaultTheme: 'dark' | 'light';
  updatedAt: string;
}

export interface Meta {
  projectTypes: readonly string[];
  projectStatuses: readonly string[];
  sourceKinds: readonly string[];
  jobTypes: readonly string[];
  jobStatuses: readonly string[];
  testStatuses: readonly string[];
  roles: readonly string[];
  capabilities: readonly string[];
  phase: { part: number; implemented: string[]; pending: string[] };
}
