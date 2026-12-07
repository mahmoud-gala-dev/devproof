import { z } from 'zod';
import { JOB_STATUSES, JOB_TYPES } from '@devproof/shared-types';
import { uuidSchema } from './common.js';

export const createJobSchema = z.object({
  projectId: uuidSchema,
  versionId: uuidSchema.optional(),
  type: z.enum(JOB_TYPES),
  priority: z.number().int().min(0).max(9).default(5),
  /** Optional caller-supplied key. Combined with project, version and type it makes enqueueing idempotent. */
  idempotencyKey: z.string().trim().min(1).max(120).optional(),
  /** Operation-specific input. The agent validates it against the job registry before running anything. */
  payload: z.record(z.unknown()).optional(),
});

export const jobQuerySchema = z.object({
  status: z.enum(JOB_STATUSES).optional(),
  type: z.enum(JOB_TYPES).optional(),
  projectId: uuidSchema.optional(),
});

export const jobLogQuerySchema = z.object({
  afterSeq: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

export type CreateJobInput = z.infer<typeof createJobSchema>;
