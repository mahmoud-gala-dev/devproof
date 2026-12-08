#!/usr/bin/env node
/**
 * The publish-keys card, in a real browser: create a key, see the secret once, see
 * only the prefix in the list, then revoke it.
 *
 *   node apps/dashboard/scripts/tour-keys-browser-check.mjs --out /downloads/tour-keys.png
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

const keys = [];
let created = 0;

const project = { id: 'project-1', name: 'Shop', type: 'WEB_APP', status: 'ACTIVE' };

function payloadFor(apiPath, method) {
  if (apiPath === '/auth/me') return { user: { id: 'user-1', email: 'owner@example.test', name: 'Owner', role: 'OWNER' }, expiresAt: new Date(Date.now() + 3_600_000).toISOString() };
  if (apiPath === '/meta') return { phase: { part: 2, implemented: [1, 2, 3, 4] }, drivers: { queue: 'sql', storage: 'local-fs' }, version: '0.1.0' };
  if (apiPath === '/projects') return { items: [project], total: 1, page: 1, pageSize: 20 };
  if (apiPath === '/projects/project-1/versions') return { items: [{ id: 'version-1', label: 'v1', isCurrent: true }] };
  if (apiPath === '/projects/project-1/tours')
    return {
      items: [
        {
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
          lastValidationStatus: null,
          updatedAt: new Date().toISOString(),
        },
      ],
    };
  if (apiPath === '/tours/tour-1')
    return {
      tour: { id: 'tour-1', key: 'onboarding', name: 'Onboarding', kind: 'CUSTOMER', status: 'ACTIVE', defaultLocale: 'en', projectId: 'project-1', projectVersionId: 'version-1' },
      version: { id: 'version-2', tourId: 'tour-1', versionNumber: 1, status: 'DRAFT', contentHash: 'a'.repeat(64), projectVersionLabel: 'v1' },
      steps: [],
      branches: [],
    };
  if (apiPath === '/projects/project-1/tour-scans') return { items: [] };
  if (apiPath === '/projects/project-1/tour-keys' && method === 'POST') {
    created += 1;
    const row = { id: `key-${created}`, prefix: 'pk_live_abcd12', origins: ['https://shop.example'], mode: 'LIVE', revokedAt: null, lastUsedAt: null, createdAt: new Date().toISOString() };
    keys.push(row);
    return { key: { id: row.id, secret: 'pk_live_abcd12SECRET', prefix: row.prefix, origins: row.origins, mode: 'LIVE' }, note: 'once' };
  }
  if (apiPath.startsWith('/projects/project-1/tours/generation-preview'))
    return {
      ready: false,
      code: 'NO_SCAN',
      reason: 'No scan recorded for this project yet.',
      scan: { scanRunId: null, baseUrl: null, status: null, pageCount: 0, elementCount: 0, trimmed: false, pages: [] },
      provider: null,
      estimate: { inputTokens: 0, outputTokens: 0, costUsd: 0, pricingKnown: false, basis: 'No scan' },
    };
  if (apiPath === '/projects/project-1/tour-keys') return { items: keys };
  if (apiPath.startsWith('/projects/project-1/tour-keys/')) {
    const id = apiPath.split('/').pop();
    const row = keys.find((entry) => entry.id === id);
    if (row) row.revokedAt = new Date().toISOString();
    return { key: { id, revokedAt: row?.revokedAt } };
  }
  return { items: [] };
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/v1/')) {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(payloadFor(url.pathname.slice('/api/v1'.length), request.method)));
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
const out = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : '/downloads/tour-keys.png';

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(String(error)));

const report = { url: `${base}/tours`, emptyState: false, secretShown: false, listShowsPrefixOnly: false, revoked: false, pageErrors, screenshot: out };

try {
  await page.goto(`${base}/tours`, { waitUntil: 'networkidle' });
  try {
    await page.waitForSelector('[data-testid="tour-keys"]', { timeout: 20_000 });
  } catch (error) {
    console.error(JSON.stringify({ text: (await page.locator('body').innerText()).slice(0, 800), pageErrors }, null, 2));
    throw error;
  }
  report.emptyState = (await page.locator('[data-testid="keys-empty"]').count()) === 1;

  await page.fill('[data-testid="key-origin"]', 'https://shop.example');
  await page.click('[data-testid="key-create"]');
  await page.waitForSelector('[data-testid="key-secret-value"]', { timeout: 10_000 });
  report.secretShown = (await page.locator('[data-testid="key-secret-value"]').textContent())?.trim() === 'pk_live_abcd12SECRET';

  await page.waitForSelector('[data-testid="key-row-key-1"]', { timeout: 10_000 });
  const rowText = (await page.locator('[data-testid="key-row-key-1"]').innerText()).trim();
  report.listShowsPrefixOnly = rowText.includes('pk_live_abcd12') && !rowText.includes('SECRET');

  await page.click('[data-testid="key-revoke-key-1"]');
  await page.waitForFunction(() => document.querySelector('[data-testid="key-state-key-1"]')?.textContent?.includes('Revoked') ?? false, { timeout: 10_000 });
  report.revoked = true;

  await page.screenshot({ path: out, fullPage: true });
} finally {
  await browser.close();
  server.close();
}

console.log(JSON.stringify(report, null, 2));
if (!report.emptyState || !report.secretShown || !report.listShowsPrefixOnly || !report.revoked || report.pageErrors.length > 0) process.exitCode = 1;
