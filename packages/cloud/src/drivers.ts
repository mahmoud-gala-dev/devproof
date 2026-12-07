import { LocalFsStore, S3Store, type ArtifactStore } from '@devproof/storage';

export type QueueDriverName = 'local' | 'redis';
export type StorageDriverName = 'local' | 's3';

export interface DriverReport {
  name: string;
  /** True only when this driver actually ran in this environment. */
  ran: boolean;
  detail: string;
}

export class DriverUnavailableError extends Error {
  readonly code = 'DRIVER_UNAVAILABLE';
  constructor(driver: string, detail: string) {
    super(`${driver} driver is not available: ${detail}`);
    this.name = 'DriverUnavailableError';
  }
}

/**
 * Redis/BullMQ is written against the same queue contract, but the packages are
 * not installed here and no Redis server is running, so it reports itself
 * unavailable instead of pretending to work. The local SQL queue does the work.
 */
export async function loadRedisQueue(): Promise<{ available: false; detail: string } | { available: true; module: unknown }> {
  try {
    const moduleName = 'bullmq';
    const loaded = (await import(/* @vite-ignore */ moduleName)) as unknown;
    return { available: true, module: loaded };
  } catch (error) {
    return { available: false, detail: `bullmq/ioredis are not installed in this workspace (${error instanceof Error ? error.message.split('\n')[0] : String(error)})` };
  }
}

export function createStorageDriver(name: StorageDriverName, config: { root: string; bucket?: string; region?: string }): ArtifactStore {
  if (name === 'local') return new LocalFsStore(config.root);
  // The S3 driver exists and speaks the same interface; without a bucket and
  // credentials it must not be used, and it never silently falls back.
  if (!config.bucket) throw new DriverUnavailableError('s3', 'no bucket configured (S3_BUCKET)');
  return new S3Store({ bucket: config.bucket, region: config.region ?? 'us-east-1' });
}

export async function describeDrivers(config: { queue: QueueDriverName; storage: StorageDriverName }): Promise<DriverReport[]> {
  const reports: DriverReport[] = [];
  if (config.queue === 'local') {
    reports.push({ name: 'queue:local', ran: true, detail: 'Postgres-backed queue used by the API and the agent claim loop' });
  } else {
    const redis = await loadRedisQueue();
    reports.push({
      name: 'queue:redis',
      ran: false,
      detail: redis.available ? 'bullmq is installed but no Redis server is reachable in this environment' : redis.detail,
    });
  }
  if (config.storage === 'local') {
    reports.push({ name: 'storage:local', ran: true, detail: 'content-addressed local filesystem store' });
  } else {
    reports.push({ name: 'storage:s3', ran: false, detail: 'S3 driver is written against the same interface but no bucket or credentials are configured here' });
  }
  return reports;
}
