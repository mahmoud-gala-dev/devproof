import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { schema, tourPublications, tourVersions } from '@devproof/database';
import { authHeaders, createTestContext, type TestContext } from './helpers.js';

let ctx: TestContext;
let projectId: string;
let tourId: string;
let versionId: string;
let portalId: string;
let contentHash = '';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

async function validation(status: string, hash: string | null) {
  await ctx.handle.db.insert(schema.tourValidations).values({
    organizationId: ctx.orgId,
    tourVersionId: versionId,
    status,
    contentHash: hash,
    checks: [{ id: 'targets-exist', status: 'PASSED', detail: 'ok' }],
    reason: null,
  });
}

async function publish(approvalId?: string) {
  return ctx.app.inject({
    method: 'POST',
    url: `/api/v1/tour-versions/${versionId}/publish`,
    headers: authHeaders(ctx.ownerCookie),
    payload: { portalId, approvalId: approvalId ?? '00000000-0000-4000-8000-000000000000' },
  });
}

async function approvedApproval(hashes: string[]): Promise<string> {
  const created = await ctx.app.inject({
    method: 'POST',
    url: `/api/v1/projects/${projectId}/approvals`,
    headers: authHeaders(ctx.ownerCookie),
    payload: { operation: 'PUBLISH_TOUR', description: 'Publish the tour to the client', contentHashes: hashes, requestingModule: 'tours' },
  });
  expect([200, 201]).toContain(created.statusCode);
  const id = created.json().id;
  const approved = await ctx.app.inject({
    method: 'POST',
    url: `/api/v1/approvals/${id}/approve`,
    headers: authHeaders(ctx.ownerCookie),
    payload: { comment: 'Publish it' },
  });
  expect(approved.statusCode).toBe(200);
  return id;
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
    payload: {
      name: 'Shopfront',
      type: 'WEB_APP',
      clientId: client.json().id,
      sources: [{ kind: 'PUBLIC_WEBSITE', locator: 'https://app.example.test' }],
    },
  });
  projectId = project.json().id;

  const version = await ctx.app.inject({
    method: 'POST',
    url: `/api/v1/projects/${projectId}/versions`,
    headers: authHeaders(ctx.ownerCookie),
    payload: { label: 'v1', notes: 'first build' },
  });
  expect(version.statusCode).toBe(201);

  const tour = await ctx.app.inject({
    method: 'POST',
    url: `/api/v1/projects/${projectId}/tours`,
    headers: authHeaders(ctx.ownerCookie),
    payload: {
      name: 'Welcome tour',
      kind: 'CUSTOMER',
      defaultLocale: 'en',
      steps: [
        {
          position: 1,
          kind: 'EXPLAIN',
          route: '/',
          selector: { primary: '#hero', fallbacks: [] },
          title: { en: 'Welcome', ar: 'أهلاً' },
          description: { en: 'The home page', ar: 'الصفحة الرئيسية' },
        },
      ],
    },
  });
  expect(tour.statusCode).toBe(201);
  tourId = tour.json().tour.id;

  const [row] = await ctx.handle.db.select().from(tourVersions).where(eq(tourVersions.tourId, tourId));
  versionId = row!.id;
  contentHash = row!.contentHash;

  const portal = await ctx.app.inject({
    method: 'POST',
    url: `/api/v1/projects/${projectId}/portals`,
    headers: authHeaders(ctx.ownerCookie),
    payload: { title: 'Shopfront delivery', companyName: 'Nile Retail', locale: 'en' },
  });
  expect([200, 201]).toContain(portal.statusCode);
  portalId = portal.json().id;
});

afterAll(async () => {
  await ctx.app.close();
  await ctx.handle.close();
});

