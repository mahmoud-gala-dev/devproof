import { access, constants, mkdir } from 'node:fs/promises';
import { eq, sql } from 'drizzle-orm';
import { jobs } from '@devproof/database';
import type { AppInstance } from '../types.js';

/**
 * Liveness answers "is the process up". Readiness answers "can it do its work":
 * database reachable, artifact storage writable, queue reachable when the redis
 * driver is selected. A readiness failure names the component that failed.
 */
export async function healthRoutes(app: AppInstance): Promise<void> {
  app.get('/health', async () => {
    let database: 'ok' | 'error' = 'ok';
    try {
      await app.db.execute('select 1' as never);
    } catch {
      database = 'error';
    }
    return {
      status: database === 'ok' ? 'ok' : 'degraded',
      database,
      version: '0.1.0',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  });

  app.get('/health/ready', async (_request, reply) => {
    const checks: Record<string, { ok: boolean; detail: string }> = {};

    try {
      await app.db.execute('select 1' as never);
      checks.database = { ok: true, detail: 'select 1 answered' };
    } catch (error) {
      checks.database = { ok: false, detail: error instanceof Error ? error.message : 'database unreachable' };
    }

    try {
      // Report the driver that is actually storing artifacts, and prove it answers.
      if (app.artifacts.driver === 's3') {
        await app.artifacts.list('__health__/');
        checks.storage = { ok: true, detail: `s3 driver, bucket ${app.env.S3_BUCKET ?? '(unset)'} answered a list` };
      } else {
        await mkdir(app.env.ARTIFACT_ROOT, { recursive: true });
        await access(app.env.ARTIFACT_ROOT, constants.W_OK);
        checks.storage = { ok: true, detail: 'local-fs driver, artifact root writable' };
      }
    } catch (error) {
      checks.storage = { ok: false, detail: error instanceof Error ? error.message : `${app.artifacts.driver} store unreachable` };
    }

    try {
      const queue = app.services.jobs.queue;
      if (queue.driver === 'redis') {
        const pinged = await (queue as unknown as { ping(): Promise<{ ok: boolean; detail: string }> }).ping();
        if (!pinged.ok) throw new Error(pinged.detail);
        checks.queue = { ok: true, detail: `redis driver, ${pinged.detail}` };
      } else {
        const [row] = await app.db
          .select({ queued: sql<number>`count(*)::int` })
          .from(jobs)
          .where(eq(jobs.status, 'QUEUED'));
        checks.queue = { ok: true, detail: `sql driver, ${row?.queued ?? 0} job(s) queued` };
      }
    } catch (error) {
      checks.queue = { ok: false, detail: error instanceof Error ? error.message : 'queue unreachable' };
    }

    const ready = Object.values(checks).every((check) => check.ok);
    return reply.status(ready ? 200 : 503).send({
      status: ready ? 'ready' : 'not-ready',
      checks,
      drivers: { queue: app.services.jobs.queue.driver, storage: app.artifacts.driver },
      version: '0.1.0',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });
}
