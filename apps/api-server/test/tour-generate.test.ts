import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { aiUsage, artifacts, schema, tourVersions } from '@devproof/database';
import type { FetchLike, FetchResponseLike } from '@devproof/ai';
import { authHeaders, createTestContext, type TestContext } from './helpers.js';

let ctx: TestContext;
let projectId: string;
let tourId: string;
let scanRunId: string;

const SCAN = {
  status: 'PASSED',
  reason: null,
  baseUrl: 'https://app.example.test',
  startedAt: '2026-01-01T00:00:00.000Z',
  finishedAt: '2026-01-01T00:01:00.000Z',
  pages: [
    {
      url: 'https://app.example.test/',
      path: '/',
      title: 'Home',
      headings: ['Welcome'],
      elements: [
        { tag: 'a', role: 'link', name: 'Get started', selector: { selector: '[data-testid="cta"]', kind: 'test-id' }, stability: 'stable' },
        { tag: 'input', role: 'textbox', name: 'Email', selector: { selector: '#email', kind: 'id' }, stability: 'stable', value: 'someone@example.com' },
      ],
    },
  ],
  pageCount: 1,
  elementCount: 2,
  truncated: false,
  skipped: [],
  requests: { total: 1, nonGet: [] },
  viewport: { width: 1440, height: 900 },
};

const response = (status: number, body: unknown): FetchResponseLike => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => JSON.stringify(body),
});

/** One real step and one invented one: the invented step must never reach the version. */
const chatReply = (): FetchResponseLike =>
  response(200, {
    choices: [
      {
        message: {
          content: JSON.stringify({
            steps: [
              {
                position: 1,
                route: '/',
                selector: '[data-testid="cta"]',
                title: { en: 'Start here', ar: 'ابدأ من هنا' },
                description: { en: 'The button that begins the flow', ar: 'الزر الذي يبدأ المسار' },
              },
              {
                position: 2,
                route: '/',
                selector: '#invented-elsewhere',
                title: { en: 'A feature that does not exist', ar: 'ميزة غير موجودة' },
                description: { en: 'Invented', ar: 'مُختلق' },
              },
            ],
          }),
        },
      },
    ],
    usage: { prompt_tokens: 100, completion_tokens: 50 },
  });

const generate = () =>
  ctx.app.inject({
    method: 'POST',
    url: `/api/v1/projects/${projectId}/tours/${tourId}/generate`,
    headers: authHeaders(ctx.ownerCookie),
    payload: { kind: 'CUSTOMER', locale: 'en' },
  });

const preview = (query = '') =>
  ctx.app.inject({
    method: 'GET',
    url: `/api/v1/projects/${projectId}/tours/generation-preview${query}`,
    headers: authHeaders(ctx.ownerCookie),
  });

beforeAll(async () => {
  ctx = await createTestContext({ AI_ENCRYPTION_KEY: 'test-encryption-key-0123456789' });

  const project = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/projects',
    headers: authHeaders(ctx.ownerCookie),
    payload: { name: 'Shopfront', type: 'WEB_APP', sources: [{ kind: 'PUBLIC_WEBSITE', locator: 'https://app.example.test' }] },
  });
  expect(project.statusCode).toBe(201);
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

  const stored = await ctx.app.artifacts.put({
    data: Buffer.from(JSON.stringify(SCAN), 'utf8'),
    originalName: 'scan.json',
    mimeType: 'application/json',
    projectId,
    kind: 'OTHER',
  });
  const [artifact] = await ctx.handle.db
    .insert(artifacts)
    .values({
      organizationId: ctx.orgId,
      projectId,
      kind: 'OTHER',
      mimeType: stored.mimeType,
      byteSize: stored.byteSize,
      sha256: stored.sha256,
      storageKey: stored.storageKey,
      originalName: 'scan.json',
    })
    .returning({ id: artifacts.id });

  const recorded = await ctx.app.inject({
    method: 'POST',
    url: `/api/v1/projects/${projectId}/tour-scans`,
    headers: authHeaders(ctx.ownerCookie),
    payload: { baseUrl: 'https://app.example.test', status: 'PASSED', pageCount: 1, elementCount: 2, artifactId: artifact!.id },
  });
  expect(recorded.statusCode).toBe(201);
  scanRunId = recorded.json().id;
});

afterAll(async () => {
  await ctx.app.close();
  await ctx.handle.close();
});

describe('the generation preview', () => {
  it('shows the reduced scan and refuses to price anything while AI is off', async () => {
    const result = await preview('?kind=CUSTOMER&locale=en');
    expect(result.statusCode).toBe(200);
    const body = result.json();
    expect(body.ready).toBe(false);
    expect(body.code).toBe('NOT_CONFIGURED');
    expect(body.provider).toBeNull();
    expect(body.scan.pageCount).toBe(1);
    expect(body.scan.pages[0]).toMatchObject({ path: '/', elements: 2 });
    expect(body.estimate.costUsd).toBeNull();
  });

  it('never sends a form value or an email in the preview payload', async () => {
    const result = await preview('?kind=CUSTOMER&locale=en');
    expect(result.body).not.toContain('someone@example.com');
  });
});

