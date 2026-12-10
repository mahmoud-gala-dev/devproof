import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { tourVersions } from '@devproof/database';
import { authHeaders, createTestContext, type TestContext } from './helpers.js';

let ctx: TestContext;
let projectId: string;
let tourId: string;
let versionId: string;
let contentHash = '';

const twoSteps = [
  {
    position: 1,
    kind: 'EXPLAIN',
    route: '/',
    selector: { primary: '#hero', fallbacks: ['main'] },
    title: { en: 'Welcome', ar: 'أهلاً' },
    description: { en: 'The home page', ar: 'الصفحة الرئيسية' },
  },
  {
    position: 2,
    kind: 'EXPLAIN',
    route: '/dashboard',
    selector: { primary: '[data-testid="stats"]', fallbacks: [] },
    title: { en: 'Your numbers' },
    description: { en: 'Everything comes from the database' },
  },
];

beforeAll(async () => {
  ctx = await createTestContext();
  const project = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/projects',
    headers: authHeaders(ctx.ownerCookie),
    payload: {
      name: 'Tour Project',
      type: 'WEB_APP',
      sources: [{ kind: 'PUBLIC_WEBSITE', locator: 'https://tour.example' }],
    },
  });
  expect(project.statusCode).toBe(201);
  projectId = project.json().id;
});

afterAll(async () => {
  await ctx.app.close();
  await ctx.handle.close();
});

describe('tours: the version binding', () => {
  it('refuses to create a tour on a project with no version, and writes nothing', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/tours`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { name: 'Onboarding', kind: 'CUSTOMER', defaultLocale: 'en' },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.message).toMatch(/no version/i);

    const list = await ctx.app.inject({ method: 'GET', url: `/api/v1/projects/${projectId}/tours`, headers: authHeaders(ctx.ownerCookie) });
    expect(list.json().items).toEqual([]);
  });

  it('creates a version and then a tour bound to it', async () => {
    const version = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/versions`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { label: 'v1', notes: 'first build' },
    });
    expect(version.statusCode).toBe(201);

    const created = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/tours`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { name: 'Onboarding', kind: 'CUSTOMER', defaultLocale: 'en', steps: twoSteps },
    });
    expect(created.statusCode).toBe(201);
    const body = created.json();
    tourId = body.tour.id;
    versionId = body.version.id;
    contentHash = body.version.contentHash;

    expect(body.version).toMatchObject({ versionNumber: 1, status: 'DRAFT', projectVersionLabel: 'v1' });
    expect(body.version.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(body.steps).toHaveLength(2);
    expect(body.steps[0].title.ar).toBe('أهلاً');
  });

  it('lists the tour with its step count and an explicit "not validated" state', async () => {
    const list = await ctx.app.inject({ method: 'GET', url: `/api/v1/projects/${projectId}/tours`, headers: authHeaders(ctx.ownerCookie) });
    expect(list.statusCode).toBe(200);
    expect(list.json().items).toHaveLength(1);
    expect(list.json().items[0]).toMatchObject({ stepCount: 2, lastValidationStatus: null, versionNumber: 1 });
  });
});

describe('tours: editing is guarded', () => {
  it('replaces the steps when the caller sends the hash it loaded', async () => {
    const response = await ctx.app.inject({
      method: 'PUT',
      url: `/api/v1/tour-versions/${versionId}/steps`,
      headers: authHeaders(ctx.ownerCookie),
      payload: {
        expectedContentHash: contentHash,
        steps: [twoSteps[0], { ...twoSteps[1], title: { en: 'Your numbers, from the database' } }],
      },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.version.contentHash).not.toBe(contentHash);
    contentHash = body.version.contentHash;
  });

  it('refuses a save from a stale editor', async () => {
    const stale = await ctx.app.inject({
      method: 'PUT',
      url: `/api/v1/tour-versions/${versionId}/steps`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { expectedContentHash: 'a'.repeat(64), steps: twoSteps },
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error.message).toMatch(/changed since you loaded/i);
  });

  it('refuses an invalid tour and names the offending step', async () => {
    const response = await ctx.app.inject({
      method: 'PUT',
      url: `/api/v1/tour-versions/${versionId}/steps`,
      headers: authHeaders(ctx.ownerCookie),
      payload: {
        expectedContentHash: contentHash,
        steps: [{ ...twoSteps[0], title: { ar: 'أهلاً' } }],
      },
    });
    expect(response.statusCode).toBe(400);
    const codes = (response.json().error.details as Array<{ code: string }>).map((issue) => issue.code);
    expect(codes).toContain('MISSING_TITLE');
  });

  it('refuses to edit a version that is no longer a draft', async () => {
    await ctx.handle.db.update(tourVersions).set({ status: 'APPROVED' }).where(eq(tourVersions.id, versionId));
    const response = await ctx.app.inject({
      method: 'PUT',
      url: `/api/v1/tour-versions/${versionId}/steps`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { expectedContentHash: contentHash, steps: twoSteps },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.message).toMatch(/draft/i);
    await ctx.handle.db.update(tourVersions).set({ status: 'DRAFT' }).where(eq(tourVersions.id, versionId));
  });

  it('copies the steps into a new draft without touching the old version', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/tours/${tourId}/versions`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { notes: 'second draft' },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.version.versionNumber).toBe(2);
    expect(body.version.status).toBe('DRAFT');
    expect(body.steps).toHaveLength(2);
    expect(body.version.contentHash).toBe(contentHash);
  });
});

