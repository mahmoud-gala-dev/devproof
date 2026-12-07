import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema } from '@devproof/database';
import { createTestContext, authHeaders, type TestContext } from './helpers.js';

let ctx: TestContext;
let projectId = '';
let agentToken = '';
let workflowId = '';

const sampleReport = {
  rootPath: '/tmp/example',
  generatedAt: new Date().toISOString(),
  mode: 'STATIC' as const,
  durationMs: 40,
  technologies: [{ name: 'React', category: 'FRAMEWORK' as const, confidence: 1, evidence: [{ file: 'package.json' }] }],
  dependencies: [{ name: 'react', version: '^18.3.1', dev: false, manifest: 'package.json' }],
  scripts: { test: 'vitest run' },
  structure: { name: 'example', type: 'dir' as const, children: [] },
  routes: [{ method: 'GET', path: '/api/health', file: 'src/server.ts', line: 3, framework: 'fastify' }],
  pages: ['pages/index.tsx'],
  verifiedFindings: [],
  inferredFindings: [],
  stats: { files: 12, directories: 3, truncated: false, skipped: [] },
  limits: ['Static analysis only: no project script, build or test was executed.'],
};

async function addArtifact(kind: string, name: string, body: string) {
  const stored = await ctx.app.artifacts.put({
    data: Buffer.from(body, 'utf8'),
    originalName: name,
    mimeType: kind === 'SCREENSHOT' ? 'image/png' : 'text/plain',
    projectId,
    kind,
  });
  const [row] = await ctx.handle.db
    .insert(schema.artifacts)
    .values({
      organizationId: ctx.orgId,
      projectId,
      kind,
      mimeType: stored.mimeType,
      byteSize: stored.byteSize,
      sha256: stored.sha256,
      storageKey: stored.storageKey,
      originalName: name,
    })
    .returning();
  return row!;
}

beforeAll(async () => {
  ctx = await createTestContext();
  const project = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/projects',
    headers: authHeaders(ctx.ownerCookie),
    payload: { name: 'Delivery Target', type: 'WEB_APP', status: 'ACTIVE' },
  });
  projectId = project.json().id;

  const code = await ctx.app.inject({ method: 'POST', url: '/api/v1/agents/pairing-codes', headers: authHeaders(ctx.ownerCookie), payload: {} });
  const pair = await ctx.app.inject({
    method: 'POST',
    url: '/api/agent/pair',
    payload: { code: code.json().code, name: 'workflow-agent', platform: 'linux', version: '0.1.0' },
  });
  agentToken = pair.json().agentToken;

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
    payload: { outcome: 'COMPLETED', summary: 'analyzed 12 files', result: { projectId, analysis: sampleReport } },
  });
  expect(result.statusCode).toBe(204);
});

afterAll(async () => {
  await ctx.app.close();
  await ctx.handle.close();
});

