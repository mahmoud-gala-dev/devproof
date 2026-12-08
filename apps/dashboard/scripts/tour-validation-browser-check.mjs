#!/usr/bin/env node
/**
 * The validation card, in a real browser, in both states it exists for: a version
 * that was never checked says "not verified", and a failed run shows the check
 * that failed with its selector.
 *
 *   node apps/dashboard/scripts/tour-validation-browser-check.mjs --scenario none --out /downloads/tour-validation-none.png
 *   node apps/dashboard/scripts/tour-validation-browser-check.mjs --scenario failed --out /downloads/tour-validation-failed.png
 *
 * Needs `apps/dashboard/dist` built (npm run build there).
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
const scenario = argOf('--scenario', 'none');
const out = argOf('--out', `/downloads/tour-validation-${scenario}.png`);

const HASH = 'a'.repeat(64);

const failedRun = {
  id: 'validation-1',
  status: 'FAILED',
  contentHash: HASH,
  reason: '1 of 9 checks failed: selectors-stable',
  finishedAt: new Date().toISOString(),
  createdAt: new Date().toISOString(),
  checks: [
    { id: 'targets-exist', status: 'PASSED', detail: '4 selectors resolved on their routes.' },
    { id: 'selectors-stable', status: 'FAILED', detail: 'step 2 "#cta" matches 3 elements', position: 2, selector: '#cta' },
    { id: 'routes-accessible', status: 'PASSED', detail: '2 routes answered below 400 without a login redirect.' },
    { id: 'interactions-work', status: 'SKIPPED', detail: 'No step declares an interaction.' },
    { id: 'navigation-order', status: 'PASSED', detail: 'Walked all 4 steps in order.' },
    { id: 'mobile-layout', status: 'PASSED', detail: '4 steps held at 390x844.' },
    { id: 'tooltips-visible', status: 'PASSED', detail: '4 tooltips were visible and uncovered.' },
    { id: 'no-sensitive-data', status: 'PASSED', detail: '2 routes carried no password value, token shape or unlisted address.' },
    { id: 'no-outdated-steps', status: 'SKIPPED', detail: 'None of the 4 steps records the project version its selector came from, so staleness could not be judged.' },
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
  stepCount: 4,
  lastValidationStatus: scenario === 'failed' ? 'FAILED' : null,
  updatedAt: new Date().toISOString(),
};

function payloadFor(apiPath, method) {
  if (apiPath === '/auth/me')
    return { user: { id: 'user-1', email: 'owner@example.test', name: 'Owner', role: 'OWNER' }, expiresAt: new Date(Date.now() + 3_600_000).toISOString() };
  if (apiPath === '/meta') return { phase: { part: 2, implemented: [1, 2, 3, 4] }, drivers: { queue: 'sql', storage: 'local-fs' }, version: '0.1.0' };
  if (apiPath === '/projects') return { items: [{ id: 'project-1', name: 'Shop', type: 'WEB_APP', status: 'ACTIVE' }], total: 1, page: 1, pageSize: 20 };
  if (apiPath === '/projects/project-1/versions') return { items: [{ id: 'version-1', label: 'v1', isCurrent: true }] };
  if (apiPath === '/projects/project-1/tours') return { items: [tour] };
  if (apiPath === '/tours/tour-1')
    return {
      tour: { id: 'tour-1', key: 'onboarding', name: 'Onboarding', kind: 'CUSTOMER', status: 'ACTIVE', defaultLocale: 'en', projectId: 'project-1', projectVersionId: 'version-1' },
      version: { id: 'version-2', tourId: 'tour-1', versionNumber: 1, status: 'DRAFT', contentHash: HASH, projectVersionLabel: 'v1' },
      steps: [
        { id: 'step-1', position: 1, kind: 'EXPLAIN', route: '/', selector: { primary: '#hero', fallbacks: [] }, targetLabel: 'Hero', title: { en: 'Welcome' } },
        { id: 'step-2', position: 2, kind: 'ACTION', route: '/', selector: { primary: '#cta', fallbacks: [] }, targetLabel: 'Start', title: { en: 'Press start' } },
      ],
      branches: [],
    };
  if (apiPath === '/tour-versions/version-2/validations') return { items: scenario === 'failed' ? [failedRun] : [] };
  if (apiPath === '/tour-versions/version-2/validate' && method === 'POST') return { queued: false };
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
  return { items: [] };
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/v1/')) {
    const apiPath = url.pathname.slice('/api/v1'.length);
    if (apiPath === '/tour-versions/version-2/validate' && request.method === 'POST') {
      response.writeHead(409, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify({
          error: {
            code: 'CONFLICT',
            message: 'No local agent is paired and online, so this validation would never run. Pair an agent on the Local Agents page, then start it.',
          },
        }),
      );
      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(payloadFor(apiPath, request.method)));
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
const page = await browser.newPage({ viewport: { width: 1440, height: 1200 } });
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(String(error)));

const report = { scenario, url: `${base}/tours`, cardVisible: false, badge: null, emptyState: false, failedRow: null, selectorShown: false, pageErrors, screenshot: out };

try {
  await page.goto(`${base}/tours`, { waitUntil: 'networkidle' });
  try {
    await page.waitForSelector('[data-testid="tour-validation"]', { timeout: 20_000 });
  } catch (error) {
    console.error(JSON.stringify({ text: (await page.locator('body').innerText()).slice(0, 1200), pageErrors }, null, 2));
    throw error;
  }
  report.cardVisible = true;
  report.badge = (await page.locator('[data-testid="validation-badge"]').first().innerText()).trim();

  if (scenario === 'none') {
    report.emptyState = (await page.locator('[data-testid="validation-empty"]').count()) === 1;
  } else {
    const row = page.locator('[data-testid="validation-check-selectors-stable"]');
    await row.waitFor({ timeout: 10_000 });
    report.failedRow = (await row.innerText()).replace(/\s+/g, ' ').trim();
    report.selectorShown = report.failedRow.includes('#cta') && report.failedRow.includes('FAILED');
    await page.locator('[data-testid="tour-validation"]').screenshot({ path: out });
    await page.screenshot({ path: out.replace(/\.png$/, '-page.png'), fullPage: true });
  }
  if (scenario === 'none') {
    await page.click('[data-testid="validation-run"]');
    await page.waitForSelector('[data-testid="validation-outcome"]', { timeout: 10_000 });
    report.agentRefusal = (await page.locator('[data-testid="validation-outcome"]').innerText()).replace(/\s+/g, ' ').trim();
    report.agentRefusalShown = report.agentRefusal.includes('No local agent');
    await page.locator('[data-testid="tour-validation"]').screenshot({ path: out });
  }
} finally {
  await browser.close();
  server.close();
}

console.log(JSON.stringify(report, null, 2));
if (!report.cardVisible || report.pageErrors.length > 0) process.exitCode = 1;
if (scenario === 'none' && !report.emptyState) process.exitCode = 1;
if (scenario === 'none' && !report.agentRefusalShown) process.exitCode = 1;
if (scenario === 'failed' && !report.selectorShown) process.exitCode = 1;
