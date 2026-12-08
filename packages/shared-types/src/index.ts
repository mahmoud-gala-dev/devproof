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
  'TOUR_SCAN',
  'TOUR_VALIDATE',
  'TOUR_GENERATE',
  'TOUR_NARRATE',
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
  'TOUR_GENERATE',
  'TOUR_NARRATE',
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
  // A job that could not do its work because of missing setup is BLOCKED, not FAILED
  // and never COMPLETED: the product must not report an unrun job as a success.
  'BLOCKED',
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** Terminal states; a job in one of these never moves again. */
export const TERMINAL_JOB_STATUSES: readonly JobStatus[] = ['COMPLETED', 'FAILED', 'CANCELLED', 'BLOCKED'];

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

export const ARTIFACT_KINDS = ['SCREENSHOT', 'VIDEO', 'AUDIO', 'REPORT', 'DOCUMENT', 'LOG', 'OTHER'] as const;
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
  'PUBLISH_TOUR',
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
  'TOUR_CREATED',
  'TOUR_UPDATED',
  'TOUR_ARCHIVED',
  'TOUR_VERSION_CREATED',
  'TOUR_STEPS_UPDATED',
  'TOUR_SCAN_RECORDED',
] as const;
export type ActivityAction = (typeof ACTIVITY_ACTIONS)[number];

/* ---------------------------------------------------------------- tours */

/** The six framings a generated or hand-written tour can take. */
export const TOUR_KINDS = ['EXECUTIVE', 'ADMIN', 'TRAINING', 'CUSTOMER', 'TECHNICAL', 'SALES'] as const;
export type TourKind = (typeof TOUR_KINDS)[number];

/** A tour is a product object; its versions carry the review and publish states. */
export const TOUR_STATUSES = ['ACTIVE', 'ARCHIVED'] as const;
export type TourStatus = (typeof TOUR_STATUSES)[number];

/**
 * A version is immutable once it leaves DRAFT: editing means a new version.
 * VALIDATED and APPROVED are separate because an approval is bound to a content
 * hash and a validation is bound to a run, and the two can disagree.
 */
export const TOUR_VERSION_STATUSES = ['DRAFT', 'VALIDATED', 'APPROVED', 'PUBLISHED', 'SUPERSEDED'] as const;
export type TourVersionStatus = (typeof TOUR_VERSION_STATUSES)[number];

export const TOUR_STEP_KINDS = ['EXPLAIN', 'ACTION'] as const;
export type TourStepKind = (typeof TOUR_STEP_KINDS)[number];

export const TOUR_LOCALES = ['en', 'ar'] as const;
export type TourLocale = (typeof TOUR_LOCALES)[number];

/** Where a tooltip is placed relative to its target. */
export const TOUR_TOOLTIP_POSITIONS = ['auto', 'top', 'right', 'bottom', 'left'] as const;
export type TourTooltipPosition = (typeof TOUR_TOOLTIP_POSITIONS)[number];

/** The interaction an ACTION step waits for before it advances. */
export const TOUR_ACTION_TYPES = ['click', 'input', 'navigate'] as const;
export type TourActionType = (typeof TOUR_ACTION_TYPES)[number];

export const TOUR_SCAN_STATUSES = ['QUEUED', 'RUNNING', 'PASSED', 'FAILED', 'BLOCKED'] as const;
export type TourScanStatus = (typeof TOUR_SCAN_STATUSES)[number];

/** A validation that could not run is BLOCKED and never counts as verified. */
export const TOUR_VALIDATION_STATUSES = ['PASSED', 'FAILED', 'BLOCKED'] as const;
export type TourValidationStatus = (typeof TOUR_VALIDATION_STATUSES)[number];

/** One outcome per check, so a skipped check can never be read as a pass. */
export const TOUR_CHECK_STATUSES = ['PASSED', 'FAILED', 'SKIPPED', 'BLOCKED'] as const;
export type TourCheckStatus = (typeof TOUR_CHECK_STATUSES)[number];

export const TOUR_MODES = ['LIVE', 'SANDBOX', 'RECORDED'] as const;
export type TourMode = (typeof TOUR_MODES)[number];

export const TOUR_EVENT_TYPES = [
  'START',
  'STEP_VIEW',
  'STEP_COMPLETE',
  'STEP_ABANDON',
  'INTERACTION_FAILED',
  'SKIP',
  'COMPLETE',
] as const;
export type TourEventType = (typeof TOUR_EVENT_TYPES)[number];

export const TOUR_DEVICE_CLASSES = ['desktop', 'tablet', 'mobile'] as const;
export type TourDeviceClass = (typeof TOUR_DEVICE_CLASSES)[number];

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
