import type { Database } from '@devproof/database';
import type { JobQueue } from './types.js';
import { SqlJobQueue } from './sql-queue.js';
import { RedisJobQueue } from './redis-queue.js';

export * from './types.js';
export * from './sql-queue.js';
export * from './redis-queue.js';
export * from './service.js';

export interface JobQueueOptions {
  /** 'local' is the Postgres queue; 'redis' hands ordering and claiming to Redis. */
  driver: 'local' | 'redis';
  redisUrl?: string | undefined;
  prefix?: string | undefined;
}

/** The one place a queue driver is chosen, so the API and the agent service agree. */
export function createJobQueue(db: Database, options: JobQueueOptions): JobQueue {
  if (options.driver === 'redis') {
    if (!options.redisUrl) throw new Error('QUEUE_DRIVER=redis requires REDIS_URL');
    return new RedisJobQueue(db, { url: options.redisUrl, prefix: options.prefix });
  }
  return new SqlJobQueue(db);
}
