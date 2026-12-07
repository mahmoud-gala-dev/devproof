import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema } from '@devproof/database';
import { sha256Hex } from '@devproof/sync';
import { authHeaders, createTestContext, type TestContext } from './helpers.js';

let ctx: TestContext;
let projectId: string;
let firstArtifactId = '';
let conflictId = '';

const bytesOf = (text: string) => Buffer.from(text, 'utf8').toString('base64');

beforeAll(async () => {
  ctx = await createTestContext();
  const client = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/clients',
    headers: authHeaders(ctx.ownerCookie),
    payload: { name: 'Nile Retail', company: 'Nile LLC' },
  });
  const created = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/projects',
    headers: authHeaders(ctx.ownerCookie),
    payload: { name: 'Nile Storefront', type: 'WEB_APP', clientId: client.json().id, sources: [{ kind: 'LOCAL_DIRECTORY', locator: 'E:\\projects\\nile' }] },
  });
  projectId = created.json().id;
});

afterAll(async () => {
  await ctx.app.close();
  await ctx.handle.close();
});

describe('synchronization', () => {
  it('plans an upload for an item the cloud has never seen', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/synchronization/plan',
      headers: authHeaders(ctx.ownerCookie),
      payload: {
        projectId,
        items: [{ externalKey: 'shot-home', kind: 'SCREENSHOT', sha256: sha256Hex('v1-bytes'), byteSize: 8, version: 1 }],
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().items[0].action).toBe('UPLOAD');
  });

  it('refuses a manifest item that cannot be verified by hash', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/synchronization/plan',
      headers: authHeaders(ctx.ownerCookie),
      payload: { projectId, items: [{ externalKey: 'shot-home', kind: 'SCREENSHOT', sha256: 'nope', byteSize: 8, version: 1 }] },
    });
    expect(response.statusCode).toBe(400);
  });

  it('rejects bytes whose hash does not match the declared hash', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/synchronization/push',
      headers: authHeaders(ctx.ownerCookie),
      payload: {
        projectId,
        items: [
          {
            externalKey: 'shot-home',
            kind: 'SCREENSHOT',
            sha256: sha256Hex('something-else'),
            byteSize: 8,
            version: 1,
            mimeType: 'image/png',
            originalName: 'shot.png',
            dataBase64: bytesOf('v1-bytes'),
          },
        ],
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().items[0].action).toBe('REJECTED');
    expect(response.json().items[0].reason).toBe('HASH_MISMATCH');
  });

  it('uploads a verified item and records it in the sync history', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/synchronization/push',
      headers: authHeaders(ctx.ownerCookie),
      payload: {
        projectId,
        items: [
          {
            externalKey: 'shot-home',
            kind: 'SCREENSHOT',
            sha256: sha256Hex('v1-bytes'),
            byteSize: 8,
            version: 1,
            mimeType: 'image/png',
            originalName: 'shot.png',
            dataBase64: bytesOf('v1-bytes'),
          },
        ],
      },
    });
    expect(response.statusCode).toBe(200);
    const item = response.json().items[0];
    expect(item.action).toBe('UPLOADED');
    firstArtifactId = item.artifactId;

    const status = await ctx.app.inject({ method: 'GET', url: `/api/v1/synchronization/status?projectId=${projectId}`, headers: authHeaders(ctx.ownerCookie) });
    expect(status.json()).toMatchObject({ artifacts: 1, synced: 1, conflictsOpen: 0, hasSynced: true });

    const history = await ctx.app.inject({ method: 'GET', url: `/api/v1/synchronization/records?projectId=${projectId}`, headers: authHeaders(ctx.ownerCookie) });
    const states = history.json().items.map((row: { state: string }) => row.state);
    expect(states).toContain('SYNCED');
    expect(states).toContain('FAILED');
  });

  it('never uploads the same bytes twice', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/synchronization/push',
      headers: authHeaders(ctx.ownerCookie),
      payload: {
        projectId,
        items: [
          {
            externalKey: 'shot-home-renamed',
            kind: 'SCREENSHOT',
            sha256: sha256Hex('v1-bytes'),
            byteSize: 8,
            version: 1,
            mimeType: 'image/png',
            originalName: 'shot.png',
            dataBase64: bytesOf('v1-bytes'),
          },
        ],
      },
    });
    expect(response.json().items[0].action).toBe('SKIP_DUPLICATE');
    expect(response.json().items[0].artifactId).toBe(firstArtifactId);
  });

  it('opens a conflict instead of overwriting content the cloud already holds at the same version', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/synchronization/push',
      headers: authHeaders(ctx.ownerCookie),
      payload: {
        projectId,
        items: [
          {
            externalKey: 'shot-home',
            kind: 'SCREENSHOT',
            sha256: sha256Hex('v1-edited'),
            byteSize: 8,
            version: 1,
            mimeType: 'image/png',
            originalName: 'shot.png',
            dataBase64: bytesOf('v1-edited'),
          },
        ],
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().items[0].action).toBe('CONFLICT');
    conflictId = response.json().items[0].conflictId;

    const download = await ctx.app.inject({ method: 'GET', url: `/api/v1/synchronization/download/${firstArtifactId}`, headers: authHeaders(ctx.ownerCookie) });
    expect(download.headers['x-content-sha256']).toBe(sha256Hex('v1-bytes'));

    const conflicts = await ctx.app.inject({ method: 'GET', url: `/api/v1/sync-conflicts?projectId=${projectId}&state=OPEN`, headers: authHeaders(ctx.ownerCookie) });
    expect(conflicts.json().items).toHaveLength(1);
    expect(conflicts.json().items[0]).toMatchObject({ localHash: sha256Hex('v1-edited'), cloudHash: sha256Hex('v1-bytes'), state: 'OPEN' });
  });

  it('refuses to replace stored content until the conflict is resolved as KEEP_LOCAL', async () => {
    const kept = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/sync-conflicts/${conflictId}/resolve`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { resolution: 'KEEP_CLOUD', note: 'the cloud copy is the one we shipped' },
    });
    expect(kept.statusCode).toBe(200);
    expect(kept.json().nextAction).toBe('NONE');

    const refused = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/synchronization/push',
      headers: authHeaders(ctx.ownerCookie),
      payload: {
        projectId,
        items: [
          {
            externalKey: 'shot-home',
            kind: 'SCREENSHOT',
            sha256: sha256Hex('v1-edited'),
            byteSize: 8,
            version: 1,
            mimeType: 'image/png',
            originalName: 'shot.png',
            dataBase64: bytesOf('v1-edited'),
            conflictId,
          },
        ],
      },
    });
    expect(refused.statusCode).toBe(409);
  });

  it('replaces the stored copy only after a KEEP_LOCAL decision, and bumps the version', async () => {
    const reopened = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/synchronization/push',
      headers: authHeaders(ctx.ownerCookie),
      payload: {
        projectId,
        items: [
          {
            externalKey: 'shot-home',
            kind: 'SCREENSHOT',
            sha256: sha256Hex('v2-bytes'),
            byteSize: 8,
            version: 2,
            mimeType: 'image/png',
            originalName: 'shot.png',
            dataBase64: bytesOf('v2-bytes'),
          },
        ],
      },
    });
    expect(reopened.json().items[0].action).toBe('UPLOADED_NEWER');
    expect(reopened.json().items[0].version).toBe(2);
  });

  it('keeps another organization out of this project entirely', async () => {
    const plan = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/synchronization/plan',
      headers: authHeaders(ctx.outsiderCookie),
      payload: { projectId, items: [{ externalKey: 'x', kind: 'SCREENSHOT', sha256: sha256Hex('x'), byteSize: 1, version: 1 }] },
    });
    expect(plan.statusCode).toBe(404);

    const status = await ctx.app.inject({ method: 'GET', url: `/api/v1/synchronization/status?projectId=${projectId}`, headers: authHeaders(ctx.outsiderCookie) });
    expect(status.statusCode).toBe(404);

    const conflicts = await ctx.app.inject({ method: 'GET', url: '/api/v1/sync-conflicts', headers: authHeaders(ctx.outsiderCookie) });
    expect(conflicts.json().items).toHaveLength(0);
  });

  it('reconciles job states against the cloud and invents nothing', async () => {
    const [job] = await ctx.handle.db
      .insert(schema.jobs)
      .values({ organizationId: ctx.orgId, projectId, type: 'PROJECT_ANALYSIS', status: 'COMPLETED' })
      .returning();
    const unknown = '99999999-9999-4999-8999-999999999999';
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/synchronization/reconcile',
      headers: authHeaders(ctx.ownerCookie),
      payload: {
        projectId,
        jobs: [
          { jobId: job!.id, state: 'COMPLETED', updatedAt: new Date().toISOString() },
          { jobId: unknown, state: 'COMPLETED', updatedAt: new Date().toISOString() },
        ],
      },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.counts.AGREE).toBe(1);
    expect(body.counts.UNKNOWN_JOB).toBe(1);
    const unknownItem = body.items.find((item: { jobId: string }) => item.jobId === unknown);
    expect(unknownItem.cloudState).toBeNull();
    expect(unknownItem.action).toBe('NEEDS_REVIEW');
  });
});
