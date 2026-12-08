import { createServer, request as httpRequest, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { schema, tourVersions } from '@devproof/database';
import { authHeaders, createTestContext, type TestContext } from './helpers.js';

const requireFromScanner = createRequire(path.resolve(process.cwd(), 'packages/tour-scanner/package.json'));
const { chromium } = requireFromScanner('playwright-core');
const dist = path.resolve(process.cwd(), 'apps/client-portal/dist');
const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };

let ctx: TestContext;
let apiPort = 0;
let portalServer: Server | null = null;
let portalBase = '';
let tourId = '';
let versionId = '';
let token = '';

/**
 * A real run, not a stub: the API answers from a real database, the portal page is the
 * built app, and Chrome opens the link at phone width. The point is the pair of numbers
 * the team reads afterwards: one start, one completion.
 */
describe('a client runs a published tour in the portal', () => {
  beforeAll(async () => {
    ctx = await createTestContext();
    await ctx.app.listen({ port: 0, host: '127.0.0.1' });
    const address = ctx.app.server.address();
    apiPort = typeof address === 'object' && address ? address.port : 0;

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
    const projectId = project.json().id;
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
        name: 'Checkout walkthrough',
        kind: 'CUSTOMER',
        defaultLocale: 'en',
        steps: [
          {
            position: 1,
            kind: 'EXPLAIN',
            route: '/',
            selector: { primary: '#cart', fallbacks: [] },
            title: { en: 'Open the cart', ar: 'افتح السلة' },
            description: { en: 'The cart holds the order.', ar: 'السلة فيها الطلب.' },
          },
          {
            position: 2,
            kind: 'EXPLAIN',
            route: '/',
            selector: { primary: '#checkout', fallbacks: [] },
            title: { en: 'Press checkout', ar: 'اضغط الدفع' },
            description: { en: 'This starts the order.', ar: 'ده بيبدأ الطلب.' },
          },
        ],
      },
    });
    expect(tour.statusCode).toBe(201);
    tourId = tour.json().tour.id;

    const [row] = await ctx.handle.db.select().from(tourVersions).where(eq(tourVersions.tourId, tourId));
    versionId = row!.id;

    const portal = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/portals`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { title: 'Shopfront delivery', companyName: 'Nile Retail', locale: 'en' },
    });
    const portalId = portal.json().id;
    await ctx.handle.db.update(schema.clientPortals).set({ publishedAt: new Date() }).where(eq(schema.clientPortals.id, portalId));

    await ctx.handle.db.insert(schema.tourValidations).values({
      organizationId: ctx.orgId,
      tourVersionId: versionId,
      status: 'PASSED',
      contentHash: row!.contentHash,
      checks: [{ id: 'targets-exist', status: 'PASSED', detail: 'ok' }],
      reason: null,
    });

    const submitted = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/tour-versions/${versionId}/submit`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { portalId, mode: 'LIVE' },
    });
    expect(submitted.statusCode).toBe(201);
    const approvalId = submitted.json().approval.id;
    const approved = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/approvals/${approvalId}/approve`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { comment: 'Publish it' },
    });
    expect(approved.statusCode).toBe(200);
    const published = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/tour-versions/${versionId}/publish`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { portalId, approvalId, mode: 'LIVE' },
    });
    expect(published.statusCode).toBe(201);

    const issued = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/client-portals/${portalId}/access`,
      headers: authHeaders(ctx.ownerCookie),
      payload: { label: 'client link' },
    });
    token = issued.json().token;

    // The portal page itself, with /api/portal forwarded to the real server.
    portalServer = createServer(async (request, response) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      if (url.pathname.startsWith('/api/portal/')) {
        const proxied = httpRequest(
          { host: '127.0.0.1', port: apiPort, path: url.pathname + url.search, method: request.method, headers: { ...request.headers, host: `127.0.0.1:${apiPort}` } },
          (upstream) => {
            response.writeHead(upstream.statusCode ?? 502, upstream.headers);
            upstream.pipe(response);
          },
        );
        proxied.on('error', () => {
          response.writeHead(502).end();
        });
        request.pipe(proxied);
        return;
      }
      const file = url.pathname.startsWith('/p/') || url.pathname === '/' ? '/index.html' : url.pathname;
      try {
        const body = await readFile(path.join(dist, file));
        response.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' });
        response.end(body);
      } catch {
        response.writeHead(200, { 'content-type': 'text/html' });
        response.end(await readFile(path.join(dist, 'index.html')));
      }
    });
    await new Promise<void>((resolve) => portalServer!.listen(0, '127.0.0.1', () => resolve()));
    const portalAddress = portalServer.address();
    portalBase = `http://127.0.0.1:${typeof portalAddress === 'object' && portalAddress ? portalAddress.port : 0}`;
  }, 120_000);

  afterAll(async () => {
    await new Promise<void>((resolve) => (portalServer ? portalServer.close(() => resolve()) : resolve()));
    await ctx.app.close();
    await ctx.handle.close();
  });

  it('runs the tour to completion at 390px and records one start and one completion', async () => {
    const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    try {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(String(error)));

      await page.goto(`${portalBase}/p/${token}`, { waitUntil: 'networkidle' });
      await page.waitForSelector('[data-testid="portal-tours"]', { timeout: 20_000 });
      await page.click('[data-testid="portal-tour-open-tour-1"]').catch(async () => {
        await page.locator('[data-testid^="portal-tour-open-"]').first().click();
      });
      await page.waitForSelector('[data-testid="portal-tour-player"]', { timeout: 20_000 });
      await page.click('[data-testid="portal-tour-next"]');
      await page.click('[data-testid="portal-tour-next"]');
      await page.waitForSelector('[data-testid="portal-tour-finished"]', { timeout: 20_000 });
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }

    // The events are sent with fetch(); give the last batch a moment to land.
    let body: Record<string, unknown> = {};
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const analytics = await ctx.app.inject({
        method: 'GET',
        url: `/api/v1/tours/${tourId}/analytics`,
        headers: authHeaders(ctx.ownerCookie),
      });
      body = analytics.json();
      if (body.completions === 1) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    expect(body.starts).toBe(1);
    expect(body.completions).toBe(1);
    expect(body.completionRate).toBe(1);
  }, 120_000);
});
