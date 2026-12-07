import type { JobStatus, JobType } from '@devproof/shared-types';

export interface JobRecord {
  id: string;
  organizationId: string;
  projectId: string;
  versionId: string | null;
  type: JobType;
  status: JobStatus;
  priority: number;
  attempts: number;
  maxAttempts: number;
  progress: number;
  payload: Record<string, unknown>;
  errorCode: string | null;
  errorMessage: string | null;
  scheduledAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface EnqueueInput {
  organizationId: string;
  projectId: string;
  versionId?: string | null;
  type: JobType;
  priority?: number;
  payload?: Record<string, unknown>;
  idempotencyKey?: string | null;
  createdBy?: string | null;
  timeoutSeconds?: number;
  maxAttempts?: number;
  /** CLOUD jobs are executed by the API itself and are never offered to a local agent. */
  executionEnvironment?: 'LOCAL' | 'CLOUD';
}

export interface FailInput {
  code: string;
  message: string;
  retryable: boolean;
}

/**
 * The queue contract every driver implements. Redis/BullMQ in Part 2 becomes
 * another implementation of this interface; no caller changes.
 */
export interface JobQueue {
  readonly driver: 'sql' | 'redis';
  enqueue(input: EnqueueInput): Promise<{ job: JobRecord; created: boolean }>;
  claimNext(workerId: string): Promise<JobRecord | null>;
  progress(jobId: string, percent: number): Promise<void>;
  complete(jobId: string): Promise<void>;
  fail(jobId: string, input: FailInput): Promise<JobRecord>;
  cancel(jobId: string, actorUserId: string | null): Promise<void>;
}
