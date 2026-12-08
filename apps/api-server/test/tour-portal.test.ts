import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { schema, tourSessions, tourVersions } from '@devproof/database';
import { authHeaders, createTestContext, type TestContext } from './helpers.js';

let ctx: TestContext;
let projectId: string;
let tourId: string;
let versionId: string;
let contentHash = '';
let portalId: string;
let token = '';
let otherPortalId: string;
let otherToken = '';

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

async function submit(mode: 'LIVE' | 'RECORDED', targetPortal = portalId) {
  return ctx.app.inject({
    method: 'POST',
    url: `/api/v1/tour-versions/${versionId}/submit`,
    headers: authHeaders(ctx.ownerCookie),
    payload: { portalId: targetPortal, mode },
  });
}

async function approve(approvalId: string) {
  return ctx.app.inject({
    method: 'POST',
    url: `/api/v1/approvals/${approvalId}/approve`,
    headers: authHeaders(ctx.ownerCookie),
    payload: { comment: 'Publish it' },
  });
}

async function publish(approvalId: string, mode: 'LIVE' | 'RECORDED', targetPortal = portalId) {
  return ctx.app.inject({
    method: 'POST',
    url: `/api/v1/tour-versions/${versionId}/publish`,
    headers: authHeaders(ctx.ownerCookie),
    payload: { portalId: targetPortal, approvalId, mode },
  });
}

async function issueAccess(targetPortal: string): Promise<{ accessId: string; token: string }> {
  const issued = await ctx.app.inject({
    method: 'POST',
    url: `/api/v1/client-portals/${targetPortal}/access`,
    headers: authHeaders(ctx.ownerCookie),
    payload: { label: 'client link' },
  });
  expect([200, 201]).toContain(issued.statusCode);
  return issued.json();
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

  await ctx.app.inject({
    method: 'POST',
    url: `/api/v1/projects/${projectId}/versions`,
    headers: authHeaders(ctx.ownerCookie),
    payload: { label: 'v1', notes: 'first build' },
  });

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
        {
          position: 2,
          kind: 'EXPLAIN',
          route: '/',
          selector: { primary: '#cta', fallbacks: [] },
          title: { en: 'Start here', ar: 'ابدأ من هنا' },
          description: { en: 'The button that matters', ar: 'الزرار المهم' },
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

  const other = await ctx.app.inject({
    method: 'POST',
    url: `/api/v1/projects/${projectId}/portals`,
    headers: authHeaders(ctx.ownerCookie),
    payload: { title: 'Another client', companyName: 'Other LLC', locale: 'en' },
  });
  otherPortalId = other.json().id;

  // Opening a portal for a client is the portal module's own flow, tested there; these
  // tests are about what a tour does once the link already opens.
  await ctx.handle.db.update(schema.clientPortals).set({ publishedAt: new Date() }).where(eq(schema.clientPortals.id, portalId));
  await ctx.handle.db.update(schema.clientPortals).set({ publishedAt: new Date() }).where(eq(schema.clientPortals.id, otherPortalId));

  token = (await issueAccess(portalId)).token;
  otherToken = (await issueAccess(otherPortalId)).token;
});

afterAll(async () => {
  await ctx.handle.close();
});

describe('submitting and publishing', () => {
  it('refuses to submit a version that was never validated', async () => {
    const refused = await submit('LIVE');
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error.message).toMatch(/never been validated/i);
  });

  it('binds the approval request to the version content hash', async () => {
    await validation('PASSED', contentHash);
    const created = await submit('LIVE');
    expect(created.statusCode).toBe(201);
    const approval = created.json().approval;
    expect(approval.operation).toBe('PUBLISH_TOUR');
    expect(approval.contentHashes).toEqual([contentHash]);
    expect(approval.requestedChanges.recording).toBe(false);
  });

  it('refuses to publish a recording when the approval did not ask for one', async () => {
    const live = await submit('LIVE');
    const approved = await approve(live.json().approval.id);
    expect(approved.statusCode).toBe(200);

    const refused = await publish(live.json().approval.id, 'RECORDED');
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error.message).toMatch(/recorded tour needs its own approval/i);
  });

  it('publishes a recording only through an approval that names it', async () => {
    const recorded = await submit('RECORDED');
    expect(recorded.statusCode).toBe(201);
    expect(recorded.json().approval.requestedChanges.recording).toBe(true);
    await approve(recorded.json().approval.id);

    const published = await publish(recorded.json().approval.id, 'RECORDED');
    expect(published.statusCode).toBe(201);
  });
});