describe('delivery workflow', () => {
  it('creates the ten steps and fails honestly when the evidence is missing', async () => {
    const created = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/workflows`,
      headers: authHeaders(ctx.ownerCookie),
      payload: {},
    });
    expect(created.statusCode).toBe(200);
    workflowId = created.json().id;
    expect(created.json().steps).toHaveLength(10);
    expect(created.json().steps[0].key).toBe('verify_project_version');

    const run = await ctx.app.inject({ method: 'POST', url: `/api/v1/workflows/${workflowId}/run`, headers: authHeaders(ctx.ownerCookie) });
    expect(run.statusCode).toBe(200);
    const body = run.json();
    expect(body.status).toBe('FAILED');
    expect(body.deliveryComplete).toBe(false);
    const first = body.steps.find((step: { key: string }) => step.key === 'verify_project_version');
    expect(first.status).toBe('FAILED');
    expect(first.error).toContain('no project version recorded');
    const second = body.steps.find((step: { key: string }) => step.key === 'verify_test_results');
    expect(second.status).toBe('BLOCKED');
    expect(second.error).toBe('blocked by verify_project_version');
  });

  it('resumes from the failed step once the evidence exists and stops at the approval gate', async () => {
    const version = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/versions`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { label: 'v1.0.0' },
    });
    expect(version.statusCode).toBe(201);

    await ctx.handle.db.insert(schema.testRuns).values({
      organizationId: ctx.orgId,
      projectId,
      kind: 'UNIT',
      status: 'PASSED',
      totalTests: 5,
      passed: 5,
      failed: 0,
    });
    await addArtifact('SCREENSHOT', 'home.png', 'fake-png-bytes');
    await addArtifact('VIDEO', 'walkthrough.txt', 'fake-video-bytes');

    const retried = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/workflows/${workflowId}/steps/verify_project_version/retry`,
      headers: authHeaders(ctx.ownerCookie),
    });
    expect(retried.statusCode).toBe(200);
    const body = retried.json();
    const byKey = Object.fromEntries(body.steps.map((step: { key: string; status: string; detail: string | null }) => [step.key, step]));
    expect(byKey.verify_project_version.status).toBe('COMPLETED');
    expect(byKey.verify_test_results.status).toBe('COMPLETED');
    expect(byKey.collect_screenshots.status).toBe('COMPLETED');
    expect(byKey.collect_video_recordings.status).toBe('COMPLETED');
    expect(byKey.generate_documentation.status).toBe('COMPLETED');
    expect(byKey.generate_report.status).toBe('COMPLETED');
    expect(byKey.prepare_client_presentation.status).toBe('COMPLETED');
    expect(byKey.request_human_approval.status).toBe('WAITING');
    expect(byKey.publish_approved_content.status).toBe('PENDING');
    expect(body.status).toBe('WAITING_APPROVAL');
    expect(body.deliveryComplete).toBe(false);
  });

  it('binds publishing to the approved content hashes', async () => {
    const approvals = await ctx.app.services.approvals.list(ctx.orgId, projectId);
    const pending = approvals.find((row) => row.status === 'PENDING')!;
    await ctx.app.services.approvals.approve(ctx.orgId, pending.id, null, 'approved for delivery');

    const approved = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/workflows/${workflowId}/steps/request_human_approval/retry`,
      headers: authHeaders(ctx.ownerCookie),
    });
    expect(approved.statusCode).toBe(200);
    const delivered = approved.json();
    expect(delivered.status).toBe('COMPLETED');
    expect(delivered.deliveryComplete).toBe(true);
    expect(delivered.steps.filter((step: { status: string }) => step.status === 'COMPLETED')).toHaveLength(10);
    const delivery = delivered.steps.find((step: { key: string }) => step.key === 'generate_delivery_url');
    expect(delivery.detail).toContain('delivery url /p/');

    // Content that appears after the approval is not covered by its hashes.
    const late = await addArtifact('SCREENSHOT', 'late.png', 'late-png-bytes');
    const refused = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/workflows/${workflowId}/steps/publish_approved_content/retry`,
      headers: authHeaders(ctx.ownerCookie),
    });
    const blocked = refused.json();
    const publish = blocked.steps.find((step: { key: string }) => step.key === 'publish_approved_content');
    // Publishing covers nothing it cannot prove: it names the uncovered file
    // and asks for an approval of that file alone.
    expect(publish.status).toBe('WAITING');
    expect(publish.detail).toContain('late.png');
    expect(publish.detail).toContain('no approved content hash');
    expect(blocked.deliveryComplete).toBe(false);

    const open = (await ctx.app.services.approvals.list(ctx.orgId, projectId)).filter((row) => row.status === 'PENDING');
    expect(open).toHaveLength(1);
    expect(open[0]!.contentHashes).toEqual([late.sha256]);

    // Deciding that approval resumes the waiting run by itself, with no manual retry.
    const decided = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/approvals/${open[0]!.id}/approve`,
      headers: authHeaders(ctx.ownerCookie),
      payload: {},
    });
    expect(decided.statusCode).toBe(200);
    const finished = await ctx.app.inject({ method: 'GET', url: `/api/v1/workflows/${workflowId}`, headers: authHeaders(ctx.ownerCookie) });
    expect(finished.json().status).toBe('COMPLETED');
    expect(finished.json().deliveryComplete).toBe(true);
    const published = finished.json().steps.find((step: { key: string }) => step.key === 'publish_approved_content');
    expect(published.detail).toContain('published');
  });

  it('hides the workflow from another organization', async () => {
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/workflows/${workflowId}`,
      headers: authHeaders(ctx.outsiderCookie),
    });
    expect(response.statusCode).toBe(404);
  });
});
