import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { schema } from '@devproof/database';
import { createTestContext, authHeaders, type TestContext } from './helpers.js';

let ctx: TestContext;
let projectId = '';
let agentToken = '';

beforeAll(async () => {
  ctx = await createTestContext();
  const project = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/projects',
    headers: authHeaders(ctx.ownerCookie),
    payload: { name: 'Cloud Job Target', type: 'WEB_APP', status: 'ACTIVE' },
  });
  projectId = project.json().id;
  const code = await ctx.app.inject({ method: 'POST', url: '/api/v1/agents/pairing-codes', headers: authHeaders(ctx.ownerCookie), payload: {} });
  const pair = await ctx.app.inject({
    method: 'POST',
    url: '/api/agent/pair',
    payload: { code: code.json().code, name: 'cloud-agent', platform: 'linux', version: '0.1.0' },
  });
  agentToken = pair.json().agentToken;
});

afterAll(async () => {
  await ctx.app.close();
  await ctx.handle.close();
});

async function enqueue(type: string, payload: Record<string, unknown> = {}) {
  return ctx.app.inject({
    method: 'POST',
    url: '/api/v1/jobs',
    headers: authHeaders(ctx.ownerCookie),
    payload: { projectId, type, payload },
  });
}

describe('server-executed job types', () => {
  it('delivers a notification in process and completes the job', async () => {
    const response = await enqueue('NOTIFICATION_DELIVERY', { title: 'Delivery started', body: 'run 1' });
    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.cloudRun.status).toBe('COMPLETED');
    expect(body.job.status).toBe('COMPLETED');

    const list = await ctx.app.inject({ method: 'GET', url: '/api/v1/notifications?page=1&pageSize=10', headers: authHeaders(ctx.ownerCookie) });
    const titles = list.json().items.map((item: { title: string }) => item.title);
    expect(titles).toContain('Delivery started');
  });

  it('records artifact sync entries and reports the count', async () => {
    const stored = await ctx.app.artifacts.put({
      data: Buffer.from('artifact-bytes', 'utf8'),
      originalName: 'note.txt',
      mimeType: 'text/plain',
      projectId,
      kind: 'DOCUMENT',
    });
    await ctx.handle.db.insert(schema.artifacts).values({
      organizationId: ctx.orgId,
      projectId,
      kind: 'DOCUMENT',
      mimeType: stored.mimeType,
      byteSize: stored.byteSize,
      sha256: stored.sha256,
      storageKey: stored.storageKey,
      originalName: 'note.txt',
    });

    const response = await enqueue('ARTIFACT_SYNC');
    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.cloudRun.status).toBe('COMPLETED');
    expect(body.cloudRun.result.synced).toBe(1);

    const records = await ctx.handle.db
      .select()
      .from(schema.syncRecords)
      .where(and(eq(schema.syncRecords.organizationId, ctx.orgId), eq(schema.syncRecords.projectId, projectId)));
    expect(records.length).toBe(1);
    expect(records[0]!.state).toBe('SYNCED');
  });

  it('fails AI analysis honestly when no provider is configured', async () => {
    const response = await enqueue('AI_ANALYSIS', { operation: 'ANALYZE_PROJECT', data: '12 tests passed, 0 failed', label: 'tests' });
    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.cloudRun.status).toBe('FAILED');
    expect(body.job.status).toBe('FAILED');
    expect(body.cloudRun.summary).toContain('not configured');
  });

  it('never hands a cloud job to a local agent', async () => {
    const [row] = await ctx.handle.db
      .insert(schema.jobs)
      .values({
        organizationId: ctx.orgId,
        projectId,
        type: 'REPORT_GENERATION',
        status: 'QUEUED',
        executionEnvironment: 'CLOUD',
        payload: {},
      })
      .returning();

    const claim = await ctx.app.inject({ method: 'POST', url: '/api/agent/jobs/claim', headers: { authorization: `Bearer ${agentToken}` } });
    const claimed = claim.statusCode === 204 ? null : claim.json()?.job ?? null;
    expect(claimed).toBeNull();

    const [after] = await ctx.handle.db.select().from(schema.jobs).where(eq(schema.jobs.id, row!.id));
    expect(after!.status).toBe('QUEUED');
    expect(after!.attempts).toBe(0);
  });
});