describe('generating with no provider', () => {
  it('is BLOCKED with NOT_CONFIGURED, charges nothing and creates no version', async () => {
    const result = await generate();
    expect(result.statusCode).toBe(202);
    const body = result.json();
    expect(body.cloudRun.status).toBe('BLOCKED');
    expect(body.job.status).toBe('BLOCKED');
    expect(body.cloudRun.result.code).toBe('NOT_CONFIGURED');
    expect(body.cloudRun.summary).toMatch(/not configured|no key|switched off/i);

    const usage = await ctx.handle.db.select().from(aiUsage).where(eq(aiUsage.organizationId, ctx.orgId));
    expect(usage).toHaveLength(0);

    const versions = await ctx.handle.db.select().from(tourVersions).where(eq(tourVersions.tourId, tourId));
    expect(versions).toHaveLength(1);
  });
});

describe('generating with a configured provider', () => {
  it('prices the preview with priceFor() once a key exists', async () => {
    const saved = await ctx.app.inject({
      method: 'PUT',
      url: '/api/v1/ai/providers/openai',
      headers: authHeaders(ctx.ownerCookie),
      payload: { model: 'gpt-4o-mini', apiKey: 'sk-test-abcdef1234567890' },
    });
    expect(saved.statusCode).toBe(200);

    const result = await preview('?kind=ADMIN&locale=ar');
    const body = result.json();
    expect(body.ready).toBe(true);
    expect(body.provider).toMatchObject({ name: 'openai', model: 'gpt-4o-mini', pricingKnown: true });
    expect(body.estimate.pricingKnown).toBe(true);
    expect(body.estimate.costUsd).toBeGreaterThan(0);
    expect(body.estimate.basis).toContain('priceFor(openai, gpt-4o-mini)');
  });

  it('writes a new DRAFT version with only the steps whose selectors exist, and records real usage', async () => {
    ctx.app.services.ai.useTransport((async () => chatReply()) as FetchLike);

    const result = await generate();
    expect(result.statusCode).toBe(202);
    const body = result.json();
    expect(body.cloudRun.status).toBe('COMPLETED');
    expect(body.job.status).toBe('COMPLETED');
    expect(body.cloudRun.result).toMatchObject({ steps: 1, versionNumber: 2, provider: 'openai', inputTokens: 100, outputTokens: 50 });
    expect(body.cloudRun.result.dropped).toEqual([{ position: 2, selector: '#invented-elsewhere', reason: 'DROPPED_SELECTOR' }]);
    expect(body.cloudRun.result.costUsd).toBeCloseTo(0.000045, 9);

    const detail = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/tours/${tourId}`,
      headers: authHeaders(ctx.ownerCookie),
    });
    expect(detail.json().version).toMatchObject({ versionNumber: 2, status: 'DRAFT' });
    expect(detail.json().steps).toHaveLength(1);
    expect(detail.json().steps[0].selector.primary).toBe('[data-testid="cta"]');
    expect(detail.json().steps[0].title.ar).toBe('ابدأ من هنا');

    const usage = await ctx.handle.db.select().from(aiUsage).where(eq(aiUsage.organizationId, ctx.orgId));
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({ provider: 'openai', model: 'gpt-4o-mini', inputTokens: 100, outputTokens: 50 });
    expect(Number(usage[0]!.costUsd)).toBeCloseTo(0.000045, 9);
  });

  it('never rewrites a published version: it opens a new draft beside it', async () => {
    await ctx.handle.db
      .update(tourVersions)
      .set({ status: 'PUBLISHED' })
      .where(and(eq(tourVersions.tourId, tourId), eq(tourVersions.versionNumber, 2)));

    ctx.app.services.ai.useTransport((async () => chatReply()) as FetchLike);
    const result = await generate();
    expect(result.json().cloudRun.status).toBe('COMPLETED');
    expect(result.json().cloudRun.result.versionNumber).toBe(3);

    const versions = await ctx.handle.db.select().from(tourVersions).where(eq(tourVersions.tourId, tourId));
    const published = versions.find((row) => row.versionNumber === 2)!;
    const draft = versions.find((row) => row.versionNumber === 3)!;
    expect(published.status).toBe('PUBLISHED');
    expect(draft.status).toBe('DRAFT');
    expect(draft.id).not.toBe(published.id);
  });

  it('is BLOCKED, not completed, when the model answers with something that is not JSON', async () => {
    ctx.app.services.ai.useTransport((async () => chatReplyWith('Here is your tour: enjoy!')) as FetchLike);
    const result = await generate();
    expect(result.json().cloudRun.status).toBe('BLOCKED');
    expect(result.json().cloudRun.result.code).toBe('INVALID_JSON');
  });
});

function chatReplyWith(content: string): FetchResponseLike {
  return response(200, { choices: [{ message: { content } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
}
