import { describe, expect, it } from 'vitest';
import { describeDrivers, loadRedisQueue } from '@devproof/cloud';

describe('cloud drivers', () => {
  it('reports the local drivers as the ones that ran', async () => {
    const report = await describeDrivers({ queue: 'local', storage: 'local' });
    expect(report.find((item) => item.name === 'queue:local')?.ran).toBe(true);
    expect(report.find((item) => item.name === 'storage:local')?.ran).toBe(true);
  });

  it('never claims the redis or s3 driver ran', async () => {
    const report = await describeDrivers({ queue: 'redis', storage: 's3' });
    expect(report.find((item) => item.name === 'queue:redis')?.ran).toBe(false);
    expect(report.find((item) => item.name === 'storage:s3')?.ran).toBe(false);
  });

  it('reports bullmq as unavailable with the reason instead of throwing', async () => {
    const redis = await loadRedisQueue();
    if (!redis.available) expect(redis.detail.length).toBeGreaterThan(10);
  });
});
