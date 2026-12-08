#!/usr/bin/env node
/**
 * The SDK, on a page with no build step: the script tag configures the client, the
 * page calls start(), the player draws, and the events reach the API.
 *
 *   node apps/dashboard/scripts/tour-sdk-browser-check.mjs
 *
 * Exits non-zero when the tour does not draw, does not finish, or the events do
 * not arrive. Needs `packages/tour-sdk/dist/tour.global.js` (npm run build there).
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const bundlePath = path.join(root, 'packages/tour-sdk/dist/tour.global.js');

if (!existsSync(bundlePath)) {
  console.error(`missing ${bundlePath}: run "npm run build" in packages/tour-sdk first`);
  process.exit(2);
}

// playwright-core is installed once, for the scanner; reuse that copy.
const requireFromScanner = createRequire(path.join(root, 'packages/tour-scanner/package.json'));
const { chromium } = requireFromScanner('playwright-core');

const steps = [
  { id: 's1', position: 1, kind: 'EXPLAIN', route: '/', selector: { primary: '#hero', fallbacks: [] }, targetLabel: 'Hero', title: { en: 'Welcome' }, description: { en: 'The home page' }, tooltipPosition: 'bottom', spotlight: {}, durationMs: 0, expectedAction: null },
  { id: 's2', position: 2, kind: 'EXPLAIN', route: '/', selector: { primary: '#cta', fallbacks: [] }, targetLabel: 'Button', title: { en: 'Press it' }, description: { en: 'One click, then done' }, tooltipPosition: 'bottom', spotlight: {}, durationMs: 0, expectedAction: null },
];

const received = [];

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1');
  if (url.pathname === '/api/tour/config') {
    const body = { tours: [{ id: 'tour-1', key: 'onboarding', name: 'Onboarding', defaultLocale: 'en', mode: 'LIVE', steps }] };
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    return;
  }
  if (url.pathname === '/api/tour/events' && request.method === 'POST') {
    let raw = '';
    for await (const chunk of request) raw += String(chunk);
    const parsed = JSON.parse(raw);
    received.push(...parsed.events);
    response.writeHead(202, { 'content-type': 'application/json' }).end(JSON.stringify({ accepted: parsed.events.length }));
    return;
  }
  if (url.pathname === '/tour.global.js') {
    response.writeHead(200, { 'content-type': 'text/javascript' }).end(await readFile(bundlePath));
    return;
  }
  if (url.pathname === '/') {
    response.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html>
<html><body>
  <h1 id="hero">Fixture app</h1>
  <button id="cta">Start</button>
  <script src="/tour.global.js" data-devproof-key="pk_live_test"></script>
</body></html>`);
    return;
  }
  response.writeHead(404).end('not found');
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(String(error)));

const report = { url: base, list: null, drewPopover: false, reachedLastStep: false, closedAtEnd: false, eventTypes: [], sessions: 0, pageErrors };

try {
  await page.goto(base, { waitUntil: 'load' });
  report.list = await page.evaluate(async () => {
    const client = window.DevProofTours;
    await client.ready();
    const tours = client.list();
    void client.start('onboarding');
    return tours;
  });

  await page.waitForSelector('[data-dp-popover]', { timeout: 15_000 });
  report.drewPopover = true;
  report.firstText = (await page.locator('[data-dp-popover]').innerText()).trim().slice(0, 40);

  await page.locator('[data-dp-next]').click();
  await page.waitForFunction(() => document.querySelector('[data-dp-popover]')?.textContent?.includes('Press it') ?? false);
  report.reachedLastStep = true;

  await page.locator('[data-dp-next]').click();
  await page.waitForFunction(() => document.querySelector('[data-dp-popover]') === null, { timeout: 10_000 });
  report.closedAtEnd = true;
  await page.waitForTimeout(500);

  report.eventTypes = received.map((event) => event.type);
  report.sessions = new Set(received.map((event) => event.sessionId)).size;
} finally {
  await browser.close();
  server.close();
}

console.log(JSON.stringify(report, null, 2));

const ok =
  report.drewPopover &&
  report.reachedLastStep &&
  report.closedAtEnd &&
  report.eventTypes.includes('START') &&
  report.eventTypes.includes('COMPLETE') &&
  report.eventTypes.filter((type) => type === 'STEP_VIEW').length >= 2 &&
  report.sessions === 1 &&
  report.pageErrors.length === 0;

if (!ok) process.exitCode = 1;