describe('the client portal', () => {
  it('lists the published tour with its mode and step count', async () => {
    const listed = await ctx.app.inject({ method: 'GET', url: `/api/portal/${token}/tours` });
    expect(listed.statusCode).toBe(200);
    const tours = listed.json().tours;
    expect(tours).toHaveLength(1);
    expect(tours[0]).toMatchObject({ tourId, mode: 'RECORDED', stepCount: 2, defaultLocale: 'en' });
  });

  it('serves the tour config only to the portal it was published to', async () => {
    const mine = await ctx.app.inject({ method: 'GET', url: `/api/portal/${token}/tours/${tourId}/config` });
    expect(mine.statusCode).toBe(200);
    expect(mine.json().steps).toHaveLength(2);

    const theirs = await ctx.app.inject({ method: 'GET', url: `/api/portal/${otherToken}/tours/${tourId}/config` });
    expect(theirs.statusCode).toBe(404);
  });

  it('records a session and its events, and refuses events from another portal', async () => {
    const started = await ctx.app.inject({
      method: 'POST',
      url: `/api/portal/${token}/tours/${tourId}/sessions`,
      payload: { clientSessionId: 'client-session-1', locale: 'en', deviceClass: 'mobile' },
    });
    expect(started.statusCode).toBe(201);
    expect(started.json().sessionId).toBe('client-session-1');

    const wrongPortal = await ctx.app.inject({
      method: 'POST',
      url: `/api/portal/${otherToken}/tour-sessions/events`,
      payload: { sessionId: 'client-session-1', events: [{ type: 'START', stepId: null, stepIndex: 0, at: Date.now() }] },
    });
    expect(wrongPortal.statusCode).toBe(404);

    const events = await ctx.app.inject({
      method: 'POST',
      url: `/api/portal/${token}/tour-sessions/events`,
      payload: {
        sessionId: 'client-session-1',
        events: [
          { type: 'START', stepId: null, stepIndex: 0, at: Date.now() },
          { type: 'STEP_VIEW', stepId: null, stepIndex: 1, at: Date.now() },
          { type: 'COMPLETE', stepId: null, stepIndex: 1, at: Date.now() },
        ],
      },
    });
    expect(events.statusCode).toBe(202);
    expect(events.json().accepted).toBe(3);
  });

  it('stops accepting events past the per-session cap', async () => {
    const started = await ctx.app.inject({
      method: 'POST',
      url: `/api/portal/${token}/tours/${tourId}/sessions`,
      payload: { clientSessionId: 'client-session-cap', locale: 'en', deviceClass: 'desktop' },
    });
    expect(started.statusCode).toBe(201);

    const batch = Array.from({ length: 50 }, (_, index) => ({ type: 'STEP_VIEW', stepId: null, stepIndex: index % 2, at: Date.now() }));
    for (let sent = 0; sent < 500; sent += batch.length) {
      const accepted = await ctx.app.inject({
        method: 'POST',
        url: `/api/portal/${token}/tour-sessions/events`,
        payload: { sessionId: 'client-session-cap', events: batch },
      });
      expect(accepted.statusCode).toBe(202);
    }

    const refused = await ctx.app.inject({
      method: 'POST',
      url: `/api/portal/${token}/tour-sessions/events`,
      payload: { sessionId: 'client-session-cap', events: batch.slice(0, 1) },
    });
    expect(refused.statusCode).toBe(400);
    expect(refused.json().error.message).toMatch(/as much as it may/i);
  });


  it('keeps no address, user-agent string or access id on the session row', async () => {
    const [row] = await ctx.handle.db.select().from(tourSessions).where(eq(tourSessions.clientSessionId, 'client-session-1'));
    expect(row).toBeTruthy();
    const keys = Object.keys(row!);
    expect(keys).not.toContain('ip');
    expect(keys).not.toContain('ipAddress');
    expect(keys).not.toContain('userAgent');
    expect(keys).not.toContain('accessId');
    expect(row!.completed).toBe(true);
    expect(row!.stepsSeen).toBe(2);

    // The event rows are just as bare: a type, a step, a time and the step index.
    const events = await ctx.handle.db.select().from(schema.tourEvents).where(eq(schema.tourEvents.sessionId, row!.id));
    expect(events).toHaveLength(3);
    for (const event of events) {
      const eventKeys = Object.keys(event);
      expect(eventKeys).not.toContain('ip');
      expect(eventKeys).not.toContain('userAgent');
      expect(eventKeys).not.toContain('accessId');
      expect(Object.keys(event.meta)).toEqual(['stepIndex']);
    }
  });

  it('answers a revoked publication with 404 and keeps serving nothing', async () => {
    const listed = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/tour-versions/${versionId}/publications`,
      headers: authHeaders(ctx.ownerCookie),
    });
    expect(listed.statusCode).toBe(200);
    const publicationId = listed.json().items[0].id;

    const revoked = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/tour-publications/${publicationId}`,
      headers: authHeaders(ctx.ownerCookie),
    });
    expect(revoked.statusCode).toBe(204);

    // The very next request sees the revocation: neither route may be cached by a proxy.
    const tours = await ctx.app.inject({ method: 'GET', url: `/api/portal/${token}/tours` });
    expect(tours.json().tours).toHaveLength(0);
    expect(tours.headers['cache-control']).toBe('no-store');
    const config = await ctx.app.inject({ method: 'GET', url: `/api/portal/${token}/tours/${tourId}/config` });
    expect(config.statusCode).toBe(404);
  });
});

