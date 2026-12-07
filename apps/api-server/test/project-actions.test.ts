import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema } from '@devproof/database';
import { authHeaders, createTestContext, OWNER_EMAIL, type TestContext } from './helpers.js';

/**
 * The dashboard actions queue work for the paired local agent. The two things that
 * must never happen are: a job queued with nobody to claim it, and a payload the
 * agent's handler cannot read. Both are checked here.
 */
let ctx: TestContext;
let projectId = '';
let agentToken = '';

beforeAll(async () => {
  ctx = await createTestContext();
  const [owner] = await ctx.handle.db.select().from(schema.users).where(eq(schema.users.email, OWNER_EMAIL)).limit(1);
  const [project] = await ctx.handle.db
    .insert(schema.projects)
    .values({ organizationId: ctx.orgId, key: 'actions-project', name: 'Actions Project', createdBy: owner!.id })
    .returning();
  projectId = project!.id;
});

afterAll(async () => {
  await ctx.app.close();
  await ctx.handle.close();
});

async function pairAgent(): Promise<void> {
  const codeResponse = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/agents/pairing-codes',
    headers: authHeaders(ctx.ownerCookie),
    payload: {},
  });
  const pair = await ctx.app.inject({
    method: 'POST',
    url: '/api/agent/pair',
    payload: { code: codeResponse.json().code, name: 'workstation', platform: 'linux', version: '0.1.0' },
  });
  expect(pair.statusCode).toBe(200);
  agentToken = pair.json().agentToken as string;
}

describe('dashboard actions', () => {
  it('refuses to queue a test run when no agent is paired, and says why', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/test-runs`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { kind: 'E2E', baseUrl: 'http://localhost:3000' },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.message).toContain('No local agent is paired and online');
  });

  it('refuses a browser run without the app URL', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/test-runs`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { kind: 'E2E' },
    });
    expect(response.statusCode).toBe(400);
  });

  it('refuses a unit run without a folder path', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/test-runs`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { kind: 'UNIT' },
    });
    expect(response.statusCode).toBe(400);
  });

  it('queues an E2E run with the payload the local agent reads once an agent is online', async () => {
    await pairAgent();
    const response = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/test-runs`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { kind: 'E2E', baseUrl: 'http://localhost:3000', routes: ['/', '/login'] },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.agent.name).toBe('workstation');

    const [row] = await ctx.handle.db.select().from(schema.jobs).where(eq(schema.jobs.id, body.job.id)).limit(1);
    expect(row?.type).toBe('E2E_TEST');
    expect(row?.executionEnvironment).toBe('LOCAL');
    expect(row?.payload).toEqual({ baseUrl: 'http://localhost:3000', routes: ['/', '/login'] });
  });

  it('queues a screenshot capture with a viewport the agent handler accepts', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/captures`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { baseUrl: 'http://localhost:3000', width: 1280, height: 720, fullPage: false, scenario: 'home' },
    });
    expect(response.statusCode).toBe(201);
    const [row] = await ctx.handle.db.select().from(schema.jobs).where(eq(schema.jobs.id, response.json().job.id)).limit(1);
    expect(row?.type).toBe('SCREENSHOT_CAPTURE');
    expect(row?.payload).toEqual({
      baseUrl: 'http://localhost:3000',
      viewport: { width: 1280, height: 720 },
      fullPage: false,
      scenario: 'home',
    });
  });

  it('lets the paired agent claim the queued job', async () => {
    const claim = await ctx.app.inject({
      method: 'GET',
      url: '/api/agent/jobs/next',
      headers: { authorization: `Bearer ${agentToken}` },
    });
    expect(claim.statusCode).toBe(200);
    const job = claim.json().job as { type: string; payload: Record<string, unknown> } | null;
    expect(job).not.toBeNull();
    expect(['E2E_TEST', 'SCREENSHOT_CAPTURE']).toContain(job!.type);
  });

  it('refuses again when the only agent has gone offline', async () => {
    await ctx.handle.db
      .update(schema.agents)
      .set({ lastSeenAt: new Date(Date.now() - 10 * 60_000) })
      .where(eq(schema.agents.organizationId, ctx.orgId));
    const response = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/captures`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { baseUrl: 'http://localhost:3000' },
    });
    expect(response.statusCode).toBe(409);
  });
});
