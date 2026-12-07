import { and, desc, eq, sql } from 'drizzle-orm';
import type { Database } from '@devproof/database';
import { jobLogs, jobs, projects } from '@devproof/database';
import type { JobStatus, JobType, Paginated } from '@devproof/shared-types';
import { SqlJobQueue } from './sql-queue.js';
import type { JobQueue } from './types.js';
import type { EnqueueInput, JobRecord } from './types.js';

export interface JobListItem extends JobRecord {
  projectName: string;
  projectKey: string;
}

export interface JobLogRow {
  seq: number;
  level: string;
  message: string;
  createdAt: Date;
}

function mapJob(job: typeof jobs.$inferSelect, projectName: string, projectKey: string): JobListItem {
  return {
    id: job.id,
    organizationId: job.organizationId,
    projectId: job.projectId,
    versionId: job.versionId,
    type: job.type as JobType,
    status: job.status as JobStatus,
    priority: job.priority,
    attempts: job.attempts,
    maxAttempts: job.maxAttempts,
    progress: job.progress,
    payload: job.payload ?? {},
    errorCode: job.errorCode,
    errorMessage: job.errorMessage,
    scheduledAt: job.scheduledAt,
    startedAt: job.startedAt,
    completedAt: job.completedAt,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    projectName,
    projectKey,
  };
}

export class JobService {
  readonly queue: JobQueue;

  constructor(private readonly db: Database, queue?: JobQueue) {
    this.queue = queue ?? new SqlJobQueue(db);
  }

  async enqueue(input: EnqueueInput): Promise<{ job: JobRecord; created: boolean }> {
    const [project] = await this.db
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(
          eq(projects.id, input.projectId),
          eq(projects.organizationId, input.organizationId),
          sql`${projects.deletedAt} is null`,
        ),
      )
      .limit(1);
    if (!project) {
      const error = new Error('Project not found');
      (error as Error & { code?: string }).code = 'NOT_FOUND';
      throw error;
    }
    return this.queue.enqueue(input);
  }

  async list(
    organizationId: string,
    options: {
      page: number;
      pageSize: number;
      status?: JobStatus;
      type?: JobType;
      projectId?: string;
    },
  ): Promise<Paginated<JobListItem>> {
    const filters = [eq(jobs.organizationId, organizationId)];
    if (options.status) filters.push(eq(jobs.status, options.status));
    if (options.type) filters.push(eq(jobs.type, options.type));
    if (options.projectId) filters.push(eq(jobs.projectId, options.projectId));
    const where = and(...filters);

    const [countRow] = await this.db.select({ value: sql<number>`count(*)::int` }).from(jobs).where(where);
    const total = countRow?.value ?? 0;

    const rows = await this.db
      .select({ job: jobs, projectName: projects.name, projectKey: projects.key })
      .from(jobs)
      .innerJoin(projects, eq(projects.id, jobs.projectId))
      .where(where)
      .orderBy(desc(jobs.createdAt))
      .limit(options.pageSize)
      .offset((options.page - 1) * options.pageSize);

    return {
      items: rows.map(({ job, projectName, projectKey }) => mapJob(job, projectName, projectKey)),
      page: options.page,
      pageSize: options.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / options.pageSize)),
    };
  }

  async get(organizationId: string, jobId: string): Promise<JobListItem> {
    const [row] = await this.db
      .select({ job: jobs, projectName: projects.name, projectKey: projects.key })
      .from(jobs)
      .innerJoin(projects, eq(projects.id, jobs.projectId))
      .where(and(eq(jobs.id, jobId), eq(jobs.organizationId, organizationId)))
      .limit(1);
    if (!row) {
      const error = new Error('Job not found');
      (error as Error & { code?: string }).code = 'NOT_FOUND';
      throw error;
    }
    return mapJob(row.job, row.projectName, row.projectKey);
  }

  async cancel(organizationId: string, jobId: string, actorUserId: string): Promise<void> {
    const job = await this.get(organizationId, jobId);
    await this.queue.cancel(job.id, actorUserId);
  }

  async logs(organizationId: string, jobId: string, afterSeq: number, limit: number): Promise<JobLogRow[]> {
    await this.get(organizationId, jobId);
    return this.db
      .select({ seq: jobLogs.seq, level: jobLogs.level, message: jobLogs.message, createdAt: jobLogs.createdAt })
      .from(jobLogs)
      .where(and(eq(jobLogs.jobId, jobId), sql`${jobLogs.seq} > ${afterSeq}`))
      .orderBy(jobLogs.seq)
      .limit(limit);
  }

  async appendLog(jobId: string, level: 'debug' | 'info' | 'warn' | 'error', message: string): Promise<void> {
    const [row] = await this.db
      .select({ next: sql<number>`coalesce(max(${jobLogs.seq}), 0) + 1` })
      .from(jobLogs)
      .where(eq(jobLogs.jobId, jobId));
    await this.db
      .insert(jobLogs)
      .values({ jobId, seq: row?.next ?? 1, level, message: message.slice(0, 4000) })
      .onConflictDoNothing();
  }

  async summary(organizationId: string): Promise<{ queued: number; running: number; failed: number }> {
    const [row] = await this.db
      .select({
        queued: sql<number>`count(*) filter (where ${jobs.status} in ('QUEUED','RETRYING'))::int`,
        running: sql<number>`count(*) filter (where ${jobs.status} = 'RUNNING')::int`,
        failed: sql<number>`count(*) filter (where ${jobs.status} = 'FAILED')::int`,
      })
      .from(jobs)
      .where(eq(jobs.organizationId, organizationId));
    return row ?? { queued: 0, running: 0, failed: 0 };
  }
}