describe('the publish gate', () => {
  it('refuses a version that was never validated', async () => {
    const gate = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/tour-versions/${versionId}/publish-gate`,
      headers: authHeaders(ctx.ownerCookie),
    });
    expect(gate.statusCode).toBe(200);
    expect(gate.json()).toMatchObject({ publishable: false, code: 'NOT_VALIDATED' });

    const refused = await publish();
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error.message).toContain('never been validated');
  });

  it('refuses a version whose latest validation failed', async () => {
    await validation('FAILED', contentHash);
    const refused = await publish();
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error.message).toContain('FAILED');
  });

  it('refuses a version validated at a different content hash', async () => {
    await validation('PASSED', HASH_A);
    const refused = await publish();
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error.message).toContain('changed after it was validated');
  });

  it('refuses a validation that is not bound to any hash', async () => {
    await validation('PASSED', null);
    const refused = await publish();
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error.message).toContain('not bound to a content hash');
  });

  it('refuses when no approval covers this content, then publishes once one does', async () => {
    await validation('PASSED', contentHash);

    const withoutApproval = await publish();
    expect(withoutApproval.statusCode).toBe(409);
    expect(withoutApproval.json().error.message).toContain('approval');

    const approvalId = await approvedApproval([HASH_B]);
    const wrongHash = await publish(approvalId);
    expect(wrongHash.statusCode).toBe(409);
    expect(wrongHash.json().error.message).toContain('does not cover');

    const goodApproval = await approvedApproval([contentHash]);
    const published = await publish(goodApproval);
    expect(published.statusCode).toBe(201);
    expect(published.json().publicationId).toBeTruthy();

    const rows = await ctx.handle.db
      .select()
      .from(tourPublications)
      .where(and(eq(tourPublications.tourVersionId, versionId), eq(tourPublications.portalId, portalId)));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.approvalId).toBe(goodApproval);
    expect(rows[0]!.mode).toBe('LIVE');
  });

  it('refuses again after the tour is edited, until it is validated at the new hash', async () => {
    // A fresh draft, so the edit is allowed and the earlier publication is not involved.
    const draft = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/tours/${tourId}/versions`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { notes: 'second draft' },
    });
    expect([200, 201]).toContain(draft.statusCode);
    const draftVersionId = draft.json().version.id ?? draft.json().versionId;
    const [before] = await ctx.handle.db.select().from(tourVersions).where(eq(tourVersions.id, draftVersionId));

    await ctx.handle.db.insert(schema.tourValidations).values({
      organizationId: ctx.orgId,
      tourVersionId: draftVersionId,
      status: 'PASSED',
      contentHash: before!.contentHash,
      checks: [{ id: 'targets-exist', status: 'PASSED', detail: 'ok' }],
      reason: null,
    });
    const approvalId = await approvedApproval([before!.contentHash]);
    const firstPublish = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/tour-versions/${draftVersionId}/publish`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { portalId, approvalId },
    });
    expect(firstPublish.statusCode).toBe(201);

    // Editing the published version is refused by the model, so the draft path above
    // is the one that can change; here a third draft proves the hash gate itself.
    const third = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/tours/${tourId}/versions`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { notes: 'third draft' },
    });
    const thirdVersionId = third.json().version.id ?? third.json().versionId;
    const [thirdRow] = await ctx.handle.db.select().from(tourVersions).where(eq(tourVersions.id, thirdVersionId));

    await ctx.handle.db.insert(schema.tourValidations).values({
      organizationId: ctx.orgId,
      tourVersionId: thirdVersionId,
      status: 'PASSED',
      contentHash: thirdRow!.contentHash,
      checks: [{ id: 'targets-exist', status: 'PASSED', detail: 'ok' }],
      reason: null,
    });

    const edited = await ctx.app.inject({
      method: 'PUT',
      url: `/api/v1/tour-versions/${thirdVersionId}/steps`,
      headers: authHeaders(ctx.ownerCookie),
      payload: {
        steps: [
          {
            position: 1,
            kind: 'EXPLAIN',
            route: '/',
            selector: { primary: '#hero-2', fallbacks: [] },
            title: { en: 'Welcome again', ar: 'أهلاً تاني' },
            description: { en: 'The home page', ar: 'الصفحة الرئيسية' },
          },
        ],
        branches: [],
        expectedContentHash: thirdRow!.contentHash,
      },
    });
    expect([200, 201]).toContain(edited.statusCode);

    const [afterEdit] = await ctx.handle.db.select().from(tourVersions).where(eq(tourVersions.id, thirdVersionId));
    expect(afterEdit!.contentHash).not.toBe(thirdRow!.contentHash);

    const gate = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/tour-versions/${thirdVersionId}/publish-gate`,
      headers: authHeaders(ctx.ownerCookie),
    });
    expect(gate.json()).toMatchObject({ publishable: false, code: 'HASH_CHANGED' });

    const staleApproval = await approvedApproval([thirdRow!.contentHash]);
    const refused = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/tour-versions/${thirdVersionId}/publish`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { portalId, approvalId: staleApproval },
    });
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error.message).toContain('changed after it was validated');

    await ctx.handle.db.insert(schema.tourValidations).values({
      organizationId: ctx.orgId,
      tourVersionId: thirdVersionId,
      status: 'PASSED',
      contentHash: afterEdit!.contentHash,
      checks: [{ id: 'targets-exist', status: 'PASSED', detail: 'ok' }],
      reason: null,
    });
    const freshApproval = await approvedApproval([afterEdit!.contentHash]);
    const published = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/tour-versions/${thirdVersionId}/publish`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { portalId, approvalId: freshApproval },
    });
    expect(published.statusCode).toBe(201);
  });

  it('records a validation through the API and publishes on it, with no direct insert', async () => {
    const draft = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/tours/${tourId}/versions`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { notes: 'fourth draft' },
    });
    expect([200, 201]).toContain(draft.statusCode);
    const draftVersionId = draft.json().version.id ?? draft.json().versionId;
    const [row] = await ctx.handle.db.select().from(tourVersions).where(eq(tourVersions.id, draftVersionId));

    const recorded = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/tour-versions/${draftVersionId}/validations`,
      headers: authHeaders(ctx.ownerCookie),
      payload: {
        status: 'PASSED',
        contentHash: row!.contentHash,
        checks: [
          { id: 'targets-exist', status: 'PASSED', detail: '1 selector resolved on its route.' },
          { id: 'tooltips-visible', status: 'BLOCKED', detail: 'The tour player was not mounted in this run.' },
        ],
        reason: '1 check(s) skipped: none',
      },
    });
    expect(recorded.statusCode).toBe(201);

    const [stored] = await ctx.handle.db
      .select()
      .from(schema.tourValidations)
      .where(eq(schema.tourValidations.tourVersionId, draftVersionId));
    expect(stored!.status).toBe('PASSED');
    expect(stored!.contentHash).toBe(row!.contentHash);
    expect((stored!.checks as Array<{ id: string }>)[1]!.id).toBe('tooltips-visible');

    const approvalId = await approvedApproval([row!.contentHash]);
    const published = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/tour-versions/${draftVersionId}/publish`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { portalId, approvalId },
    });
    expect(published.statusCode).toBe(201);
  });

  it('refuses to queue a validation when no agent is online', async () => {
    const refused = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/tour-versions/${versionId}/validate`,
      headers: authHeaders(ctx.ownerCookie),
    });
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error.message).toContain('No local agent is paired and online');
  });

  it('records the run when the agent reports it, and then publishing works', async () => {
    // An agent has to be online for the route to queue anything at all.
    const code = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/agents/pairing-codes',
      headers: authHeaders(ctx.ownerCookie),
      payload: {},
    });
    expect([200, 201]).toContain(code.statusCode);
    const paired = await ctx.app.inject({
      method: 'POST',
      url: '/api/agent/pair',
      payload: { code: code.json().code, name: 'test-agent', platform: 'linux', version: '0.0.0' },
    });
    expect([200, 201]).toContain(paired.statusCode);
    const agentToken = paired.json().agentToken;

    const queued = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/tour-versions/${versionId}/validate`,
      headers: authHeaders(ctx.ownerCookie),
    });
    expect(queued.statusCode, queued.body).toBe(201);
    const jobId = queued.json().job.id;
    expect(queued.json().contentHash).toBe(contentHash);

    const reported = await ctx.app.inject({
      method: 'POST',
      url: `/api/agent/jobs/${jobId}/result`,
      headers: { authorization: `Bearer ${agentToken}` },
      payload: {
        outcome: 'COMPLETED',
        summary: 'tour validation PASSED',
        result: {
          projectId,
          tourVersionId: versionId,
          contentHash,
          status: 'PASSED',
          reason: null,
          checks: [
            { id: 'targets-exist', status: 'PASSED', detail: '1 selector resolved on its route.' },
            { id: 'tooltips-visible', status: 'PASSED', detail: '1 tooltip was visible and uncovered.' },
          ],
          startedAt: new Date().toISOString(),
          finishedAt: new Date().toISOString(),
        },
      },
    });
    expect(reported.statusCode, reported.body).toBe(204);

    const rows = await ctx.handle.db.select().from(schema.tourValidations).where(eq(schema.tourValidations.tourVersionId, versionId));
    const recorded = rows[rows.length - 1]!;
    expect(recorded.status).toBe('PASSED');
    expect(recorded.contentHash).toBe(contentHash);
    expect(recorded.jobId).toBe(jobId);

    const approvalId = await approvedApproval([contentHash]);
    const published = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/tour-versions/${versionId}/publish`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { portalId, approvalId },
    });
    expect(published.statusCode, published.body).toBe(201);
  });
});
