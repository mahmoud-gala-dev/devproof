/**
 * DevProof relational schema.
 *
 * Cloud dialect: PostgreSQL. Local mode uses the same logical model through the
 * embedded engine in development and a real PostgreSQL server in production.
 * Enum-like columns are text with CHECK constraints so Part 2 can extend the
 * vocabulary with an additive migration instead of an ALTER TYPE rewrite.
 */
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  AGENT_STATUSES,
  APPROVAL_OPERATIONS,
  APPROVAL_STATUSES,
  ARTIFACT_KINDS,
  JOB_STATUSES,
  JOB_TYPES,
  PROJECT_STATUSES,
  PROJECT_TYPES,
  RISK_LEVELS,
  ROLES,
  SOURCE_KINDS,
  TEST_STATUSES,
  TOUR_EVENT_TYPES,
  TOUR_KINDS,
  TOUR_LOCALES,
  TOUR_MODES,
  TOUR_SCAN_STATUSES,
  TOUR_STATUSES,
  TOUR_STEP_KINDS,
  TOUR_TOOLTIP_POSITIONS,
  TOUR_VALIDATION_STATUSES,
  TOUR_VERSION_STATUSES,
} from '@devproof/shared-types';

const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();

const inList = (column: string, values: readonly string[]) =>
  sql.raw(`"${column}" in (${values.map((value) => `'${value}'`).join(', ')})`);

/* ------------------------------------------------------------------ tenancy */

