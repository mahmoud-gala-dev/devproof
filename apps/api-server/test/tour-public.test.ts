import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { approvals, clientPortals, clients, tourEvents, tourKeys, tourPublications, tourSessions } from '@devproof/database';
import { hashTourKey } from '../src/routes/tour-api.js';
import { authHeaders, createTestContext, type TestContext } from './helpers.js';

const ORIGIN = 'https://shop.example';
let ctx: TestContext;
let projectId = '';
let tourId = '';
let versionId = '';
let rawKey = '';

const steps = [
  {
    position: 1,
    kind: 'EXPLAIN',
    route: '/',
    selector: { primary: '#hero', fallbacks: [] },
    title: { en: 'Welcome' },
    description: { en: 'The home page' },
  },
  {
    position: 2,
    kind: 'EXPLAIN',
    route: '/next',
    selector: { primary: '#cta', fallbacks: [] },
    title: { en: 'Next' },
    description: { en: 'One click further' },
  },
];

async function publish(): Promise<void> {
  const [client] = await ctx.handle.db.insert(clients).values({ organizationId: ctx.orgId, name: 'Shop Co' }).returning();
  const [portal] = await ctx.handle.db
    .insert(clientPortals)
    .values({ organizationId: ctx.orgId, projectId, slug: 'shop', title: 'Shop portal' })
    .returning();
  const [approval] = await ctx.handle.db
    .insert(approvals)
    .values({
      organizationId: ctx.orgId,
      projectId,
      operation: 'PUBLISH_REPORT',
      description: 'Publish the onboarding tour',
      requestingModule: 'tours',
      expiresAt: new Date(Date.now() + 86_400_000),
    })
    .returning();
  await ctx.handle.db.insert(tourPublications).values({
    organizationId: ctx.orgId,
    tourVersionId: versionId,
    portalId: portal!.id,
    approvalId: approval!.id,
    mode: 'LIVE',
  });
  void client;
}

beforeAll(async () => {
  ctx = await createTestContext();
  const project = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/projects',
    headers: authHeaders(ctx.ownerCookie),
    payload: { name: 'Public tour project', type: 'WEB_APP', sources: [{ kind: 'PUBLIC_WEBSITE', locator: 'https://shop.example' }] },
  });
  expect(project.statusCode).toBe(201);
  projectId = project.json().id;

  const version = await ctx.app.inject({
    method: 'POST',
    url: `/api/v1/projects/${projectId}/versions`,
    headers: authHeaders(ctx.ownerCookie),
    payload: { label: 'v1' },
  });
  expect(version.statusCode).toBe(201);

  const tour = await ctx.app.inject({
    method: 'POST',
    url: `/api/v1/projects/${projectId}/tours`,
    headers: authHeaders(ctx.ownerCookie),
    payload: { name: 'Onboarding', kind: 'CUSTOMER', defaultLocale: 'en' },
  });
  expect(tour.statusCode).toBe(201);
  tourId = tour.json().tour.id;

  const detail = await ctx.app.inject({ method: 'GET', url: `/api/v1/tours/${tourId}`, headers: authHeaders(ctx.ownerCookie) });
  versionId = detail.json().version.id;
  const saved = await ctx.app.inject({
    method: 'PUT',
    url: `/api/v1/tour-versions/${versionId}/steps`,
    headers: authHeaders(ctx.ownerCookie),
    payload: { steps, expectedContentHash: detail.json().version.contentHash },
  });
  expect(saved.statusCode).toBe(200);

  await publish();

  rawKey = `pk_test_${randomBytes(12).toString('hex')}`;
  await ctx.handle.db.insert(tourKeys).values({
    organizationId: ctx.orgId,
    projectId,
    keyHash: hashTourKey(rawKey),
    keyPrefix: rawKey.slice(0, 12),
    allowedOrigins: [ORIGIN],
  });
});

afterAll(async () => {
  await ctx.app.close();
  await ctx.handle.close();
});

describe('the public tour config', () => {
  it('refuses a key used from an origin it does not allow, and returns no tours', async () => {
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/api/tour/config?key=${rawKey}`,
      headers: { origin: 'https://attacker.example' },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('ORIGIN_NOT_ALLOWED');
    expect(response.json().tours).toBeUndefined();
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('refuses a request with no Origin at all', async () => {
    const response = await ctx.app.inject({ method: 'GET', url: `/api/tour/config?key=${rawKey}` });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('ORIGIN_NOT_ALLOWED');
  });

  it('returns the published tours to an allowed origin, with the CORS header for that origin only', async () => {
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/api/tour/config?key=${rawKey}`,
      headers: { origin: ORIGIN },
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(response.headers.vary).toBe('origin');
    const body = response.json() as { tours: Array<{ id: string; key: string; mode: string; steps: unknown[] }> };
    expect(body.tours).toHaveLength(1);
    expect(body.tours[0]).toMatchObject({ id: tourId, mode: 'LIVE' });
    expect(body.tours[0]!.steps).toHaveLength(2);
    // Nothing about the key itself comes back.
    expect(JSON.stringify(body)).not.toContain(rawKey);
  });

  it('refuses an unknown key', async () => {
    const response = await ctx.app.inject({ method: 'GET', url: '/api/tour/config?key=pk_test_nope', headers: { origin: ORIGIN } });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('KEY_UNKNOWN');
  });

  it('refuses a revoked key immediately', async () => {
    const revoked = `pk_test_${randomBytes(12).toString('hex')}`;
    await ctx.handle.db.insert(tourKeys).values({
      organizationId: ctx.orgId,
      projectId,
      keyHash: hashTourKey(revoked),
      keyPrefix: revoked.slice(0, 12),
      allowedOrigins: [ORIGIN],
      revokedAt: new Date(),
    });
    const response = await ctx.app.inject({ method: 'GET', url: `/api/tour/config?key=${revoked}`, headers: { origin: ORIGIN } });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('KEY_REVOKED');
  });
});