describe('analytics', () => {
  it('counts what happened and never invents a rate', async () => {
    const analytics = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/tours/${tourId}/analytics`,
      headers: authHeaders(ctx.ownerCookie),
    });
    expect(analytics.statusCode).toBe(200);
    const body = analytics.json();
    expect(body.starts).toBe(2);
    expect(body.completions).toBe(1);
    expect(body.completionRate).toBe(0.5);
    expect(body.perStep).toHaveLength(2);
    expect(body.failedInteractions).toBe(0);
    expect(typeof body.averageDurationMs).toBe('number');
    // Per-step abandonment comes from the incomplete session's stepsSeen (2 of 2 steps):
    // nobody stopped after step 1, one session stopped after step 2.
    expect(body.perStep.map((step: { position: number; abandoned: number }) => [step.position, step.abandoned])).toEqual([
      [0, 0],
      [1, 1],
    ]);
  });

  it('answers a null completion rate for a tour nobody started', async () => {
    const fresh = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/tours`,
      headers: authHeaders(ctx.ownerCookie),
      payload: {
        name: 'Empty tour',
        kind: 'CUSTOMER',
        defaultLocale: 'en',
        steps: [
          {
            position: 1,
            kind: 'EXPLAIN',
            route: '/',
            selector: { primary: '#hero', fallbacks: [] },
            title: { en: 'Hi', ar: 'أهلاً' },
            description: { en: 'Hello', ar: 'مرحبًا' },
          },
        ],
      },
    });
    const emptyTourId = fresh.json().tour.id;
    const analytics = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/tours/${emptyTourId}/analytics`,
      headers: authHeaders(ctx.ownerCookie),
    });
    expect(analytics.statusCode).toBe(200);
    expect(analytics.json()).toMatchObject({ starts: 0, completions: 0, completionRate: null, averageDurationMs: null, failedInteractions: 0 });
  });
});

describe('a tour edited after its approval', () => {
  it('stops being served until it is approved and published again', async () => {
    // Publish again: the previous test revoked the publication.
    const live = await submit('LIVE');
    expect(live.statusCode).toBe(201);
    await approve(live.json().approval.id);
    const published = await publish(live.json().approval.id, 'LIVE');
    expect(published.statusCode).toBe(201);

    const listed = await ctx.app.inject({ method: 'GET', url: `/api/portal/${token}/tours` });
    expect(listed.json().tours).toHaveLength(1);

    // The content changed, so the approval no longer covers what the portal would serve.
    await ctx.handle.db.update(tourVersions).set({ contentHash: 'b'.repeat(64) }).where(eq(tourVersions.id, versionId));

    const afterEdit = await ctx.app.inject({ method: 'GET', url: `/api/portal/${token}/tours` });
    expect(afterEdit.json().tours).toHaveLength(0);
    const config = await ctx.app.inject({ method: 'GET', url: `/api/portal/${token}/tours/${tourId}/config` });
    expect(config.statusCode).toBe(404);
  });
});
