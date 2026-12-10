#!/usr/bin/env node
/**
 * The publish card, in a real browser: a live publication asks for an approval, and a
 * recorded one refuses to publish until the recording has actually been drawn.
 *
 *   node apps/dashboard/scripts/tour-publish-browser-check.mjs --out /downloads/tour-publish.png
 *
 * Needs `apps/dashboard/dist` built.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extname, join, normalize } from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const dist = path.join(root, 'apps/dashboard/dist');
const requireFromScanner = createRequire(path.join(root, 'packages/tour-scanner/package.json'));
const { chromium } = requireFromScanner('playwright-core');

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
const argOf = (flag, fallback) => (process.argv.includes(flag) ? process.argv[process.argv.indexOf(flag) + 1] : fallback);
const out = argOf('--out', '/downloads/tour-publish.png');

const HASH = 'a'.repeat(64);

const recording = {
  version: 1,
  startedAt: 0,
  endedAt: 4000,
  events: [
    { type: 4, data: { href: 'https://shop.example.test/', width: 900, height: 420 } },
    {
      type: 2,
      data: {
        node: {
          type: 0,
          id: 1,
          childNodes: [
            {
              type: 2,
              tagName: 'html',
              attributes: {},
              id: 2,
              childNodes: [
                {
                  type: 2,
                  tagName: 'body',
                  attributes: { style: 'margin:0;font-family:sans-serif;padding:24px' },
                  id: 3,
                  childNodes: [
                    {
                      type: 2,
                      tagName: 'h1',
                      attributes: {},
                      id: 4,
                      childNodes: [{ type: 3, id: 5, textContent: 'Recorded tour: the checkout button' }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
    },
  ],
};

const tour = {
  id: 'tour-1',
  key: 'onboarding',
  name: 'Onboarding',
  kind: 'CUSTOMER',
  status: 'ACTIVE',
  defaultLocale: 'en',
  versionId: 'version-2',
  versionNumber: 1,
  versionStatus: 'DRAFT',
  stepCount: 2,
  lastValidationStatus: 'PASSED',
  updatedAt: new Date().toISOString(),
};

function payloadFor(apiPath) {
  if (apiPath === '/auth/me')
    return { user: { id: 'user-1', email: 'owner@example.test', name: 'Owner', role: 'OWNER' }, expiresAt: new Date(Date.now() + 3_600_000).toISOString() };
  if (apiPath === '/meta') return { phase: { part: 2, implemented: [1, 2, 3, 4] }, drivers: { queue: 'sql', storage: 'local-fs' }, version: '0.1.0' };
  if (apiPath === '/projects') return { items: [{ id: 'project-1', name: 'Shop', type: 'WEB_APP', status: 'ACTIVE' }], total: 1, page: 1, pageSize: 20 };
  if (apiPath === '/projects/project-1/versions') return { items: [{ id: 'version-1', label: 'v1', isCurrent: true }] };
  if (apiPath === '/projects/project-1/tours') return { items: [tour] };
  if (apiPath === '/projects/project-1/portals') return { items: [{ id: 'portal-1', title: 'Shopfront delivery' }] };
  if (apiPath === '/projects/project-1/artifacts')
    return { items: [{ id: 'artifact-1', kind: 'VIDEO', mimeType: 'application/json', byteSize: 900, originalName: 'recording.json', createdAt: new Date().toISOString(), url: '/api/v1/artifacts/artifact-1/file' }] };
  if (apiPath === '/artifacts/artifact-1/file') return recording;
  if (apiPath === '/tour-versions/version-2/publications') return { items: [] };
  if (apiPath === '/tours/tour-1/analytics')
    return {
      tourId: 'tour-1',
      starts: 12,
      completions: 7,
      completionRate: 7 / 12,
      averageDurationMs: 41_000,
      sessions: 12,
      failedInteractions: 3,
      perStep: [
        { position: 0, stepId: 'step-1', abandoned: 2 },
        { position: 1, stepId: 'step-2', abandoned: 3 },
      ],
    };
  if (apiPath === '/tour-versions/version-2/validations')
    return {
      items: [
        {
          id: 'validation-1',
          status: 'PASSED',
          contentHash: HASH,
          reason: null,
          finishedAt: new Date().toISOString(),
          createdAt: new Date().toISOString(),
          checks: [{ id: 'targets-exist', status: 'PASSED', detail: '2 selectors resolved on their routes.' }],
        },
      ],
    };
  if (apiPath === '/projects/project-1/tour-scans') return { items: [] };
  if (apiPath === '/projects/project-1/tour-keys') return { items: [] };
  if (apiPath.startsWith('/projects/project-1/tours/generation-preview'))
    return {
      ready: false,
      code: 'NO_SCAN',
      reason: 'No scan recorded for this project yet.',
      scan: { scanRunId: null, baseUrl: null, status: null, pageCount: 0, elementCount: 0, trimmed: false, pages: [] },
      provider: null,
      estimate: { inputTokens: 0, outputTokens: 0, costUsd: 0, pricingKnown: false, basis: 'No scan' },
    };
  if (apiPath === '/tours/tour-1')
    return {
      tour: { id: 'tour-1', key: 'onboarding', name: 'Onboarding', kind: 'CUSTOMER', status: 'ACTIVE', defaultLocale: 'en', projectId: 'project-1', projectVersionId: 'version-1' },
      version: { id: 'version-2', tourId: 'tour-1', versionNumber: 1, status: 'DRAFT', contentHash: HASH, projectVersionLabel: 'v1' },
      steps: [{ id: 'step-1', position: 1, kind: 'EXPLAIN', route: '/', selector: { primary: '#hero', fallbacks: [] }, targetLabel: 'Hero', title: { en: 'Welcome' } }],
      branches: [],
    };
  return { items: [] };
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/v1/')) {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(payloadFor(url.pathname.slice('/api/v1'.length))));
    return;
  }
  const file = url.pathname === '/' ? '/index.html' : url.pathname;
  const candidate = normalize(join(dist, file));
  try {
    const body = await readFile(candidate);
    response.writeHead(200, { 'content-type': MIME[extname(candidate)] ?? 'application/octet-stream' });
    response.end(body);
  } catch {
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end(await readFile(join(dist, 'index.html')));
  }
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 1400 } });
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(String(error)));

const report = { url: `${base}/tours`, cardVisible: false, liveButtonDisabled: null, recordedButtonBeforePreview: null, previewMounted: false, previewText: null, buttonAfterPreview: null, pageErrors, screenshot: out };

try {
  await page.goto(`${base}/tours`, { waitUntil: 'networkidle' });
  try {
    await page.waitForSelector('[data-testid="tour-publish-card"]', { timeout: 15_000 });
  } catch (error) {
    console.error(JSON.stringify({ body: (await page.locator('body').innerText()).slice(0, 1500), pageErrors }, null, 2));
    throw error;
  }
  report.cardVisible = true;

  // Live mode: choosing a portal is enough, no preview is required.
  await page.selectOption('[data-testid="publish-portal"]', 'portal-1');
  report.liveButtonDisabled = await page.locator('[data-testid="publish-request"]').isDisabled();
  report.liveScreenshot = out.replace(/\.png$/, '-live.png');
  await page.locator('[data-testid="tour-publish-card"]').screenshot({ path: report.liveScreenshot });

  // Recorded mode: the publish request stays closed until the recording is drawn.
  await page.selectOption('[data-testid="publish-mode"]', 'RECORDED');
  report.recordedButtonBeforePreview = await page.locator('[data-testid="publish-request"]').isDisabled();
  await page.waitForSelector('[data-testid="tour-recording-preview"]', { timeout: 20_000 });
  report.previewMounted = true;
  await page.waitForFunction(() => {
    const node = document.querySelector('[data-testid="tour-recording-preview"]');
    return Boolean(node && node.querySelector('.rr-player, .rr-controller, canvas, iframe, div div'));
  }, { timeout: 20_000 });
  report.previewText = (await page.locator('[data-testid="tour-publish-card"]').innerText()).replace(/\s+/g, ' ').slice(0, 400);
  report.buttonAfterPreview = await page.locator('[data-testid="publish-request"]').isDisabled();
  await page.locator('[data-testid="tour-publish-card"]').screenshot({ path: out });

  await page.waitForSelector('[data-testid="tour-analytics"]', { timeout: 20_000 });
  report.analyticsText = (await page.locator('[data-testid="tour-analytics"]').innerText()).replace(/\s+/g, ' ').trim();
  report.analyticsScreenshot = out.replace(/\.png$/, '-analytics.png');
  await page.locator('[data-testid="tour-analytics"]').screenshot({ path: report.analyticsScreenshot });
} finally {
  await browser.close();
  server.close();
}

console.log(JSON.stringify(report, null, 2));
if (!report.cardVisible || report.pageErrors.length > 0) process.exitCode = 1;
if (report.liveButtonDisabled !== false) process.exitCode = 1;
if (report.recordedButtonBeforePreview !== true) process.exitCode = 1;
if (!report.previewMounted) process.exitCode = 1;
if (!report.analyticsText || !report.analyticsText.includes('58%')) process.exitCode = 1;
