import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestContext, authHeaders, type TestContext } from './helpers.js';

let ctx: TestContext;
let projectId = '';
let agentToken = '';
let agentId = '';

beforeAll(async () => {
  ctx = await createTestContext();
  const project = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/projects',
    headers: authHeaders(ctx.ownerCookie),
    payload: { name: 'Analysis Target', type: 'WEB_APP', status: 'ACTIVE' },
  });
  projectId = project.json().id;

  const code = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/agents/pairing-codes',
    headers: authHeaders(ctx.ownerCookie),
    payload: {},
  });
  const pair = await ctx.app.inject({
    method: 'POST',
    url: '/api/agent/pair',
    payload: { code: code.json().code, name: 'analysis-agent', platform: 'linux', version: '0.1.0' },
  });
  agentToken = pair.json().agentToken;
  agentId = pair.json().agentId;
  await ctx.app.inject({
    method: 'POST',
    url: `/api/v1/agents/${agentId}/folders`,
    headers: authHeaders(ctx.ownerCookie),
    payload: { path: await mkdtemp(path.join(tmpdir(), 'devproof-analysis-api-')) },
  });
});

afterAll(async () => {
  await ctx.app.close();
  await ctx.handle.close();
});

const sampleReport = {
  rootPath: '/tmp/example',
  generatedAt: new Date().toISOString(),
  mode: 'STATIC' as const,
  durationMs: 42,
  technologies: [{ name: 'React', category: 'FRAMEWORK' as const, confidence: 1, evidence: [{ file: 'package.json' }] }],
  dependencies: [{ name: 'react', version: '^18.3.1', dev: false, manifest: 'package.json' }],
  scripts: { test: 'vitest run' },
  structure: { name: 'example', type: 'dir' as const, children: [] },
  routes: [{ method: 'GET', path: '/api/health', file: 'src/server.ts', line: 3, framework: 'fastify' }],
  pages: ['pages/index.tsx'],
  verifiedFindings: [
    {
      code: 'NO_LOCKFILE',
      title: 'Dependencies are not locked',
      detail: 'No lockfile found.',
      severity: 'MEDIUM' as const,
      source: 'STATIC' as const,
      evidence: [{ file: 'package.json' }],
    },
  ],
  inferredFindings: [],
  stats: { files: 12, directories: 3, truncated: false, skipped: ['node_modules'] },
  limits: ['Static analysis only: no project script, build or test was executed.'],
};

async function enqueueAndComplete(payloadReport: unknown): Promise<string> {
  const job = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/jobs',
    headers: authHeaders(ctx.ownerCookie),
    payload: { projectId, type: 'PROJECT_ANALYSIS' },
  });
  const jobId = job.json().job.id as string;
  const result = await ctx.app.inject({
    method: 'POST',
    url: `/api/agent/jobs/${jobId}/result`,
    headers: { authorization: `Bearer ${agentToken}` },
    payload: {
      outcome: 'COMPLETED',
      summary: 'analyzed 12 files',
      result: { projectId, analysis: payloadReport },
    },
  });
  expect(result.statusCode).toBe(204);
  return jobId;
}

describe('analysis persistence', () => {
  it('returns 404 before any analysis exists', async () => {
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/analysis`,
      headers: authHeaders(ctx.ownerCookie),
    });
    expect(response.statusCode).toBe(404);
  });

  it('stores the report an agent returns and serves it back', async () => {
    await enqueueAndComplete(sampleReport);
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/analysis`,
      headers: authHeaders(ctx.ownerCookie),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.mode).toBe('STATIC');
    expect(body.technologyCount).toBe(1);
    expect(body.routeCount).toBe(1);
    expect(body.issueCount).toBe(1);
    expect(body.report.routes[0]).toMatchObject({ method: 'GET', path: '/api/health', line: 3 });
    expect(body.report.limits[0]).toContain('no project script');
  });

  it('keeps history and does not overwrite earlier runs', async () => {
    await enqueueAndComplete({ ...sampleReport, technologies: [], routeCount: 0 });
    const history = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/analysis/history`,
      headers: authHeaders(ctx.ownerCookie),
    });
    expect(history.statusCode).toBe(200);
    expect(history.json().items.length).toBe(2);
  });

  it('does not persist anything for a BLOCKED result', async () => {
    const before = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/analysis/history`,
      headers: authHeaders(ctx.ownerCookie),
    });
    const job = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/jobs',
      headers: authHeaders(ctx.ownerCookie),
      payload: { projectId, type: 'PROJECT_ANALYSIS' },
    });
    await ctx.app.inject({
      method: 'POST',
      url: `/api/agent/jobs/${job.json().job.id}/result`,
      headers: { authorization: `Bearer ${agentToken}` },
      payload: { outcome: 'BLOCKED', summary: 'folder not authorized', result: { projectId, analysis: sampleReport } },
    });
    const after = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/analysis/history`,
      headers: authHeaders(ctx.ownerCookie),
    });
    expect(after.json().items.length).toBe(before.json().items.length);
  });
});
