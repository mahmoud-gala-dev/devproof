import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { schema } from '@devproof/database';
import { sha256Hex } from '@devproof/sync';
import { authHeaders, createTestContext, type TestContext } from './helpers.js';

let ctx: TestContext;
let projectId: string;
let portalId: string;
let token = '';
let accessId = '';
let screenshotArtifactId = '';
let logArtifactId = '';
let fileId = '';
const snapshotHash = sha256Hex('approved-screenshot-bytes');

const base64 = (text: string) => Buffer.from(text, 'utf8').toString('base64');

async function push(cookie: string, items: Array<Record<string, unknown>>) {
  return ctx.app.inject({
    method: 'POST',
    url: '/api/v1/synchronization/push',
    headers: authHeaders(cookie),
    payload: { projectId, items },
  });
}

async function approve(cookie: string, hash: string): Promise<string> {
  const created = await ctx.app.inject({
    method: 'POST',
    url: `/api/v1/projects/${projectId}/approvals`,
    headers: authHeaders(cookie),
    payload: {
      operation: 'SHARE_DOCUMENTATION',
      description: 'Share this delivery with the client',
      contentHashes: [hash],
      requestingModule: 'client-portal',
    },
  });
  expect([200, 201]).toContain(created.statusCode);
  const approvalId = created.json().id;
  const approved = await ctx.app.inject({
    method: 'POST',
    url: `/api/v1/approvals/${approvalId}/approve`,
    headers: authHeaders(cookie),
    payload: { comment: 'Approved for the client' },
  });
  expect(approved.statusCode).toBe(200);
  return approvalId;
}

beforeAll(async () => {
  ctx = await createTestContext();
  const client = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/clients',
    headers: authHeaders(ctx.ownerCookie),
    payload: { name: 'Nile Retail', company: 'Nile LLC' },
  });
  const project = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/projects',
    headers: authHeaders(ctx.ownerCookie),
    payload: { name: 'Nile Storefront', type: 'WEB_APP', clientId: client.json().id, sources: [{ kind: 'LOCAL_DIRECTORY', locator: 'E:\\projects\\nile' }] },
  });
  projectId = project.json().id;

  const shot = await push(ctx.ownerCookie, [
    {
      externalKey: 'shot-home',
      kind: 'SCREENSHOT',
      sha256: snapshotHash,
      byteSize: 24,
      version: 1,
      mimeType: 'image/png',
      originalName: 'home.png',
      dataBase64: base64('approved-screenshot-bytes'),
    },
  ]);
  screenshotArtifactId = shot.json().items[0].artifactId;

  const log = await push(ctx.ownerCookie, [
    {
      externalKey: 'run-log',
      kind: 'LOG',
      sha256: sha256Hex('internal-log-bytes'),
      byteSize: 19,
      version: 1,
      mimeType: 'text/plain',
      originalName: 'run.log',
      dataBase64: base64('internal-log-bytes'),
    },
  ]);
  logArtifactId = log.json().items[0].artifactId;
});

afterAll(async () => {
  await ctx.app.close();
  await ctx.handle.close();
});

