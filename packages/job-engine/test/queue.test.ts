import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase, runMigrations, schema, type DatabaseHandle } from '@devproof/database';
import { hashPassword } from '@devproof/security';
import { JobService, SqlJobQueue } from '@devproof/job-engine';

let handle: DatabaseHandle;
let orgId: string;
let userId: string;
let projectId: string;
let service: JobService;
let queue: SqlJobQueue;

beforeAll(async () => {
  handle = await createDatabase({ url: 'pglite://memory', memory: true });
  await runMigrations(handle);
  const [org] = await handle.db.insert(schema.organizations).values({ name: 'Jobs Org', slug: 'jobs-org' }).returning();
  const [user] = await handle.db
    .insert(schema.users)
    .values({ email: 'jobs@test.local', name: 'Jobs', passwordHash: await hashPassword('test-password-1234') })
    .returning();
  orgId = org!.id;
  userId = user!.id;
  const [project] = await handle.db
    .insert(schema.projects)
    .values({ organizationId: orgId, key: 'job-project', name: 'Job Project', createdBy: userId })
    .returning();
  projectId = project!.id;
  service = new JobService(handle.db);
  queue = new SqlJobQueue(handle.db);
});

afterAll(async () => {
  await handle.close();
});

/** Clear anything left queued by an earlier test so each case claims its own job. */
async function drainQueue(): Promise<void> {
  for (let i = 0; i < 50; i += 1) {
    const next = await queue.claimNext('drain');
    if (!next) return;
    await queue.complete(next.id);
  }
}

describe('job queue', () => {
  beforeEach(async () => {
    await drainQueue();
  });

  it('enqueues once per idempotency key', async () => {
    const first = await service.enqueue({ organizationId: orgId, projectId, type: 'UNIT_TEST', idempotencyKey: 'run-1' });
    const second = await service.enqueue({ organizationId: orgId, projectId, type: 'UNIT_TEST', idempotencyKey: 'run-1' });
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.job.id).toBe(first.job.id);
    expect(first.job.status).toBe('QUEUED');
  });

  it('allows the same key for a different job type', async () => {
    const analysis = await service.enqueue({ organizationId: orgId, projectId, type: 'PROJECT_ANALYSIS', idempotencyKey: 'run-1' });
    expect(analysis.created).toBe(true);
  });

  it('claims a job, records an attempt and completes it', async () => {
    const { job } = await service.enqueue({ organizationId: orgId, projectId, type: 'E2E_TEST', idempotencyKey: 'claim-1' });
    const claimed = await queue.claimNext('worker-1');
    expect(claimed).not.toBeNull();
    expect(claimed!.id).toBe(job.id);
    expect(claimed!.status).toBe('RUNNING');
    expect(claimed!.attempts).toBe(1);

    await queue.progress(job.id, 40);
    expect((await service.get(orgId, job.id)).progress).toBe(40);

    await queue.complete(job.id);
    const done = await service.get(orgId, job.id);
    expect(done.status).toBe('COMPLETED');
    expect(done.progress).toBe(100);
    expect(done.completedAt).not.toBeNull();
  });

  it('retries a retryable failure and fails permanently after the last attempt', async () => {
    const { job } = await service.enqueue({
      organizationId: orgId,
      projectId,
      type: 'RESPONSIVE_TEST',
      idempotencyKey: 'fail-1',
      maxAttempts: 2,
    });
    await queue.claimNext('worker-1');
    const retrying = await queue.fail(job.id, { code: 'TIMEOUT', message: 'timed out', retryable: true });
    expect(retrying.status).toBe('RETRYING');
    expect(retrying.attempts).toBe(1);

    await handle.db.execute(sql`update jobs set status = 'QUEUED', scheduled_at = now() - interval '1 second' where id = ${job.id}`);
    await queue.claimNext('worker-1');
    const failed = await queue.fail(job.id, { code: 'TIMEOUT', message: 'timed out again', retryable: true });
    expect(failed.status).toBe('FAILED');
    expect(failed.errorCode).toBe('TIMEOUT');
  });

  it('cancels a queued job and leaves a completed job alone', async () => {
    const { job } = await service.enqueue({ organizationId: orgId, projectId, type: 'VIDEO_RECORDING', idempotencyKey: 'cancel-1' });
    await queue.cancel(job.id, userId);
    expect((await service.get(orgId, job.id)).status).toBe('CANCELLED');

    const done = await service.enqueue({ organizationId: orgId, projectId, type: 'SCREENSHOT_CAPTURE', idempotencyKey: 'cancel-2' });
    await queue.claimNext('worker-1');
    await queue.complete(done.job.id);
    await queue.cancel(done.job.id, userId);
    expect((await service.get(orgId, done.job.id)).status).toBe('COMPLETED');
  });

  it('reports queue depth for the dashboard', async () => {
    const summary = await service.summary(orgId);
    expect(summary.queued).toBeGreaterThanOrEqual(0);
    expect(summary.failed).toBeGreaterThanOrEqual(1);
  });

  it('writes and reads job logs in order', async () => {
    const { job } = await service.enqueue({ organizationId: orgId, projectId, type: 'PROJECT_ANALYSIS', idempotencyKey: 'logs-1' });
    await service.appendLog(job.id, 'info', 'analysis started');
    await service.appendLog(job.id, 'warn', 'skipped node_modules');
    const logs = await service.logs(orgId, job.id, 0, 10);
    expect(logs.map((row) => row.message)).toEqual(['analysis started', 'skipped node_modules']);
    expect(logs.map((row) => row.seq)).toEqual([1, 2]);
  });
});
