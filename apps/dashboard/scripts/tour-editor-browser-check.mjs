#!/usr/bin/env node
/**
 * Opens the built dashboard's tour editor in a real browser and drags a step with
 * a real mouse. The API is stubbed at the network layer, so this proves the page
 * renders and the drag works in a browser; it does not prove the server.
 *
 * Run: node apps/dashboard/scripts/tour-editor-browser-check.mjs [--out FILE]
 * Needs: a built dashboard, Chrome, and playwright-core (the scanner already has it).
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const dist = normalize(join(here, '..', 'dist'));
const requireFromScanner = createRequire(new URL('../../../packages/tour-scanner/package.json', import.meta.url));
const { chromium } = requireFromScanner('playwright-core');

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };

const step = (position, route, selector, en, ar, kind = 'EXPLAIN') => ({
  id: `step-${position}`,
  position,
  kind,
  route,
  selector: { primary: selector, fallbacks: [] },
  targetLabel: en,
  title: { en, ar },
  description: { en: `${en} copy`, ar: `${ar} نسخة` },
  tooltipPosition: 'auto',
  spotlight: {},
  durationMs: 0,
  expectedAction: {},
  completionCondition: {},
  narrationScript: position === 1 ? { en: 'Press the button to start', ar: 'اضغط الزر عشان تبدأ' } : {},
});

const steps = [
  step(1, '/', '[data-testid="cta"]', 'Start here', 'ابدأ من هنا'),
  step(2, '/dashboard', '[data-testid="stats"]', 'Your numbers', 'أرقامك'),
  step(3, '/reports', '#export', 'Export the report', 'صدّر التقرير', 'ACTION'),
];

const tour = {
  tour: { id: 'tour-1', key: 'onboarding', name: 'Onboarding tour', kind: 'CUSTOMER', status: 'ACTIVE', defaultLocale: 'en', projectId: 'project-1', projectVersionId: 'version-1', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
  version: { id: 'version-2', tourId: 'tour-1', projectVersionId: 'version-1', projectVersionLabel: 'v1', versionNumber: 2, status: 'DRAFT', contentHash: 'a'.repeat(64), notes: null, createdAt: new Date().toISOString(), lastValidation: null },
  steps,
  branches: [],
};

const versions = {
  items: [
    { id: 'version-2', versionNumber: 2, status: 'DRAFT', contentHash: 'a'.repeat(64), notes: null, createdAt: new Date().toISOString() },
    { id: 'version-1', versionNumber: 1, status: 'PUBLISHED', contentHash: 'b'.repeat(64), notes: 'first release', createdAt: new Date(Date.now() - 86_400_000).toISOString() },
  ],
};

function payloadFor(apiPath) {
  if (apiPath === '/auth/me') return { user: { id: 'user-1', email: 'owner@example.test', name: 'Owner', role: 'OWNER' }, expiresAt: new Date(Date.now() + 3_600_000).toISOString() };
  if (apiPath === '/tours/tour-1') return tour;
  if (apiPath === '/tours/tour-1/versions') return versions;
  if (apiPath.endsWith('/narrations')) {
    return {
      items: [
        { stepId: 'step-1', position: 1, locale: 'en', scriptHash: 'c'.repeat(64), storedHash: 'c'.repeat(64), stale: false, artifactId: 'artifact-1', provider: 'openai', voice: 'alloy', speed: 1, createdAt: new Date().toISOString() },
        { stepId: 'step-1', position: 1, locale: 'ar', scriptHash: 'd'.repeat(64), storedHash: 'e'.repeat(64), stale: true, artifactId: 'artifact-2', provider: 'openai', voice: 'alloy', speed: 1, createdAt: new Date().toISOString() },
      ],
    };
  }
  if (apiPath.startsWith('/tour-versions/')) return tour;
  // The shell reads the delivered phase from here; without it the sidebar crashes.
  if (apiPath === '/meta') return { phase: { part: 2, implemented: [1, 2, 3, 4] }, drivers: { queue: 'sql', storage: 'local-fs' }, version: '0.1.0' };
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
const out = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : '/downloads/tour-editor-browser.png';

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(String(error)));

try {
  await page.goto(`${base}/tours/tour-1`, { waitUntil: 'networkidle' });
  try {
    await page.waitForSelector('[data-testid="step-list"]', { timeout: 20_000 });
  } catch (error) {
    console.error(JSON.stringify({ url: page.url(), text: (await page.locator('body').innerText()).slice(0, 600), pageErrors }, null, 2));
    throw error;
  }

  const order = async () =>
    (await page.locator('[data-testid="step-list"] [data-testid^="step-row-"]').allTextContents()).map((text) => text.trim().slice(0, 18));
  const before = await order();

  const handle = page.locator('[data-testid="step-handle-1"]');
  const target = page.locator('[data-testid="step-row-2"]');
  const from = await handle.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error('the drag handle or the second row has no box in the browser');

  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  for (let move = 1; move <= 6; move += 1) {
    await page.mouse.move(from.x + from.width / 2, from.y + ((to.y + to.height / 2 - from.y) * move) / 6);
    await page.waitForTimeout(50);
  }
  await page.mouse.up();
  await page.waitForTimeout(500);

  const after = await order();
  const dirty = await page.locator('[data-testid="dirty-badge"]').textContent();

  // The narration panel: a recorded clip for the edited locale, and a generate
  // button that refuses while the draft is unsaved.
  // The drag above moved steps, so the step is found by its text, not its position.
  const narrationRow = page.locator('[data-testid="step-list"] [data-testid^="step-row-"]', { hasText: 'Start here' });
  await narrationRow.locator('[data-testid^="step-select-"]').click();
  await page.waitForSelector('[data-testid="narration-panel"]');
  const narration = {
    state: await page.locator('[data-testid="narration-panel"]').getAttribute('data-state'),
    label: (await page.locator('[data-testid="narration-state"]').textContent())?.trim(),
    script: await page.locator('[data-testid="inspector-narration-script"]').inputValue(),
    generateDisabled: await page.locator('[data-testid="narration-generate"]').isDisabled(),
    dirtyHint: await page.locator('[data-testid="narration-hint-dirty"]').count(),
    previewEnabled: await page.locator('[data-testid="narration-preview"]').isEnabled(),
  };
  await page.screenshot({ path: out, fullPage: true });

  const report = {
    url: `${base}/tours/tour-1`,
    before,
    after,
    orderChanged: JSON.stringify(before) !== JSON.stringify(after),
    dirtyBadge: dirty?.trim(),
    narration,
    pageErrors,
    screenshot: out,
  };
  console.log(JSON.stringify(report, null, 2));
  if (!report.orderChanged) process.exitCode = 1;
  if (report.narration.state !== 'ready' || !report.narration.generateDisabled || report.narration.dirtyHint !== 1) process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