describe('client portal', () => {
  it('creates a draft portal that cannot be opened yet', async () => {
    const created = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/portals`,
      headers: authHeaders(ctx.ownerCookie),
      payload: {
        title: 'Nile Storefront delivery',
        companyName: 'Nile Retail Group',
        accentColor: '#22c55e',
        introduction: 'The storefront is ready for review.',
        features: [{ title: 'Checkout', description: 'Card and wallet checkout with receipts.' }],
        deliveryNotes: 'Handover call on Thursday.',
        contactEmail: 'ops@nile.example',
        locale: 'en',
      },
    });
    expect([200, 201]).toContain(created.statusCode);
    portalId = created.json().id;
    expect(created.json().state).toBe('DRAFT');

    const issued = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/client-portals/${portalId}/access`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { label: 'Nile ops' },
    });
    token = issued.json().token;
    accessId = issued.json().accessId;
    expect(token).toBeTruthy();

    const opened = await ctx.app.inject({ method: 'GET', url: `/api/portal/${token}` });
    expect(opened.statusCode).toBe(403);
    expect(opened.json().error.code).toBe('NOT_PUBLISHED');
  });

  it('refuses to publish anything that is not approved', async () => {
    const refused = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/client-portals/${portalId}/publish`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { artifactIds: [screenshotArtifactId] },
    });
    expect(refused.statusCode).toBe(400);
    expect(refused.json().error.details[0].reason).toBe('NOT_APPROVED');
  });

  it('never publishes an internal log even when an approval covers its hash', async () => {
    await approve(ctx.ownerCookie, sha256Hex('internal-log-bytes'));
    const result = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/client-portals/${portalId}/publish`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { artifactIds: [logArtifactId] },
    });
    expect(result.statusCode).toBe(400);
    expect(result.json().error.details[0].reason).toBe('KIND_NOT_CLIENT_VISIBLE');
  });

  it('publishes approved content and opens for the client', async () => {
    await approve(ctx.ownerCookie, snapshotHash);
    const published = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/client-portals/${portalId}/publish`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { artifactIds: [screenshotArtifactId], labels: { [screenshotArtifactId]: 'Home screen' } },
    });
    expect(published.statusCode).toBe(200);
    expect(published.json().published).toHaveLength(1);

    const opened = await ctx.app.inject({ method: 'GET', url: `/api/portal/${token}` });
    expect(opened.statusCode).toBe(200);
    const body = opened.json();
    expect(body.portal).toMatchObject({ title: 'Nile Storefront delivery', companyName: 'Nile Retail Group', accentColor: '#22c55e' });
    expect(body.files).toHaveLength(1);
    expect(body.files[0]).toMatchObject({ section: 'screenshots', label: 'Home screen', sha256: snapshotHash });
    fileId = body.files[0].id;

    // The payload must never carry internal detail.
    const raw = opened.body;
    for (const leak of ['storageKey', 'storage_key', 'E:\\\\projects', 'apiKey', 'passwordHash', 'organizationId']) {
      expect(raw).not.toContain(leak);
    }
  });

  it('serves the approved snapshot, not the live artifact, after the content changes', async () => {
    await push(ctx.ownerCookie, [
      {
        externalKey: 'shot-home',
        kind: 'SCREENSHOT',
        sha256: sha256Hex('regenerated-screenshot-bytes'),
        byteSize: 28,
        version: 2,
        mimeType: 'image/png',
        originalName: 'home.png',
        dataBase64: base64('regenerated-screenshot-bytes'),
      },
    ]);
    const file = await ctx.app.inject({ method: 'GET', url: `/api/portal/${token}/file/${fileId}` });
    expect(file.statusCode).toBe(200);
    expect(file.headers['x-content-sha256']).toBe(snapshotHash);
    expect(file.body).toBe('approved-screenshot-bytes');
  });

  it('never publishes a recording to a portal, even when an approval covers its hash', async () => {
    const recording = await push(ctx.ownerCookie, [
      {
        externalKey: 'tour-replay',
        kind: 'OTHER',
        sha256: sha256Hex('recording-bytes'),
        byteSize: 15,
        version: 1,
        mimeType: 'application/json',
        originalName: 'replay.json',
        dataBase64: base64('recording-bytes'),
      },
    ]);
    const recordingArtifactId = recording.json().items[0].artifactId;
    await approve(ctx.ownerCookie, sha256Hex('recording-bytes'));

    const refused = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/client-portals/${portalId}/publish`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { artifactIds: [recordingArtifactId] },
    });
    expect(refused.statusCode).toBe(400);
    expect(refused.json().error.details[0].reason).toBe('KIND_NOT_CLIENT_VISIBLE');

    // The client cannot reach it by guessing the artifact id either.
    const direct = await ctx.app.inject({ method: 'GET', url: `/api/portal/${token}/file/${recordingArtifactId}` });
    expect(direct.statusCode).not.toBe(200);
    expect(direct.body).not.toContain('recording-bytes');
  });

  it('serves no file bytes through an expired or a revoked link', async () => {
    const issued = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/client-portals/${portalId}/access`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { label: 'expiring link' },
    });
    const shortToken = issued.json().token;
    const shortAccessId = issued.json().accessId;

    await ctx.handle.db
      .update(schema.portalAccesses)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(schema.portalAccesses.id, shortAccessId));
    const expired = await ctx.app.inject({ method: 'GET', url: `/api/portal/${shortToken}/file/${fileId}` });
    expect(expired.statusCode).toBe(403);
    expect(expired.json().error.code).toBe('ACCESS_EXPIRED');
    expect(expired.body).not.toContain('approved-screenshot-bytes');

    await ctx.handle.db.update(schema.portalAccesses).set({ expiresAt: null }).where(eq(schema.portalAccesses.id, shortAccessId));
    const revoked = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/client-portals/${portalId}/access/${shortAccessId}/revoke`,
      headers: authHeaders(ctx.ownerCookie),
      payload: {},
    });
    expect(revoked.statusCode).toBe(200);
    const after = await ctx.app.inject({ method: 'GET', url: `/api/portal/${shortToken}/file/${fileId}` });
    expect(after.statusCode).toBe(403);
    expect(after.json().error.code).toBe('ACCESS_REVOKED');
    expect(after.body).not.toContain('approved-screenshot-bytes');
  });

  it('requires the password before serving anything, and remembers a correct one', async () => {
    const set = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/client-portals/${portalId}`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { password: 'nile-portal-2026' },
    });
    expect(set.statusCode).toBe(200);
    expect(set.json().hasPassword).toBe(true);

    const gated = await ctx.app.inject({ method: 'GET', url: `/api/portal/${token}` });
    expect(gated.statusCode).toBe(401);
    expect(gated.json().requiresPassword).toBe(true);

    const wrong = await ctx.app.inject({ method: 'POST', url: `/api/portal/${token}/unlock`, payload: { password: 'wrong-password' } });
    expect(wrong.statusCode).toBe(401);

    const right = await ctx.app.inject({ method: 'POST', url: `/api/portal/${token}/unlock`, payload: { password: 'nile-portal-2026' } });
    expect(right.statusCode).toBe(200);
    const cookie = String(right.headers['set-cookie']).split(';')[0]!;
    const opened = await ctx.app.inject({ method: 'GET', url: `/api/portal/${token}`, headers: { cookie } });
    expect(opened.statusCode).toBe(200);
  });

  it('returns 403 for an expired link and for a revoked link', async () => {
    await ctx.handle.db.update(schema.portalAccesses).set({ expiresAt: new Date(Date.now() - 60_000) }).where(eq(schema.portalAccesses.id, accessId));
    const expired = await ctx.app.inject({ method: 'GET', url: `/api/portal/${token}` });
    expect(expired.statusCode).toBe(403);
    expect(expired.json().error.code).toBe('ACCESS_EXPIRED');

    await ctx.handle.db.update(schema.portalAccesses).set({ expiresAt: null }).where(eq(schema.portalAccesses.id, accessId));
    const revoked = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/client-portals/${portalId}/access/${accessId}/revoke`,
      headers: authHeaders(ctx.ownerCookie),
      payload: {},
    });
    expect(revoked.statusCode).toBe(200);
    const after = await ctx.app.inject({ method: 'GET', url: `/api/portal/${token}` });
    expect(after.statusCode).toBe(403);
    expect(after.json().error.code).toBe('ACCESS_REVOKED');
  });

  it('refuses a revoked portal and an unknown token', async () => {
    const fresh = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/client-portals/${portalId}/access`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { label: 'second link' },
    });
    const secondToken = fresh.json().token;
    const ok = await ctx.app.inject({ method: 'POST', url: `/api/portal/${secondToken}/unlock`, payload: { password: 'nile-portal-2026' } });
    const cookie = String(ok.headers['set-cookie']).split(';')[0]!;
    expect((await ctx.app.inject({ method: 'GET', url: `/api/portal/${secondToken}`, headers: { cookie } })).statusCode).toBe(200);

    await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/client-portals/${portalId}/revoke`,
      headers: authHeaders(ctx.ownerCookie),
      payload: {},
    });
    const revoked = await ctx.app.inject({ method: 'GET', url: `/api/portal/${secondToken}`, headers: { cookie } });
    expect(revoked.statusCode).toBe(403);
    expect(revoked.json().error.code).toBe('PORTAL_REVOKED');

    const unknown = await ctx.app.inject({ method: 'GET', url: '/api/portal/not-a-real-token-at-all' });
    expect(unknown.statusCode).toBe(404);
  });

  it('logs every granted and denied attempt', async () => {
    const visits = await ctx.app.inject({ method: 'GET', url: `/api/v1/client-portals/${portalId}/visits`, headers: authHeaders(ctx.ownerCookie) });
    expect(visits.statusCode).toBe(200);
    const outcomes = visits.json().items.map((row: { outcome: string; reason: string | null }) => `${row.outcome}:${row.reason ?? ''}`);
    expect(outcomes).toContain('GRANTED:');
    expect(outcomes).toContain('DENIED:NOT_PUBLISHED');
    expect(outcomes).toContain('DENIED:PASSWORD_INVALID');
    expect(outcomes).toContain('DENIED:ACCESS_EXPIRED');
    expect(outcomes).toContain('DENIED:PORTAL_REVOKED');
  });

  it('keeps another organization out of the portal entirely', async () => {
    const list = await ctx.app.inject({ method: 'GET', url: '/api/v1/client-portals', headers: authHeaders(ctx.outsiderCookie) });
    expect(list.json().items).toHaveLength(0);
    const one = await ctx.app.inject({ method: 'GET', url: `/api/v1/client-portals/${portalId}`, headers: authHeaders(ctx.outsiderCookie) });
    expect(one.statusCode).toBe(404);
    const issue = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/client-portals/${portalId}/access`,
      headers: authHeaders(ctx.outsiderCookie),
      payload: {},
    });
    expect(issue.statusCode).toBe(404);
  });
});
