/**
 * Domain vocabulary shared by every DevProof module.
 * These tuples are the single source of truth for status values used in the
 * database CHECK constraints, the API contracts and the dashboard.
 */

export const ROLES = ['OWNER', 'ADMIN', 'DEVELOPER', 'REVIEWER', 'CLIENT'] as const;
export type Role = (typeof ROLES)[number];

/** Roles that may administer an organization (members, settings, deletion). */
export const ADMIN_ROLES: readonly Role[] = ['OWNER', 'ADMIN'];
/** Roles that may create and edit projects and clients. */
export const CONTRIBUTOR_ROLES: readonly Role[] = ['OWNER', 'ADMIN', 'DEVELOPER'];

export const PROJECT_STATUSES = ['ACTIVE', 'PAUSED', 'ARCHIVED'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PROJECT_TYPES = [
  'WEB_APP',
  'WEBSITE',
  'API',
  'MOBILE',
  'DESKTOP',
  'LIBRARY',
  'OTHER',
] as const;
export type ProjectType = (typeof PROJECT_TYPES)[number];

export const SOURCE_KINDS = ['LOCAL_DIRECTORY', 'GIT_REPOSITORY', 'PUBLIC_WEBSITE'] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export const JOB_TYPES = [
  'PROJECT_ANALYSIS',
  'UNIT_TEST',
  'INTEGRATION_TEST',
  'E2E_TEST',
  'RESPONSIVE_TEST',
  'SCREENSHOT_CAPTURE',
  'VIDEO_RECORDING',
  // Server-executed job types. Agents never receive these: they run inside the API.
  'DOCUMENTATION_GENERATION',
  'REPORT_GENERATION',
  'AI_ANALYSIS',
  'ARTIFACT_SYNC',
  'PORTAL_PUBLICATION',
  'NOTIFICATION_DELIVERY',
] as const;

/** Job types the API executes itself, in process, instead of dispatching to a local agent. */
export const CLOUD_JOB_TYPES = [
  'DOCUMENTATION_GENERATION',
  'REPORT_GENERATION',
  'AI_ANALYSIS',
  'ARTIFACT_SYNC',
  'PORTAL_PUBLICATION',
  'NOTIFICATION_DELIVERY',
] as const;
export type CloudJobType = (typeof CLOUD_JOB_TYPES)[number];
export function isCloudJobType(type: string): type is CloudJobType {
  return (CLOUD_JOB_TYPES as readonly string[]).includes(type);
}
export type JobType = (typeof JOB_TYPES)[number];

export const JOB_STATUSES = [
  'QUEUED',
  'RUNNING',
  'WAITING_APPROVAL',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
  'RETRYING',
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** Terminal states; a job in one of these never moves again. */
export const TERMINAL_JOB_STATUSES: readonly JobStatus[] = ['COMPLETED', 'FAILED', 'CANCELLED'];

/**
 * Test outcomes. A test that did not execute can never be PASSED; the database
 * enforces that PASSED rows carry an execution id and a zero exit code.
 */
export const TEST_STATUSES = [
  'PASSED',
  'FAILED',
  'SKIPPED',
  'BLOCKED',
  'NOT_RUN',
  'INCONCLUSIVE',
] as const;
export type TestStatus = (typeof TEST_STATUSES)[number];

export const ARTIFACT_KINDS = ['SCREENSHOT', 'VIDEO', 'REPORT', 'DOCUMENT', 'LOG', 'OTHER'] as const;
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

export const APPROVAL_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'CANCELLED'] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const APPROVAL_OPERATIONS = [
  'RUN_TESTS',
  'RECORD_DEMO',
  'UPLOAD_ARTIFACT',
  'GENERATE_AI_CONTENT',
  'PUBLISH_REPORT',
  'PUBLISH_VIDEO',
  'SHARE_DOCUMENTATION',
  'MODIFY_SOURCE',
  'DELETE_FILES',
  'CHANGE_CONFIGURATION',
] as const;
export type ApprovalOperation = (typeof APPROVAL_OPERATIONS)[number];

export const RISK_LEVELS = ['LOW', 'MEDIUM', 'HIGH'] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];

export const AGENT_STATUSES = ['PENDING', 'ONLINE', 'OFFLINE', 'REVOKED'] as const;
export type AgentStatus = (typeof AGENT_STATUSES)[number];

export const ACTIVITY_ACTIONS = [
  'AUTH_LOGIN',
  'AUTH_LOGOUT',
  'USER_CREATED',
  'CLIENT_CREATED',
  'CLIENT_UPDATED',
  'CLIENT_ARCHIVED',
  'CLIENT_DELETED',
  'PROJECT_CREATED',
  'PROJECT_UPDATED',
  'PROJECT_ARCHIVED',
  'PROJECT_RESTORED',
  'PROJECT_DELETED',
  'VERSION_CREATED',
  'VERSION_DELETED',
  'SOURCE_ADDED',
  'SOURCE_REMOVED',
  'AGENT_PAIRED',
  'AGENT_REVOKED',
  'AGENT_PAIRING_CREATED',
  'AGENT_FOLDER_AUTHORIZED',
  'JOB_ENQUEUED',
  'JOB_CANCELLED',
  'SETTINGS_UPDATED',
] as const;
export type ActivityAction = (typeof ACTIVITY_ACTIONS)[number];

/** Machine-readable API error codes. Clients switch on these, not on messages. */
export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'UNSUPPORTED_MEDIA_TYPE',
  'PAYLOAD_TOO_LARGE',
  'INTERNAL_ERROR',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details?: unknown;
    requestId: string;
  };
}

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  organizationId: string;
  organizationName: string;
}

/** Response shape for POST /auth/login and GET /auth/me. */
export interface AuthSession {
  user: SessionUser;
  expiresAt: string;
}

export interface DashboardOverview {
  projects: { total: number; active: number; archived: number };
  clients: { total: number };
  agents: { total: number; online: number };
  jobs: { queued: number; running: number; failed: number };
  tests: { runs: number; failedResults: number };
  pendingApprovals: number;
  recentActivity: Array<{
    id: string;
    action: ActivityAction;
    entityType: string;
    entityId: string | null;
    summary: string;
    actorName: string | null;
    createdAt: string;
  }>;
}