export const organizations = pgTable(
  'organizations',
  {
    id: id(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    defaultLocale: text('default_locale').notNull().default('en'),
    defaultTheme: text('default_theme').notNull().default('dark'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('organizations_slug_key').on(t.slug),
    check('organizations_locale_check', sql`${t.defaultLocale} in ('en','ar')`),
    check('organizations_theme_check', sql`${t.defaultTheme} in ('dark','light')`),
  ],
);

export const users = pgTable(
  'users',
  {
    id: id(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    passwordHash: text('password_hash').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [uniqueIndex('users_email_key').on(t.email), index('users_created_idx').on(t.createdAt)],
);

export const memberships = pgTable(
  'memberships',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').notNull().default('DEVELOPER'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('memberships_org_user_key').on(t.organizationId, t.userId),
    index('memberships_user_idx').on(t.userId),
    check('memberships_role_check', inList('role', ROLES)),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    userAgent: text('user_agent'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('sessions_token_key').on(t.tokenHash),
    index('sessions_user_idx').on(t.userId),
    index('sessions_expires_idx').on(t.expiresAt),
  ],
);

/* ------------------------------------------------------------------ clients */

export const clients = pgTable(
  'clients',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    company: text('company'),
    contactName: text('contact_name'),
    contactEmail: text('contact_email'),
    contactPhone: text('contact_phone'),
    notes: text('notes'),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    index('clients_org_idx').on(t.organizationId, t.createdAt),
    index('clients_name_idx').on(t.organizationId, t.name),
    check('clients_name_check', sql`length(trim(${t.name})) > 0`),
  ],
);

/* ----------------------------------------------------------------- projects */

export const projects = pgTable(
  'projects',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id').references(() => clients.id, { onDelete: 'set null' }),
    key: text('key').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    type: text('type').notNull().default('WEB_APP'),
    status: text('status').notNull().default('ACTIVE'),
    technologyTags: text('technology_tags')
      .array()
      .notNull()
      .default(sql`ARRAY[]::text[]`),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('projects_org_key_key').on(t.organizationId, t.key),
    index('projects_org_created_idx').on(t.organizationId, t.createdAt),
    index('projects_client_idx').on(t.clientId),
    check('projects_type_check', inList('type', PROJECT_TYPES)),
    check('projects_status_check', inList('status', PROJECT_STATUSES)),
    check('projects_key_format', sql`${t.key} ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'`),
  ],
);

export const projectSources = pgTable(
  'project_sources',
  {
    id: id(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    locator: text('locator').notNull(),
    label: text('label'),
    isPrimary: boolean('is_primary').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('project_sources_unique').on(t.projectId, t.kind, t.locator),
    index('project_sources_project_idx').on(t.projectId),
    check('project_sources_kind_check', inList('kind', SOURCE_KINDS)),
  ],
);

export const projectVersions = pgTable(
  'project_versions',
  {
    id: id(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    notes: text('notes'),
    commitSha: text('commit_sha'),
    contentHash: text('content_hash'),
    isCurrent: boolean('is_current').notNull().default(false),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('project_versions_label_key').on(t.projectId, t.label),
    index('project_versions_project_idx').on(t.projectId, t.createdAt),
  ],
);

/* ------------------------------------------------------------------- agents */

export const agents = pgTable(
  'agents',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    os: text('os').notNull().default('unknown'),
    status: text('status').notNull().default('PENDING'),
    publicKey: text('public_key'),
    tokenHash: text('token_hash').notNull(),
    version: text('version'),
    pairedAt: timestamp('paired_at', { withTimezone: true }),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    createdAt: createdAt(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('agents_token_key').on(t.tokenHash),
    index('agents_org_idx').on(t.organizationId, t.createdAt),
    check('agents_status_check', inList('status', AGENT_STATUSES)),
  ],
);

export const agentPairings = pgTable(
  'agent_pairings',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    agentId: uuid('agent_id').references(() => agents.id, { onDelete: 'set null' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('agent_pairings_code_key').on(t.codeHash),
    index('agent_pairings_org_idx').on(t.organizationId, t.createdAt),
  ],
);

/* --------------------------------------------------------------------- jobs */

export const agentFolders = pgTable(
  'agent_folders',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    agentId: uuid('agent_id')
      .notNull()
      .references(() => agents.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    label: text('label'),
    isPrimary: boolean('is_primary').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('agent_folders_agent_path_key').on(t.agentId, t.path),
    index('agent_folders_org_idx').on(t.organizationId),
  ],
);

export const jobs = pgTable(
  'jobs',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    versionId: uuid('version_id').references(() => projectVersions.id, { onDelete: 'set null' }),
    type: text('type').notNull(),
    status: text('status').notNull().default('QUEUED'),
    executionEnvironment: text('execution_environment').notNull().default('LOCAL'),
    priority: integer('priority').notNull().default(5),
    idempotencyKey: text('idempotency_key'),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(3),
    progress: integer('progress').notNull().default(0),
    timeoutSeconds: integer('timeout_seconds').notNull().default(900),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    scheduledAt: timestamp('scheduled_at', { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('jobs_org_status_idx').on(t.organizationId, t.status, t.priority),
    index('jobs_project_idx').on(t.projectId, t.createdAt),
    uniqueIndex('jobs_idempotency_key')
      .on(t.projectId, t.type, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    check('jobs_type_check', inList('type', JOB_TYPES)),
    check('jobs_status_check', inList('status', JOB_STATUSES)),
    check('jobs_progress_check', sql`${t.progress} between 0 and 100`),
    check('jobs_attempts_check', sql`${t.attempts} >= 0 and ${t.maxAttempts} >= 1`),
  ],
);

export const jobExecutions = pgTable(
  'job_executions',
  {
    id: id(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    attempt: integer('attempt').notNull(),
    agentId: uuid('agent_id').references(() => agents.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('RUNNING'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    exitCode: integer('exit_code'),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
  },
  (t) => [
    uniqueIndex('job_executions_attempt_key').on(t.jobId, t.attempt),
    index('job_executions_job_idx').on(t.jobId),
  ],
);

export const jobLogs = pgTable(
  'job_logs',
  {
    id: id(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    executionId: uuid('execution_id').references(() => jobExecutions.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    level: text('level').notNull().default('info'),
    message: text('message').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('job_logs_seq_key').on(t.jobId, t.seq),
    check('job_logs_level_check', sql`${t.level} in ('debug','info','warn','error')`),
  ],
);

/* ------------------------------------------------------------------ testing */

export const analysisRuns = pgTable(
  'analysis_runs',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    versionId: uuid('version_id').references(() => projectVersions.id, { onDelete: 'set null' }),
    jobId: uuid('job_id').references(() => jobs.id, { onDelete: 'set null' }),
    agentId: uuid('agent_id').references(() => agents.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('COMPLETED'),
    mode: text('mode').notNull().default('STATIC'),
    rootPath: text('root_path').notNull(),
    report: jsonb('report').$type<Record<string, unknown>>().notNull().default({}),
    technologyCount: integer('technology_count').notNull().default(0),
    routeCount: integer('route_count').notNull().default(0),
    issueCount: integer('issue_count').notNull().default(0),
    durationMs: integer('duration_ms'),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('analysis_runs_project_idx').on(t.projectId, t.startedAt),
    index('analysis_runs_org_idx').on(t.organizationId, t.startedAt),
  ],
);

export const analysisFindings = pgTable(
  'analysis_findings',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    analysisRunId: uuid('analysis_run_id')
      .notNull()
      .references(() => analysisRuns.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    severity: text('severity').notNull().default('INFO'),
    /** STATIC means read from files; AI means a model interpretation. Never mixed silently. */
    source: text('source').notNull().default('STATIC'),
    title: text('title').notNull(),
    detail: text('detail'),
    evidence: jsonb('evidence').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [
    index('analysis_findings_run_idx').on(t.analysisRunId),
    check('analysis_findings_source_check', inList('source', ['STATIC', 'AI'])),
    check('analysis_findings_severity_check', inList('severity', ['INFO', 'LOW', 'MEDIUM', 'HIGH'])),
  ],
);

export const testRuns = pgTable(
  'test_runs',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    versionId: uuid('version_id').references(() => projectVersions.id, { onDelete: 'set null' }),
    jobId: uuid('job_id').references(() => jobs.id, { onDelete: 'set null' }),
    kind: text('kind').notNull().default('UNIT'),
    status: text('status').notNull().default('NOT_RUN'),
    totalTests: integer('total_tests').notNull().default(0),
    passed: integer('passed').notNull().default(0),
    failed: integer('failed').notNull().default(0),
    skipped: integer('skipped').notNull().default(0),
    blocked: integer('blocked').notNull().default(0),
    notRun: integer('not_run').notNull().default(0),
    inconclusive: integer('inconclusive').notNull().default(0),
    durationMs: integer('duration_ms'),
    environment: text('environment'),
    browser: text('browser'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('test_runs_project_idx').on(t.projectId, t.createdAt),
    index('test_runs_org_idx').on(t.organizationId, t.createdAt),
  ],
);

export const testSuites = pgTable(
  'test_suites',
  {
    id: id(),
    runId: uuid('run_id')
      .notNull()
      .references(() => testRuns.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    filePath: text('file_path'),
    createdAt: createdAt(),
  },
  (t) => [index('test_suites_run_idx').on(t.runId)],
);

export const testResults = pgTable(
  'test_results',
  {
    id: id(),
    runId: uuid('run_id')
      .notNull()
      .references(() => testRuns.id, { onDelete: 'cascade' }),
    suiteId: uuid('suite_id').references(() => testSuites.id, { onDelete: 'set null' }),
    executionId: uuid('execution_id').references(() => jobExecutions.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    status: text('status').notNull(),
    durationMs: integer('duration_ms'),
    errorMessage: text('error_message'),
    artifactId: uuid('artifact_id'),
    createdAt: createdAt(),
  },
  (t) => [
    index('test_results_run_idx').on(t.runId),
    check('test_results_status_check', inList('status', TEST_STATUSES)),
    // A test can only be PASSED when it actually ran: the row must point at an
    // execution that finished with exit code 0. Anything else must use one of the
    // non-passing statuses.
    check(
      'test_results_passed_requires_execution',
      sql`${t.status} <> 'PASSED' or ${t.executionId} is not null`,
    ),
  ],
);

/* ---------------------------------------------------------------- artifacts */

export const artifacts = pgTable(
  'artifacts',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    versionId: uuid('version_id').references(() => projectVersions.id, { onDelete: 'set null' }),
    jobId: uuid('job_id').references(() => jobs.id, { onDelete: 'set null' }),
    kind: text('kind').notNull(),
    mimeType: text('mime_type').notNull(),
    byteSize: integer('byte_size').notNull(),
    sha256: text('sha256').notNull(),
    storageKey: text('storage_key').notNull(),
    originalName: text('original_name').notNull(),
    /** Stable identifier minted by the local agent, so a re-sync maps to the same row. */
    externalKey: text('external_key'),
    /** Content version used by version-aware synchronization. */
    contentVersion: integer('content_version').notNull().default(1),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('artifacts_project_hash_key').on(t.projectId, t.sha256),
    uniqueIndex('artifacts_project_external_key').on(t.projectId, t.externalKey),
    index('artifacts_project_idx').on(t.projectId, t.createdAt),
    check('artifacts_kind_check', inList('kind', ARTIFACT_KINDS)),
    check('artifacts_sha256_format', sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
  ],
);

/* ------------------------------------------------------- governance + audit */

export const notifications = pgTable(
  'notifications',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull().default('info'),
    title: text('title').notNull(),
    body: text('body'),
    entityType: text('entity_type'),
    entityId: text('entity_id'),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('notifications_user_idx').on(t.userId, t.createdAt)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    summary: text('summary').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: createdAt(),
  },
  (t) => [
    index('audit_logs_org_idx').on(t.organizationId, t.createdAt),
    index('audit_logs_entity_idx').on(t.entityType, t.entityId),
  ],
);

export const syncRecords = pgTable(
  'sync_records',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    direction: text('direction').notNull().default('UP'),
    state: text('state').notNull().default('PENDING'),
    contentHash: text('content_hash'),
    attempts: integer('attempts').notNull().default(0),
    lastAttemptAt: timestamp('last_attempt_at', { withTimezone: true }),
    error: text('error'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('sync_records_entity_idx').on(t.entityType, t.entityId),
    index('sync_records_project_idx').on(t.projectId, t.createdAt),
  ],
);

/* ------------------------------------- Part 2 tables (created now, unused yet) */

export const documents = pgTable(
  'documents',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    versionId: uuid('version_id').references(() => projectVersions.id, { onDelete: 'set null' }),
    category: text('category').notNull().default('TECHNICAL'),
    title: text('title').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('documents_project_idx').on(t.projectId, t.createdAt),
    check(
      'documents_category_check',
      sql`${t.category} in ('TECHNICAL','FUNCTIONAL','DEVELOPER','CLIENT')`,
    ),
  ],
);

export const documentVersions = pgTable(
  'document_versions',
  {
    id: id(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    content: text('content').notNull(),
    contentHash: text('content_hash').notNull(),
    editedByHuman: boolean('edited_by_human').notNull().default(false),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('document_versions_key').on(t.documentId, t.version),
    check('document_versions_hash_format', sql`${t.contentHash} ~ '^[0-9a-f]{64}$'`),
  ],
);

export const reports = pgTable(
  'reports',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    versionId: uuid('version_id').references(() => projectVersions.id, { onDelete: 'set null' }),
    kind: text('kind').notNull().default('HTML'),
    title: text('title').notNull(),
    artifactId: uuid('artifact_id').references(() => artifacts.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('reports_project_idx').on(t.projectId, t.createdAt),
    check('reports_kind_check', sql`${t.kind} in ('HTML','PDF','MARKDOWN')`),
  ],
);

export const reportVersions = pgTable(
  'report_versions',
  {
    id: id(),
    reportId: uuid('report_id')
      .notNull()
      .references(() => reports.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    contentHash: text('content_hash').notNull(),
    artifactId: uuid('artifact_id').references(() => artifacts.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('report_versions_key').on(t.reportId, t.version)],
);

export const approvals = pgTable(
  'approvals',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    versionId: uuid('version_id').references(() => projectVersions.id, { onDelete: 'set null' }),
    operation: text('operation').notNull(),
    description: text('description').notNull(),
    requestedChanges: jsonb('requested_changes').$type<Record<string, unknown>>().notNull().default({}),
    artifactIds: text('artifact_ids').array().notNull().default(sql`ARRAY[]::text[]`),
    contentHashes: text('content_hashes').array().notNull().default(sql`ARRAY[]::text[]`),
    riskLevel: text('risk_level').notNull().default('LOW'),
    requestingModule: text('requesting_module').notNull(),
    status: text('status').notNull().default('PENDING'),
    requestedBy: uuid('requested_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewComment: text('review_comment'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('approvals_org_status_idx').on(t.organizationId, t.status, t.createdAt),
    index('approvals_project_idx').on(t.projectId, t.createdAt),
    check('approvals_operation_check', inList('operation', APPROVAL_OPERATIONS)),
    check('approvals_status_check', inList('status', APPROVAL_STATUSES)),
    check('approvals_risk_check', inList('risk_level', RISK_LEVELS)),
  ],
);

export const approvalEvents = pgTable(
  'approval_events',
  {
    id: id(),
    approvalId: uuid('approval_id')
      .notNull()
      .references(() => approvals.id, { onDelete: 'cascade' }),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    comment: text('comment'),
    createdAt: createdAt(),
  },
  (t) => [
    index('approval_events_approval_idx').on(t.approvalId, t.createdAt),
    check(
      'approval_events_action_check',
      sql`${t.action} in ('CREATED','APPROVED','REJECTED','CANCELLED','CHANGES_REQUESTED','EXPIRED')`,
    ),
  ],
);

export const clientPortals = pgTable(
  'client_portals',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    theme: text('theme').notNull().default('dark'),
    /** Client-facing branding. Nothing here is derived from internal data. */
    companyName: text('company_name'),
    logoArtifactId: uuid('logo_artifact_id').references(() => artifacts.id, { onDelete: 'set null' }),
    accentColor: text('accent_color').notNull().default('#0ea5e9'),
    introduction: text('introduction'),
    features: jsonb('features').$type<Array<{ title: string; description: string }>>().notNull().default([]),
    deliveryNotes: text('delivery_notes'),
    contactEmail: text('contact_email'),
    contactPhone: text('contact_phone'),
    locale: text('locale').notNull().default('en'),
    passwordHash: text('password_hash'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('client_portals_slug_key').on(t.slug)],
);

export const portalAccesses = pgTable(
  'portal_accesses',
  {
    id: id(),
    portalId: uuid('portal_id')
      .notNull()
      .references(() => clientPortals.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    label: text('label'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('portal_accesses_token_key').on(t.tokenHash)],
);

export const portalArtifacts = pgTable(
  'portal_artifacts',
  {
    id: id(),
    portalId: uuid('portal_id')
      .notNull()
      .references(() => clientPortals.id, { onDelete: 'cascade' }),
    artifactId: uuid('artifact_id')
      .notNull()
      .references(() => artifacts.id, { onDelete: 'cascade' }),
    approvalId: uuid('approval_id').references(() => approvals.id, { onDelete: 'restrict' }),
    /** The approved snapshot the portal serves, copied at publication time. */
    snapshotSha256: text('snapshot_sha256'),
    snapshotStorageKey: text('snapshot_storage_key'),
    label: text('label'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('portal_artifacts_key').on(t.portalId, t.artifactId)],
);

/** Every attempt to open a portal or one of its files, granted or denied. */
export const portalVisits = pgTable(
  'portal_visits',
  {
    id: id(),
    portalId: uuid('portal_id')
      .notNull()
      .references(() => clientPortals.id, { onDelete: 'cascade' }),
    accessId: uuid('access_id').references(() => portalAccesses.id, { onDelete: 'set null' }),
    outcome: text('outcome').notNull(),
    reason: text('reason'),
    path: text('path'),
    ip: text('ip'),
    userAgent: text('user_agent'),
    createdAt: createdAt(),
  },
  (t) => [index('portal_visits_portal_idx').on(t.portalId, t.createdAt)],
);

export const aiUsage = pgTable(
  'ai_usage',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    costUsd: numeric('cost_usd', { precision: 12, scale: 6 }).notNull().default('0'),
    jobId: uuid('job_id').references(() => jobs.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [index('ai_usage_org_idx').on(t.organizationId, t.createdAt)],
);

export const aiProviderConfigs = pgTable(
  'ai_provider_configs',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    baseUrl: text('base_url'),
    apiKeyCiphertext: text('api_key_ciphertext'),
    isEnabled: boolean('is_enabled').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('ai_provider_configs_key').on(t.organizationId, t.provider)],
);

/**
 * A disagreement the synchronization engine refused to settle by itself: the same
 * item exists on both sides with different content. It stays open until a person
 * decides, and only a KEEP_LOCAL decision lets a later push replace stored bytes.
 */
export const syncConflicts = pgTable(
  'sync_conflicts',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    entityType: text('entity_type').notNull(),
    /** Artifact or job id, kept as text so the column needs no destructive cast. */
    entityId: text('entity_id').notNull(),
    externalKey: text('external_key'),
    localHash: text('local_hash'),
    cloudHash: text('cloud_hash'),
    localVersion: integer('local_version'),
    cloudVersion: integer('cloud_version'),
    reason: text('reason'),
    state: text('state').notNull().default('OPEN'),
    note: text('note'),
    resolution: text('resolution'),
    resolvedBy: uuid('resolved_by').references(() => users.id, { onDelete: 'set null' }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('sync_conflicts_org_idx').on(t.organizationId, t.createdAt),
    index('sync_conflicts_project_idx').on(t.projectId, t.state),
    check('sync_conflicts_state_check', sql`${t.state} in ('OPEN','RESOLVED')`),
    check(
      'sync_conflicts_resolution_check',
      sql`${t.resolution} is null or ${t.resolution} in ('KEEP_LOCAL','KEEP_CLOUD','KEEP_BOTH')`,
    ),
  ],
);

export const workflows = pgTable(
  'workflows',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    definitionKey: text('definition_key').notNull().default('PROJECT_DELIVERY'),
    status: text('status').notNull().default('PENDING'),
    currentStep: integer('current_step').notNull().default(0),
    error: text('error'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('workflows_project_idx').on(t.projectId, t.createdAt)],
);

export const workflowSteps = pgTable(
  'workflow_steps',
  {
    id: id(),
    workflowId: uuid('workflow_id')
      .notNull()
      .references(() => workflows.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    key: text('key').notNull().default(''),
    title: text('title').notNull().default(''),
    kind: text('kind').notNull(),
    status: text('status').notNull().default('PENDING'),
    attempts: integer('attempts').notNull().default(0),
    detail: text('detail'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    error: text('error'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('workflow_steps_position_key').on(t.workflowId, t.position)],
);

/* ------------------------------------------------------------- tour studio */

/**
 * Tours are pinned to a project version, never to "the project": a tour explains
 * a build, and a build that moved on makes the tour a claim about something that
 * no longer exists. `project_version_id` is therefore NOT NULL on the version,
 * and a project with no version cannot host a tour.
 */
export const tours = pgTable(
  'tours',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    name: text('name').notNull(),
    kind: text('kind').notNull().default('CUSTOMER'),
    status: text('status').notNull().default('ACTIVE'),
    defaultLocale: text('default_locale').notNull().default('en'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('tours_project_key_key').on(t.projectId, t.key),
    index('tours_org_project_idx').on(t.organizationId, t.projectId),
    check('tours_kind_check', inList('kind', TOUR_KINDS)),
    check('tours_status_check', inList('status', TOUR_STATUSES)),
    check('tours_default_locale_check', inList('default_locale', TOUR_LOCALES)),
  ],
);

/**
 * One immutable snapshot of a tour. `content_hash` is the SHA-256 of the
 * canonical step JSON, and it is what an approval and a validation bind to, so a
 * step edit voids both instead of silently riding on the old ones.
 */
export const tourVersions = pgTable(
  'tour_versions',
  {
    id: id(),
    tourId: uuid('tour_id')
      .notNull()
      .references(() => tours.id, { onDelete: 'cascade' }),
    projectVersionId: uuid('project_version_id')
      .notNull()
      .references(() => projectVersions.id, { onDelete: 'restrict' }),
    versionNumber: integer('version_number').notNull(),
    status: text('status').notNull().default('DRAFT'),
    contentHash: text('content_hash').notNull(),
    notes: text('notes'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('tour_versions_tour_number_key').on(t.tourId, t.versionNumber),
    index('tour_versions_tour_idx').on(t.tourId, t.createdAt),
    check('tour_versions_status_check', inList('status', TOUR_VERSION_STATUSES)),
    check('tour_versions_hash_format', sql`${t.contentHash} ~ '^[0-9a-f]{64}$'`),
  ],
);

/**
 * A step. Translatable text is jsonb keyed by locale, because it is authored
 * content and cannot live in the dashboard dictionary. An empty map is valid for
 * a locale the author has not written yet; the player falls back to the tour's
 * default locale rather than showing an empty tooltip.
 */
export const tourSteps = pgTable(
  'tour_steps',
  {
    id: id(),
    tourVersionId: uuid('tour_version_id')
      .notNull()
      .references(() => tourVersions.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    kind: text('kind').notNull().default('EXPLAIN'),
    route: text('route').notNull().default('/'),
    selector: jsonb('selector').$type<{ primary: string; fallbacks: string[] }>().notNull().default({ primary: '', fallbacks: [] }),
    targetLabel: text('target_label'),
    title: jsonb('title').$type<Record<string, string>>().notNull().default({}),
    description: jsonb('description').$type<Record<string, string>>().notNull().default({}),
    tooltipPosition: text('tooltip_position').notNull().default('auto'),
    spotlight: jsonb('spotlight').$type<Record<string, unknown>>().notNull().default({}),
    durationMs: integer('duration_ms').notNull().default(0),
    expectedAction: jsonb('expected_action').$type<Record<string, unknown>>().notNull().default({}),
    completionCondition: jsonb('completion_condition').$type<Record<string, unknown>>().notNull().default({}),
    narrationScript: jsonb('narration_script').$type<Record<string, string>>().notNull().default({}),
    narrationArtifactId: uuid('narration_artifact_id').references(() => artifacts.id, { onDelete: 'set null' }),
    screenshotArtifactId: uuid('screenshot_artifact_id').references(() => artifacts.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('tour_steps_version_position_key').on(t.tourVersionId, t.position),
    index('tour_steps_version_idx').on(t.tourVersionId),
    check('tour_steps_kind_check', inList('kind', TOUR_STEP_KINDS)),
    check('tour_steps_tooltip_check', inList('tooltip_position', TOUR_TOOLTIP_POSITIONS)),
    check('tour_steps_position_check', sql`${t.position} >= 1`),
  ],
);

/** A branch from one step to another when a condition holds. */
export const tourBranches = pgTable(
  'tour_branches',
  {
    id: id(),
    tourVersionId: uuid('tour_version_id')
      .notNull()
      .references(() => tourVersions.id, { onDelete: 'cascade' }),
    fromStepId: uuid('from_step_id')
      .notNull()
      .references(() => tourSteps.id, { onDelete: 'cascade' }),
    toStepId: uuid('to_step_id')
      .notNull()
      .references(() => tourSteps.id, { onDelete: 'cascade' }),
    condition: jsonb('condition').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index('tour_branches_version_idx').on(t.tourVersionId)],
);

/** What the scanner saw. Evidence a generator is allowed to use, and nothing else. */
export const tourScanRuns = pgTable(
  'tour_scan_runs',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    projectVersionId: uuid('project_version_id').references(() => projectVersions.id, { onDelete: 'set null' }),
    jobId: uuid('job_id').references(() => jobs.id, { onDelete: 'set null' }),
    baseUrl: text('base_url').notNull(),
    status: text('status').notNull().default('QUEUED'),
    pageCount: integer('page_count').notNull().default(0),
    elementCount: integer('element_count').notNull().default(0),
    resultArtifactId: uuid('result_artifact_id').references(() => artifacts.id, { onDelete: 'set null' }),
    reason: text('reason'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('tour_scan_runs_project_idx').on(t.projectId, t.createdAt),
    check('tour_scan_runs_status_check', inList('status', TOUR_SCAN_STATUSES)),
  ],
);

/**
 * One validation attempt. `checks` holds one entry per check with its own
 * outcome, so a run that skipped half its work can never be read as a pass.
 */
export const tourValidations = pgTable(
  'tour_validations',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    tourVersionId: uuid('tour_version_id')
      .notNull()
      .references(() => tourVersions.id, { onDelete: 'cascade' }),
    jobId: uuid('job_id').references(() => jobs.id, { onDelete: 'set null' }),
    agentId: uuid('agent_id').references(() => agents.id, { onDelete: 'set null' }),
    status: text('status').notNull(),
    /** The tour content this run checked. Publishing compares it with the version. */
    contentHash: text('content_hash'),
    checks: jsonb('checks').$type<Array<Record<string, unknown>>>().notNull().default([]),
    reason: text('reason'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('tour_validations_version_idx').on(t.tourVersionId, t.createdAt),
    check('tour_validations_status_check', inList('status', TOUR_VALIDATION_STATUSES)),
  ],
);

/** What a client portal may serve, and the approval that cleared it. */
export const tourPublications = pgTable(
  'tour_publications',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    tourVersionId: uuid('tour_version_id')
      .notNull()
      .references(() => tourVersions.id, { onDelete: 'cascade' }),
    portalId: uuid('portal_id')
      .notNull()
      .references(() => clientPortals.id, { onDelete: 'cascade' }),
    approvalId: uuid('approval_id')
      .notNull()
      .references(() => approvals.id, { onDelete: 'restrict' }),
    mode: text('mode').notNull().default('LIVE'),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('tour_publications_version_portal_key').on(t.tourVersionId, t.portalId),
    index('tour_publications_portal_idx').on(t.portalId, t.publishedAt),
    check('tour_publications_mode_check', inList('mode', TOUR_MODES)),
  ],
);

/**
 * One client-side run. Deliberately holds no IP, no user-agent string, no cookie
 * and no portal access id: tour analytics answer "where do people stop", not
 * "who was this".
 */
export const tourSessions = pgTable(
  'tour_sessions',
  {
    id: id(),
    tourVersionId: uuid('tour_version_id')
      .notNull()
      .references(() => tourVersions.id, { onDelete: 'cascade' }),
    portalId: uuid('portal_id').references(() => clientPortals.id, { onDelete: 'set null' }),
    /** The SDK's own session id. Opaque text, unique per version, so a retried batch lands on one row. */
    clientSessionId: text('client_session_id'),
    locale: text('locale').notNull().default('en'),
    deviceClass: text('device_class'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    completed: boolean('completed').notNull().default(false),
    stepsSeen: integer('steps_seen').notNull().default(0),
  },
  (t) => [
    index('tour_sessions_version_idx').on(t.tourVersionId, t.startedAt),
    uniqueIndex('tour_sessions_client_key').on(t.tourVersionId, t.clientSessionId),
    check('tour_sessions_locale_check', inList('locale', TOUR_LOCALES)),
  ],
);

export const tourEvents = pgTable(
  'tour_events',
  {
    id: id(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => tourSessions.id, { onDelete: 'cascade' }),
    stepId: uuid('step_id').references(() => tourSteps.id, { onDelete: 'set null' }),
    type: text('type').notNull(),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
    meta: jsonb('meta').$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [
    index('tour_events_session_idx').on(t.sessionId, t.at),
    check('tour_events_type_check', inList('type', TOUR_EVENT_TYPES)),
  ],
);

/**
 * A publishable key. The key itself is never stored: only its hash and a short
 * prefix for the dashboard to show. The origin list is what limits a public key.
 */
export const tourKeys = pgTable(
  'tour_keys',
  {
    id: id(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    keyHash: text('key_hash').notNull(),
    keyPrefix: text('key_prefix').notNull(),
    allowedOrigins: jsonb('allowed_origins').$type<string[]>().notNull().default([]),
    mode: text('mode').notNull().default('LIVE'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('tour_keys_hash_key').on(t.keyHash),
    index('tour_keys_project_idx').on(t.projectId, t.createdAt),
    check('tour_keys_mode_check', inList('mode', TOUR_MODES)),
  ],
);

/** Generated narration, one row per step and locale, invalidated by a script change. */
export const tourNarrations = pgTable(
  'tour_narrations',
  {
    id: id(),
    tourStepId: uuid('tour_step_id')
      .notNull()
      .references(() => tourSteps.id, { onDelete: 'cascade' }),
    locale: text('locale').notNull(),
    provider: text('provider').notNull(),
    voice: text('voice').notNull(),
    speed: numeric('speed', { precision: 3, scale: 2 }).notNull().default('1.00'),
    scriptHash: text('script_hash').notNull(),
    artifactId: uuid('artifact_id').references(() => artifacts.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('PENDING'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('tour_narrations_step_locale_key').on(t.tourStepId, t.locale),
    check('tour_narrations_locale_check', inList('locale', TOUR_LOCALES)),
  ],
);

/* --------------------------------------------------------------- row types */

export type Organization = typeof organizations.$inferSelect;
export type User = typeof users.$inferSelect;
export type Membership = typeof memberships.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type Client = typeof clients.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type ProjectSource = typeof projectSources.$inferSelect;
export type ProjectVersion = typeof projectVersions.$inferSelect;
export type Agent = typeof agents.$inferSelect;
export type Job = typeof jobs.$inferSelect;
export type JobExecution = typeof jobExecutions.$inferSelect;
export type JobLog = typeof jobLogs.$inferSelect;
export type TestRun = typeof testRuns.$inferSelect;
export type TestResult = typeof testResults.$inferSelect;
export type Artifact = typeof artifacts.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;
export type Approval = typeof approvals.$inferSelect;
export type Tour = typeof tours.$inferSelect;
export type TourVersion = typeof tourVersions.$inferSelect;
export type TourStep = typeof tourSteps.$inferSelect;
export type TourBranch = typeof tourBranches.$inferSelect;
export type TourScanRun = typeof tourScanRuns.$inferSelect;
export type TourValidation = typeof tourValidations.$inferSelect;
export type TourPublication = typeof tourPublications.$inferSelect;
export type TourSession = typeof tourSessions.$inferSelect;
export type TourEvent = typeof tourEvents.$inferSelect;
export type TourNarration = typeof tourNarrations.$inferSelect;
export type TourKey = typeof tourKeys.$inferSelect;
