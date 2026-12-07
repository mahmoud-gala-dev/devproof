import { and, eq, sql } from 'drizzle-orm';
import { Redis } from 'ioredis';
import type { Database } from '@devproof/database';
import { jobExecutions, jobs } from '@devproof/database';
import { SqlJobQueue } from './sql-queue.js';
import type { EnqueueInput, FailInput, JobQueue, JobRecord } from './types.js';

export interface RedisQueueOptions {
  url: string;
  /** Key prefix so several deployments can share one Redis server. */
  prefix?: string;
}

/**
 * Redis-backed queue. Postgres stays the record of what a job is and what
 * happened to it; Redis holds the ordering and the claim, so a claim is one
 * atomic command (`LMOVE`) instead of a table scan with row locks.
 *
 * - pending:    a list of job ids waiting to be claimed, oldest on the right
 * - processing: a list of ids a worker has claimed but not finished, so a crash
 *               leaves the id visible instead of losing it
 * - delayed:    a sorted set of ids whose retry is not due yet, scored by the
 *               epoch millisecond they become claimable again
 *
 * bullmq is deliberately not used: it models a queue whose consumer executes the
 * job inside the worker process, and DevProof's consumer is a separate agent that
 * pulls over HTTP and reports back later. Using it here would mean a second,
 * unused queue next to this one.
 */
export class RedisJobQueue implements JobQueue {
  readonly driver = 'redis' as const;
  private readonly redis: Redis;
  private readonly sql: SqlJobQueue;
  private readonly pending: string;
  private readonly processing: string;
  private readonly delayed: string;

  constructor(
    private readonly db: Database,
    options: RedisQueueOptions,
  ) {
    this.sql = new SqlJobQueue(db);
    this.redis = new Redis(options.url, { maxRetriesPerRequest: 2, lazyConnect: false });
    const prefix = options.prefix ?? 'devproof:jobs';
    this.pending = `${prefix}:pending`;
    this.processing = `${prefix}:processing`;
    this.delayed = `${prefix}:delayed`;
  }

  /** Live check: a Redis that is down must not report itself as the running queue. */
  async ping(): Promise<{ ok: boolean; detail: string }> {
    try {
      const reply = await this.redis.ping();
      return { ok: reply === 'PONG', detail: `PING answered ${reply}` };
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message : 'redis unreachable' };
    }
  }

  async depth(): Promise<{ pending: number; processing: number; delayed: number }> {
    const [pending, processing, delayed] = await Promise.all([
      this.redis.llen(this.pending),
      this.redis.llen(this.processing),
      this.redis.zcard(this.delayed),
    ]);
    return { pending, processing, delayed };
  }

  async close(): Promise<void> {
    await this.redis.quit().catch(() => this.redis.disconnect());
  }

  async enqueue(input: EnqueueInput): Promise<{ job: JobRecord; created: boolean }> {
    const result = await this.sql.enqueue(input);
    if (result.created) {
      const dueAt = result.job.scheduledAt.getTime();
      if (dueAt > Date.now() + 1000) await this.redis.zadd(this.delayed, dueAt, result.job.id);
      else await this.redis.lpush(this.pending, result.job.id);
    }
    return result;
  }

  async claimNext(workerId: string): Promise<JobRecord | null> {
    await this.promoteDue();
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const id = await this.redis.lmove(this.pending, this.processing, 'RIGHT', 'LEFT');
      if (!id) return null;
      const claimed = await this.markRunning(id, workerId);
      if (claimed) return claimed;
      // The row is no longer claimable (cancelled, already running, or gone).
      await this.redis.lrem(this.processing, 0, id);
    }
    return null;
  }

  async progress(jobId: string, percent: number): Promise<void> {
    await this.sql.progress(jobId, percent);
  }

  async complete(jobId: string): Promise<void> {
    await this.sql.complete(jobId);
    await this.redis.lrem(this.processing, 0, jobId);
  }

  async fail(jobId: string, input: FailInput): Promise<JobRecord> {
    const record = await this.sql.fail(jobId, input);
    await this.redis.lrem(this.processing, 0, jobId);
    if (record.status === 'RETRYING') await this.redis.zadd(this.delayed, record.scheduledAt.getTime(), jobId);
    return record;
  }

  async cancel(jobId: string, actorUserId: string | null): Promise<void> {
    await this.sql.cancel(jobId, actorUserId);
    await this.redis.lrem(this.pending, 0, jobId);
    await this.redis.lrem(this.processing, 0, jobId);
    await this.redis.zrem(this.delayed, jobId);
  }

  /** Move delayed ids whose time has come back into the pending list. */
  private async promoteDue(): Promise<void> {
    const due = await this.redis.zrangebyscore(this.delayed, '-inf', Date.now(), 'LIMIT', 0, 100);
    for (const id of due) {
      const removed = await this.redis.zrem(this.delayed, id);
      if (removed === 1) await this.redis.rpush(this.pending, id);
    }
  }

  private async markRunning(jobId: string, workerId: string): Promise<JobRecord | null> {
    const now = new Date();
    const [row] = await this.db
      .update(jobs)
      .set({ status: 'RUNNING', attempts: sql`${jobs.attempts} + 1`, startedAt: now, updatedAt: now })
      .where(and(eq(jobs.id, jobId), eq(jobs.status, 'QUEUED')))
      .returning();
    if (!row) return null;
    await this.db
      .insert(jobExecutions)
      .values({ jobId: row.id, attempt: row.attempts, status: 'RUNNING' })
      .onConflictDoNothing();
    void workerId;
    return {
      id: row.id,
      organizationId: row.organizationId,
      projectId: row.projectId,
      versionId: row.versionId,
      type: row.type as JobRecord['type'],
      status: row.status as JobRecord['status'],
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
}
