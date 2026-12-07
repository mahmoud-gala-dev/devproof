import { z } from 'zod';
import { AGENT_STATUSES, JOB_TYPES, TEST_STATUSES } from '@devproof/shared-types';

export const agentPlatformSchema = z.enum(['linux', 'win32', 'darwin', 'other']);

/** Body of POST /api/agent/pair. The raw pairing code is never stored server-side. */
export const pairRequestSchema = z.object({
  code: z.string().min(4).max(32),
  name: z.string().min(1).max(120),
  platform: agentPlatformSchema.default('other'),
  version: z.string().max(40).default('0.0.0'),
  hostname: z.string().max(120).optional(),
});
export type PairRequest = z.infer<typeof pairRequestSchema>;

export const pairResponseSchema = z.object({
  agentId: z.string().uuid(),
  organizationId: z.string().uuid(),
  agentToken: z.string().min(20),
  heartbeatIntervalSeconds: z.number().int().positive(),
});
export type PairResponse = z.infer<typeof pairResponseSchema>;

export const heartbeatSchema = z.object({
  status: z.enum(AGENT_STATUSES).default('ONLINE'),
  version: z.string().max(40).optional(),
  uptimeSeconds: z.number().int().nonnegative().optional(),
  cpuPercent: z.number().min(0).max(100).optional(),
  memoryUsedMb: z.number().nonnegative().optional(),
  memoryTotalMb: z.number().nonnegative().optional(),
  folderCount: z.number().int().nonnegative().optional(),
  activeJobId: z.string().uuid().nullable().optional(),
  lastError: z.string().max(500).nullable().optional(),
});
export type Heartbeat = z.infer<typeof heartbeatSchema>;

export const heartbeatResponseSchema = z.object({
  serverTime: z.string(),
  nextHeartbeatSeconds: z.number().int().positive(),
  revoked: z.boolean(),
});
export type HeartbeatResponse = z.infer<typeof heartbeatResponseSchema>;

/** A job payload is validated by the registry entry for its type before use. */
export const claimedJobSchema = z.object({
  id: z.string().uuid(),
  type: z.enum(JOB_TYPES),
  projectId: z.string().uuid(),
  versionId: z.string().uuid().nullable(),
  payload: z.record(z.unknown()),
  timeoutSeconds: z.number().int().positive(),
  attempt: z.number().int().nonnegative(),
});
export type ClaimedJob = z.infer<typeof claimedJobSchema>;

export const jobOutcomeSchema = z.enum(['COMPLETED', 'FAILED', 'BLOCKED']);
export type JobOutcome = z.infer<typeof jobOutcomeSchema>;

export const jobResultSchema = z.object({
  outcome: jobOutcomeSchema,
  summary: z.string().max(2000),
  errorCode: z.string().max(80).optional(),
  errorMessage: z.string().max(4000).optional(),
  durationMs: z.number().int().nonnegative().optional(),
  result: z.record(z.unknown()).default({}),
});
export type JobResult = z.infer<typeof jobResultSchema>;

export const agentFolderSchema = z.object({
  id: z.string().uuid(),
  path: z.string(),
  label: z.string().nullable(),
  isPrimary: z.boolean(),
});
export type AgentFolder = z.infer<typeof agentFolderSchema>;

export const agentViewSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  status: z.enum(AGENT_STATUSES),
  platform: z.string(),
  version: z.string().nullable(),
  lastSeenAt: z.string().nullable(),
  pairedAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
  createdAt: z.string(),
  folders: z.array(agentFolderSchema),
  isOnline: z.boolean(),
});
export type AgentView = z.infer<typeof agentViewSchema>;

/**
 * A recorded test result. PASSED is only legal with real execution evidence:
 * an execution id, a zero exit code and a measured duration. This is the schema
 * that makes "a test that did not execute can never be PASSED" true at the edge.
 */
export const testResultRecordSchema = z
  .object({
    name: z.string().min(1),
    status: z.enum(TEST_STATUSES),
    executionId: z.string().min(1).nullable().default(null),
    exitCode: z.number().int().nullable().default(null),
    durationMs: z.number().int().nonnegative().nullable().default(null),
    blockReason: z.string().max(500).nullable().default(null),
    errorMessage: z.string().max(4000).nullable().default(null),
  })
  .superRefine((value, ctx) => {
    if (value.status === 'PASSED') {
      if (!value.executionId) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'PASSED requires an execution id', path: ['executionId'] });
      }
      if (value.exitCode !== 0) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'PASSED requires exit code 0', path: ['exitCode'] });
      }
      if (value.durationMs === null) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'PASSED requires a measured duration', path: ['durationMs'] });
      }
    }
    if (value.status === 'BLOCKED' && !value.blockReason) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'BLOCKED requires a reason', path: ['blockReason'] });
    }
    if (value.status === 'FAILED' && !value.errorMessage) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'FAILED requires an error message', path: ['errorMessage'] });
    }
  });
export type TestResultRecord = z.infer<typeof testResultRecordSchema>;