describe('recording what a visitor did', () => {
  const event = (type: string, stepIndex: number) => ({
    type,
    tourId,
    tourKey: 'onboarding',
    stepIndex,
    stepId: null,
    at: Date.now(),
    sessionId: 'sess-public-1',
  });

  it('refuses events from an origin the key does not allow, and stores nothing', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/tour/events',
      headers: { origin: 'https://attacker.example', 'x-devproof-key': rawKey },
      payload: { events: [event('START', 0)] },
    });
    expect(response.statusCode).toBe(403);
    const sessions = await ctx.handle.db.select().from(tourSessions).where(eq(tourSessions.clientSessionId, 'sess-public-1'));
    expect(sessions).toEqual([]);
  });

  it('stores a completed session with its events', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/tour/events',
      headers: { origin: ORIGIN, 'x-devproof-key': rawKey },
      payload: { events: [event('START', 0), event('STEP_VIEW', 0), event('STEP_VIEW', 1), event('COMPLETE', 1)] },
    });
    expect(response.statusCode).toBe(202);
    expect(response.json().accepted).toBe(4);

    const [session] = await ctx.handle.db
      .select()
      .from(tourSessions)
      .where(and(eq(tourSessions.clientSessionId, 'sess-public-1'), eq(tourSessions.tourVersionId, versionId)));
    expect(session).toBeDefined();
    expect(session!.completed).toBe(true);
    expect(session!.stepsSeen).toBe(2);
    expect(session!.endedAt).not.toBeNull();
    // The analytics row holds no address and no user agent, by design.
    expect(Object.keys(session!)).not.toContain('ip');

    const events = await ctx.handle.db.select().from(tourEvents).where(eq(tourEvents.sessionId, session!.id));
    expect(events).toHaveLength(4);
  });

  it('records a second batch on the same session instead of a new row', async () => {
    await ctx.app.inject({
      method: 'POST',
      url: '/api/tour/events',
      headers: { origin: ORIGIN, 'x-devproof-key': rawKey },
      payload: { events: [event('STEP_VIEW', 1)] },
    });
    const sessions = await ctx.handle.db.select().from(tourSessions).where(eq(tourSessions.clientSessionId, 'sess-public-1'));
    expect(sessions).toHaveLength(1);
  });

  it('refuses events for a tour that is not published under this key', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/tour/events',
      headers: { origin: ORIGIN, 'x-devproof-key': rawKey },
      payload: { events: [{ ...event('START', 0), tourId: '00000000-0000-4000-8000-000000000000' }] },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('TOUR_NOT_PUBLISHED');
  });
});

describe('publishing a key', () => {
  it('hands out the secret once, works from its origin, and dies on revoke', async () => {
    const created = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/tour-keys`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { origins: ['https://second.example'] },
    });
    expect(created.statusCode).toBe(201);
    const secret = created.json().key.secret as string;
    expect(secret.startsWith('pk_live_')).toBe(true);
    expect(created.json().key.origins).toEqual(['https://second.example']);

    const before = await ctx.app.inject({
      method: 'GET',
      url: `/api/tour/config?key=${secret}`,
      headers: { origin: 'https://second.example' },
    });
    expect(before.statusCode).toBe(200);

    const list = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/tour-keys`,
      headers: authHeaders(ctx.ownerCookie),
    });
    // The list never carries a secret or a hash, only the prefix.
    expect(JSON.stringify(list.json())).not.toContain(secret);
    expect(JSON.stringify(list.json())).not.toContain(hashTourKey(secret));

    const revoked = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/projects/${projectId}/tour-keys/${created.json().key.id}`,
      headers: authHeaders(ctx.ownerCookie),
    });
    expect(revoked.statusCode).toBe(200);

    const after = await ctx.app.inject({
      method: 'GET',
      url: `/api/tour/config?key=${secret}`,
      headers: { origin: 'https://second.example' },
    });
    expect(after.statusCode).toBe(403);
    expect(after.json().error.code).toBe('KEY_REVOKED');
  });
});
