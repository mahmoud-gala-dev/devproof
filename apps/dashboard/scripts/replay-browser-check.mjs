#!/usr/bin/env node
/**
 * Recorded mode, end to end, in a real browser:
 *   capture a page with rrweb using the product's own config, pack it, refuse it if a
 *   password value survived, then serve it to the replay page and check the banner.
 *
 *   node apps/dashboard/scripts/replay-browser-check.mjs --out /downloads/tour-replay.png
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
const requireFromRecorder = createRequire(path.join(root, 'packages/tour-recorder/package.json'));
// rrweb's exports map does not expose the UMD build, so it is found next to the entry.
const rrwebEntry = requireFromRecorder.resolve('rrweb');
const rrwebUmd = path.join(path.dirname(rrwebEntry), 'rrweb.umd.min.cjs');

const recorder = await import(path.join(root, 'packages/tour-recorder/dist/index.js'));

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };

let recording = null;

const captureHtml = `<!doctype html>
<html><body>
  <h1>Checkout</h1>
  <form>
    <label>Email <input id="email" type="email" name="email" /></label>
    <label>Password <input id="password" type="password" name="password" /></label>
    <label>Card note <input id="note" type="text" name="note" /></label>
    <button id="pay" type="button">Pay</button>
  </form>
</body></html>`;

const project = { id: 'project-1', name: 'Shop', type: 'WEB_APP', status: 'ACTIVE' };

function payloadFor(apiPath, method) {
  if (apiPath === '/auth/me') return { user: { id: 'user-1', email: 'owner@example.test', name: 'Owner', role: 'OWNER' }, expiresAt: new Date(Date.now() + 3_600_000).toISOString() };
  if (apiPath === '/meta') return { phase: { part: 2, implemented: [1, 2, 3, 4] }, drivers: { queue: 'sql', storage: 'local-fs' }, version: '0.1.0' };
  if (apiPath === '/projects') return { items: [project], total: 1, page: 1, pageSize: 20 };
  if (apiPath.startsWith('/artifacts/')) return recording;
  if (apiPath === '/projects/project-1/versions') return { items: [{ id: 'version-1', label: 'v1', isCurrent: true }] };
  if (apiPath === '/projects/project-1/tours') return { items: [] };
  if (apiPath === '/projects/project-1/tour-scans') return { items: [] };
  if (apiPath === '/projects/project-1/tour-keys') return { items: [] };
  return { items: [] };
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1');
  if (url.pathname === '/capture') {
    response.writeHead(200, { 'content-type': 'text/html' }).end(captureHtml);
    return;
  }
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
const out = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : '/downloads/tour-replay.png';

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(String(error)));
const report = { capture: null, pack: null, passwordLeak: null, replay: null, pageErrors, screenshot: out };

try {
  // 1. Capture with the product's own rrweb config.
  await page.goto(`${base}/capture`, { waitUntil: 'load' });
  await page.addScriptTag({ path: rrwebUmd });
  const config = recorder.rrwebRecordConfig({ blockSelector: '[data-devproof-redact]' });
  const startedAt = Date.now();
  await page.evaluate(
    ({ config }) => {
      window.__dpEvents = [];
      window.__dpStop = window.rrweb.record({ emit: (event) => window.__dpEvents.push(event), ...config });
    },
    { config },
  );
  await page.fill('#email', 'someone@example.test');
  await page.fill('#password', 'hunter2-secret');
  await page.fill('#note', 'leave at door');
  await page.click('#pay');
  await page.waitForTimeout(300);
  const collected = await page.evaluate(() => {
    window.__dpStop();
    return window.__dpEvents;
  });
  const endedAt = Date.now();
  report.capture = { events: collected.length, startedAt, endedAt };

  // 2. Pack it, and refuse it if a password value survived.
  const packed = recorder.packReplay({ events: collected, startedAt, endedAt });
  report.pack = packed.ok ? { ok: true, bytes: packed.bytes } : { ok: false, reason: packed.reason };
  const serialized = JSON.stringify(collected);
  report.passwordLeak = {
    finding: recorder.findPasswordValue(collected),
    containsTypedPassword: serialized.includes('hunter2-secret'),
  };

  if (!packed.ok) throw new Error(`the capture was refused: ${packed.reason}`);

  // 3. Serve it to the replay page and check what a person sees.
  recording = JSON.parse(packed.payload);
  await page.goto(`${base}/replay/artifact-1`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid="replay-banner"]', { timeout: 20_000 });
  const banner = (await page.locator('[data-testid="replay-banner"]').innerText()).trim();
  const playerPresent = (await page.locator('.rr-player, [data-testid="replay-host"] *').count()) > 0;
  report.replay = { banner, playerPresent, url: `${base}/replay/artifact-1` };
  await page.screenshot({ path: out, fullPage: true });
} finally {
  await browser.close();
  server.close();
}

console.log(JSON.stringify(report, null, 2));
const ok =
  report.capture?.events > 0 &&
  report.pack?.ok === true &&
  report.passwordLeak?.finding === null &&
  report.passwordLeak?.containsTypedPassword === false &&
  report.replay?.banner?.includes('not the live application') &&
  report.replay?.playerPresent === true &&
  report.pageErrors.length === 0;
if (!ok) process.exitCode = 1;
