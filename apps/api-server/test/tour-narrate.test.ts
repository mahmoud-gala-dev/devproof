import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { artifacts, aiUsage, tourNarrations } from '@devproof/database';
import type { FetchLike, FetchResponseLike } from '@devproof/ai';
import { authHeaders, createTestContext, type TestContext } from './helpers.js';

let ctx: TestContext;
let projectId: string;
let tourId: string;
let versionId: string;
let contentHash = '';

const steps = [
  {
    position: 1,
    kind: 'EXPLAIN',
    route: '/',
    selector: { primary: '#hero', fallbacks: [] },
    title: { en: 'Welcome', ar: 'أهلاً' },
    description: { en: 'The home page', ar: 'الصفحة الرئيسية' },
    narrationScript: { en: 'Welcome to the tour.', ar: 'أهلاً بيك في الجولة.' },
  },
  {
    position: 2,
    kind: 'EXPLAIN',
    route: '/dashboard',
    selector: { primary: '[data-testid="stats"]', fallbacks: [] },
    title: { en: 'Your numbers' },
    description: { en: 'Everything comes from the database' },
    narrationScript: { en: 'These are your numbers.' },
  },
];

// Every clip is different: the store is content-addressed, so identical bytes for
// two steps would collide on (projectId, sha256) and one of them would be lost.
let clip = 0;
const audioResponse = (): FetchResponseLike => {
  clip += 1;
  return {
    ok: true,
    status: 200,
    text: async () => '',
    arrayBuffer: async () => new Uint8Array([0x49, 0x44, 0x33, 0x04, clip, 0x00]).buffer,
  };
};

const narrate = (payload: Record<string, unknown> = {}) =>
  ctx.app.inject({
    method: 'POST',
    url: `/api/v1/projects/${projectId}/tours/${tourId}/narrate`,
    headers: authHeaders(ctx.ownerCookie),
    payload: { locales: ['en', 'ar'], voice: 'alloy', speed: 1, ...payload },
  });

beforeAll(async () => {
  ctx = await createTestContext({ AI_ENCRYPTION_KEY: 'test-encryption-key-0123456789' });

  const project = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/projects',
    headers: authHeaders(ctx.ownerCookie),
    payload: { name: 'Narrated', type: 'WEB_APP', sources: [{ kind: 'PUBLIC_WEBSITE', locator: 'https://app.example.test' }] },
  });
  projectId = project.json().id;

  await ctx.app.inject({
    method: 'POST',
    url: `/api/v1/projects/${projectId}/versions`,
    headers: authHeaders(ctx.ownerCookie),
    payload: { label: 'v1' },
  });

  const created = await ctx.app.inject({
    method: 'POST',
    url: `/api/v1/projects/${projectId}/tours`,
    headers: authHeaders(ctx.ownerCookie),
    payload: { name: 'Narrated tour', kind: 'CUSTOMER', defaultLocale: 'en', steps },
  });
  expect(created.statusCode).toBe(201);
  tourId = created.json().tour.id;
  versionId = created.json().version.id;
  contentHash = created.json().version.contentHash;
});

afterAll(async () => {
  await ctx.app.close();
  await ctx.handle.close();
});

describe('narration with no provider', () => {
  it('is BLOCKED with NOT_CONFIGURED, stores no audio and writes no usage row', async () => {
    const result = await narrate();
    expect(result.statusCode).toBe(202);
    expect(result.json().cloudRun.status).toBe('BLOCKED');
    expect(result.json().cloudRun.result.code).toBe('NOT_CONFIGURED');

    const stored = await ctx.handle.db.select().from(artifacts).where(and(eq(artifacts.projectId, projectId), eq(artifacts.kind, 'AUDIO')));
    expect(stored).toHaveLength(0);
    const rows = await ctx.handle.db.select().from(tourNarrations);
    expect(rows).toHaveLength(0);
    const usage = await ctx.handle.db.select().from(aiUsage);
    expect(usage).toHaveLength(0);
  });
});

describe('narration with a provider', () => {
  it('stores one AUDIO artifact and one row per step and locale', async () => {
    await ctx.app.inject({
      method: 'PUT',
      url: '/api/v1/ai/providers/openai',
      headers: authHeaders(ctx.ownerCookie),
      payload: { model: 'gpt-4o-mini', apiKey: 'sk-test-abcdef1234567890' },
    });
    ctx.app.services.ai.useTransport((async () => audioResponse()) as FetchLike);

    const result = await narrate();
    expect(result.json().cloudRun.status).toBe('COMPLETED');
    expect(result.json().cloudRun.result.produced).toBe(3);

    const stored = await ctx.handle.db.select().from(artifacts).where(and(eq(artifacts.projectId, projectId), eq(artifacts.kind, 'AUDIO')));
    expect(stored).toHaveLength(3);
    expect(stored.every((row) => row.mimeType === 'audio/mpeg')).toBe(true);

    const rows = await ctx.handle.db.select().from(tourNarrations);
    expect(rows).toHaveLength(3);
    expect(rows.every((row) => row.status === 'READY' && row.artifactId)).toBe(true);

    const listed = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/tour-versions/${versionId}/narrations`,
      headers: authHeaders(ctx.ownerCookie),
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json().items).toHaveLength(3);
    expect(listed.json().items.every((item: { stale: boolean }) => item.stale === false)).toBe(true);
  });

  it('skips a clip that is already current, so a second run does not pay twice', async () => {
    const result = await narrate();
    expect(result.json().cloudRun.result.produced).toBe(0);
    expect(result.json().cloudRun.result.skipped).toBe(3);
  });

  it('marks the audio stale when the script changes, and does not pretend it matches', async () => {
    const edited = steps.map((step) =>
      step.position === 1 ? { ...step, narrationScript: { en: 'Welcome to the product tour.', ar: step.narrationScript.ar } } : step,
    );
    const saved = await ctx.app.inject({
      method: 'PUT',
      url: `/api/v1/tour-versions/${versionId}/steps`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { expectedContentHash: contentHash, steps: edited, branches: [] },
    });
    expect(saved.statusCode).toBe(200);
    contentHash = saved.json().version.contentHash;

    const listed = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/tour-versions/${versionId}/narrations`,
      headers: authHeaders(ctx.ownerCookie),
    });
    const first = listed.json().items.find((item: { position: number; locale: string }) => item.position === 1 && item.locale === 'en');
    const arabic = listed.json().items.find((item: { position: number; locale: string }) => item.position === 1 && item.locale === 'ar');
    expect(first.stale).toBe(true);
    expect(arabic.stale).toBe(false);
  });

  it('is BLOCKED, not a partial success, when the provider rejects the key', async () => {
    ctx.app.services.ai.useTransport((async () => ({
      ok: false,
      status: 401,
      text: async () => JSON.stringify({ error: { message: 'bad key' } }),
    })) as unknown as FetchLike);
    const result = await narrate({ locales: ['en'] });
    expect(result.json().cloudRun.status).toBe('BLOCKED');
    expect(result.json().cloudRun.result.code).toBe('INVALID_KEY');
  });
});