describe('tours: boundaries and permissions', () => {
  it('answers 404 for a tour in another organization', async () => {
    const response = await ctx.app.inject({ method: 'GET', url: `/api/v1/tours/${tourId}`, headers: authHeaders(ctx.outsiderCookie) });
    expect(response.statusCode).toBe(404);
  });

  it('lets a reviewer read but not write', async () => {
    const read = await ctx.app.inject({ method: 'GET', url: `/api/v1/tours/${tourId}`, headers: authHeaders(ctx.reviewerCookie) });
    expect(read.statusCode).toBe(200);

    const write = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/tours/${tourId}`,
      headers: authHeaders(ctx.reviewerCookie),
      payload: { name: 'Renamed by a reviewer' },
    });
    expect(write.statusCode).toBe(403);
  });

  it('returns a player config with no database ids beyond the step ids', async () => {
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/tour-versions/${versionId}/config`,
      headers: authHeaders(ctx.ownerCookie),
    });
    expect(response.statusCode).toBe(200);
    const config = response.json();
    expect(config.steps).toHaveLength(2);
    expect(config.defaultLocale).toBe('en');
    expect(config.steps[0].expectedAction).toBeNull();
    expect(JSON.stringify(config)).not.toMatch(/contentHash|createdAt|organizationId/);
  });
});

describe('tour scans', () => {
  it('records what a scan found, with the counts it was given', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/tour-scans`,
      headers: authHeaders(ctx.ownerCookie),
      payload: {
        baseUrl: 'https://tour.example/',
        status: 'PASSED',
        pageCount: 5,
        elementCount: 44,
        startedAt: '2026-12-07T10:00:00.000Z',
        finishedAt: '2026-12-07T10:00:12.000Z',
      },
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ status: 'PASSED', pageCount: 5, elementCount: 44, projectId });
  });

  it('refuses a scan that claims success without finding a page', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/tour-scans`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { baseUrl: 'https://tour.example/', status: 'PASSED', pageCount: 0, elementCount: 0 },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.message).toMatch(/no page/i);

    const list = await ctx.app.inject({ method: 'GET', url: `/api/v1/projects/${projectId}/tour-scans`, headers: authHeaders(ctx.ownerCookie) });
    expect(list.json().items).toHaveLength(1);
  });

  it('records a blocked scan with its reason, and says so in the list', async () => {
    const blocked = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/tour-scans`,
      headers: authHeaders(ctx.ownerCookie),
      payload: {
        baseUrl: 'http://169.254.169.254/',
        status: 'BLOCKED',
        pageCount: 0,
        elementCount: 0,
        reason: '169.254.169.254 is a link-local address, so the scan was refused before a browser was opened',
      },
    });
    expect(blocked.statusCode).toBe(201);

    const list = await ctx.app.inject({ method: 'GET', url: `/api/v1/projects/${projectId}/tour-scans`, headers: authHeaders(ctx.ownerCookie) });
    const items = list.json().items as Array<{ status: string; reason: string | null }>;
    expect(items.map((item) => item.status)).toEqual(['BLOCKED', 'PASSED']);
    expect(items[0]!.reason).toMatch(/link-local/i);
  });

  it('keeps a reviewer out of recording and answers 404 for another organization', async () => {
    const asReviewer = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/tour-scans`,
      headers: authHeaders(ctx.reviewerCookie),
      payload: { baseUrl: 'https://tour.example/', status: 'FAILED', pageCount: 1, elementCount: 2 },
    });
    expect(asReviewer.statusCode).toBe(403);

    const outsider = await ctx.app.inject({ method: 'GET', url: `/api/v1/projects/${projectId}/tour-scans`, headers: authHeaders(ctx.outsiderCookie) });
    expect(outsider.statusCode).toBe(404);
  });
});
