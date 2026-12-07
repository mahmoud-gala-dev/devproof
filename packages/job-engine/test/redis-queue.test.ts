import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, runMigrations, schema, type DatabaseHandle } from '@devproof/database';
import { hashPassword } from '@devproof/security';
import { createJobQueue, type RedisJobQueue } from '@devproof/job-engine';
import { Redis } from 'ioredis';

/**
 * These tests need a real Redis server; they prove the redis driver moves a job
 * through Redis and not just through Postgres. Set DEVPROOF_TEST_REDIS_URL to
 * point at another server. When no server answers, the suite says so and skips
 * instead of pretending the driver was exercised.
 */
const REDIS_URL = process.env.DEVPROOF_TEST_REDIS_URL ?? 'redis://127.0.0.1:6379';
const PREFIX = 'devproof:test-jobs';
const PENDING = `${PREFIX}:pending`;
const PROCESSING = `${PREFIX}:processing`;
const DELAYED = `${PREFIX}:delayed`;

let reachable = false;
const probe = new Redis(REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1, retryStrategy: () => null });
try {
  await probe.connect();
  reachable = (await probe.ping()) === 'PONG';
} catch {
  reachable = false;
} finally {
  probe.disconnect();
}

let handle: DatabaseHandle;
let orgId = '';
let userId = '';
let projectId = '';
let queue: RedisJobQueue;
let redis: Redis;

beforeAll(async () => {
  if (!reachable) return;
  handle = await createDatabase({ url: 'pglite://memory', memory: true });
  await runMigrations(handle);
  const [org] = await handle.db.insert(schema.organizations).values({ name: 'Redis Org', slug: 'redis-org' }).returning();
  const [user] = await handle.db
    .insert(schema.users)
    .values({ email: 'redis@test.local', name: 'Redis', passwordHash: await hashPassword('test-password-1234') })
    .returning();
  orgId = org!.id;
  userId = user!.id;
  const [project] = await handle.db
    .insert(schema.projects)
    .values({ organizationId: orgId, key: 'redis-project', name: 'Redis Project', createdBy: userId })
    .returning();
  projectId = project!.id;
  queue = createJobQueue(handle.db, { driver: 'redis', redisUrl: REDIS_URL, prefix: PREFIX }) as RedisJobQueue;
  redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 2 });
});

afterAll(async () => {
  if (!reachable) return;
  await redis.del(PENDING, PROCESSING, DELAYED);
  await redis.quit();
  await queue.close();
  await handle.close();
});

async function clearLists(): Promise<void> {
  await redis.del(PENDING, PROCESSING, DELAYED);
}

describe.skipIf(!reachable)('redis queue driver', () => {
  it('says plainly that it is the redis driver', () => {
    expect(queue.driver).toBe('redis');
  });

  it('reports a live PING', async () => {
    const pinged = await queue.ping();
    expect(pinged.ok).toBe(true);
    expect(pinged.detail).toContain('PONG');
  });

  it('puts a queued job into Redis and takes it out again on claim', async () => {
    await clearLists();
    const { job, created } = await queue.enqueue({
      organizationId: orgId,
      projectId,
      type: 'SCREENSHOT_CAPTURE',
      payload: { baseUrl: 'http://localhost:3000', viewport: { width: 1440, height: 900 } },
      createdBy: userId,
      executionEnvironment: 'LOCAL',
    });
    expect(created).toBe(true);
    expect(await redis.lrange(PENDING, 0, -1)).toEqual([job.id]);

    const claimed = await queue.claimNext('test-worker');
    expect(claimed?.id).toBe(job.id);
    expect(claimed?.status).toBe('RUNNING');
    expect(await redis.llen(PENDING)).toBe(0);
    expect(await redis.lrange(PROCESSING, 0, -1)).toEqual([job.id]);

    const [row] = await handle.db.select().from(schema.jobs).where(eq(schema.jobs.id, job.id)).limit(1);
    expect(row?.status).toBe('RUNNING');
    expect(row?.attempts).toBe(1);

    await queue.complete(job.id);
    expect(await redis.llen(PROCESSING)).toBe(0);
    const [done] = await handle.db.select().from(schema.jobs).where(eq(schema.jobs.id, job.id)).limit(1);
    expect(done?.status).toBe('COMPLETED');
  });

  it('reports the depth it really holds', async () => {
    await clearLists();
    for (let index = 0; index < 3; index += 1) {
      await queue.enqueue({ organizationId: orgId, projectId, type: 'SCREENSHOT_CAPTURE', payload: {}, createdBy: userId });
    }
    expect(await queue.depth()).toEqual({ pending: 3, processing: 0, delayed: 0 });
    await queue.claimNext('test-worker');
    expect(await queue.depth()).toEqual({ pending: 2, processing: 1, delayed: 0 });
  });

  it('drops a cancelled job out of Redis', async () => {
    await clearLists();
    const { job } = await queue.enqueue({ organizationId: orgId, projectId, type: 'SCREENSHOT_CAPTURE', payload: {}, createdBy: userId });
    expect(await redis.llen(PENDING)).toBe(1);
    await queue.cancel(job.id, userId);
    expect(await redis.llen(PENDING)).toBe(0);
    expect(await queue.claimNext('test-worker')).toBeNull();
  });
});

describe.skipIf(reachable)('redis queue driver without a server', () => {
  it('cannot be exercised here', () => {
    // Reaching this line means no redis-server answered at REDIS_URL, so the
    // redis driver was not proven in this environment. That is reported, not hidden.
    expect(reachable).toBe(false);
  });
});
