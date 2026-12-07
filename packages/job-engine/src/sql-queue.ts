import { and, eq, sql } from 'drizzle-orm';
import type { Database } from '@devproof/database';
import { jobExecutions, jobs } from '@devproof/database';
import type { JobStatus, JobType } from '@devproof/shared-types';
import type { EnqueueInput, FailInput, JobQueue, JobRecord } from './types.js';

function toRecord(row: typeof jobs.$inferSelect): JobRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    projectId: row.projectId,
    versionId: row.versionId,
    type: row.type as JobType,
    status: row.status as JobStatus,
    priority: row.priority,
    attempts: row.attempts,
    maxAttempts: row.maxAttempts,
    progress: row.progress,
    payload: row.payload ?? {},
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    scheduledAt: row.scheduledAt,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * SQL-backed queue. Works on both PostgreSQL targets. Claiming uses
 * `FOR UPDATE SKIP LOCKED` so several workers can pull from the same table
 * without handing the same job to two of them.
 */
export class SqlJobQueue implements JobQueue {
  readonly driver = 'sql' as const;

  constructor(private readonly db: Database) {}

  async enqueue(input: EnqueueInput): Promise<{ job: JobRecord; created: boolean }> {
    const key = input.idempotencyKey ?? null;
    if (key) {
      const [existing] = await this.db
        .select()
        .from(jobs)
        .where(and(eq(jobs.projectId, input.projectId), eq(jobs.type, input.type), eq(jobs.idempotencyKey, key)))
        .limit(1);
      if (existing) return { job: toRecord(existing), created: false };
    }

    try {
      const [row] = await this.db
        .insert(jobs)
        .values({
          organizationId: input.organizationId,
          projectId: input.projectId,
          versionId: input.versionId ?? null,
          type: input.type,
          executionEnvironment: input.executionEnvironment ?? 'LOCAL',
          priority: input.priority ?? 5,
          payload: input.payload ?? {},
          idempotencyKey: key,
          createdBy: input.createdBy ?? null,
          timeoutSeconds: input.timeoutSeconds ?? 900,
          maxAttempts: input.maxAttempts ?? 3,
          status: 'QUEUED',
        })
        .returning();
      if (!row) throw new Error('failed to enqueue job');
      return { job: toRecord(row), created: true };
    } catch (error) {
      // A concurrent insert with the same idempotency key wins; return that job.
      if (key) {
        const [existing] = await this.db
          .select()
          .from(jobs)
          .where(and(eq(jobs.projectId, input.projectId), eq(jobs.type, input.type), eq(jobs.idempotencyKey, key)))
          .limit(1);
        if (existing) return { job: toRecord(existing), created: false };
      }
      throw error;
    }
  }

  async claimNext(workerId: string): Promise<JobRecord | null> {
    const result = await this.db.execute(sql`
      update ${jobs}
         set status = 'RUNNING',
             attempts = ${jobs.attempts} + 1,
             started_at = now(),
             updated_at = now()
       where ${jobs.id} = (
         select ${jobs.id} from ${jobs}
          where ${jobs.status} = 'QUEUED'
            and ${jobs.executionEnvironment} = 'LOCAL'
            and ${jobs.scheduledAt} <= now()
          order by ${jobs.priority} asc, ${jobs.scheduledAt} asc
          limit 1
          for update skip locked
       )
      returning ${jobs.id}
    `);
    const first = (result as unknown as { rows?: Array<{ id: string }> }).rows?.[0];
    if (!first) return null;
    const [row] = await this.db.select().from(jobs).where(eq(jobs.id, first.id)).limit(1);
    if (!row) return null;
    await this.db
      .insert(jobExecutions)
      .values({ jobId: row.id, attempt: row.attempts, status: 'RUNNING' })
      .onConflictDoNothing();
    void workerId;
    return toRecord(row);
  }

  async progress(jobId: string, percent: number): Promise<void> {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    await this.db
      .update(jobs)
      .set({ progress: clamped, updatedAt: new Date() })
      .where(eq(jobs.id, jobId));
  }

  async complete(jobId: string): Promise<void> {
    const now = new Date();
    await this.db
      .update(jobs)
      .set({ status: 'COMPLETED', progress: 100, completedAt: now, updatedAt: now })
      .where(eq(jobs.id, jobId));
    await this.db
      .update(jobExecutions)
      .set({ status: 'COMPLETED', endedAt: now, exitCode: 0 })
      .where(and(eq(jobExecutions.jobId, jobId), eq(jobExecutions.status, 'RUNNING')));
  }

  async fail(jobId: string, input: FailInput): Promise<JobRecord> {
    const [row] = await this.db.select().from(jobs).where(eq(jobs.id, jobId)).limit(1);
    if (!row) throw new Error('job not found');
    const now = new Date();
    const willRetry = input.retryable && row.attempts < row.maxAttempts;
    const backoffSeconds = Math.min(300, 15 * 2 ** Math.max(0, row.attempts - 1));
    const [updated] = await this.db
      .update(jobs)
      .set({
        status: willRetry ? 'RETRYING' : 'FAILED',
        errorCode: input.code,
        errorMessage: input.message.slice(0, 2000),
        completedAt: willRetry ? null : now,
        scheduledAt: willRetry ? new Date(now.getTime() + backoffSeconds * 1000) : row.scheduledAt,
        updatedAt: now,
      })
      .where(eq(jobs.id, jobId))
      .returning();
    await this.db
      .update(jobExecutions)
      .set({ status: 'FAILED', endedAt: now, errorCode: input.code, errorMessage: input.message.slice(0, 2000) })
      .where(and(eq(jobExecutions.jobId, jobId), eq(jobExecutions.status, 'RUNNING')));
    if (!updated) throw new Error('failed to update job');
    return toRecord(updated);
  }

  async cancel(jobId: string, actorUserId: string | null): Promise<void> {
    const now = new Date();
    await this.db
      .update(jobs)
      .set({ status: 'CANCELLED', completedAt: now, updatedAt: now })
      .where(and(eq(jobs.id, jobId), sql`${jobs.status} in ('QUEUED','RETRYING','WAITING_APPROVAL')`));
    void actorUserId;
  }
}
