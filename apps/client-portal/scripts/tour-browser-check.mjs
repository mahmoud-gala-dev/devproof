#!/usr/bin/env node
/**
 * The client portal's tours section, in a real browser: the published tour is listed
 * with its mode, and opening it runs full-page with steps that advance and a finish.
 *
 *   node apps/client-portal/scripts/tour-browser-check.mjs --out /downloads/portal-tour.png
 *
 * Needs `apps/client-portal/dist` built.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extname, join, normalize } from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const dist = path.join(root, 'apps/client-portal/dist');
const requireFromScanner = createRequire(path.join(root, 'packages/tour-scanner/package.json'));
const { chromium } = requireFromScanner('playwright-core');

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
const argOf = (flag, fallback) => (process.argv.includes(flag) ? process.argv[process.argv.indexOf(flag) + 1] : fallback);
const out = argOf('--out', '/downloads/portal-tour.png');
const token = 'tok_test_1234567890';
const arabicToken = 'tok_test_arabic_1234';

const payload = {
  portal: {
    id: 'portal-1',
    title: 'Shopfront delivery',
    companyName: 'Nile Retail',
    accentColor: '#12b981',
    introduction: 'Everything we built for your storefront.',
    features: [],
    deliveryNotes: null,
    contactEmail: null,
    contactPhone: null,
    locale: 'en',
    theme: 'light',
    logoUrl: null,
    publishedAt: new Date().toISOString(),
    expiresAt: null,
  },
  project: { name: 'Shopfront', summary: null, type: 'WEB_APP', technologyTags: [] },
  files: [],
};

const tours = {
  tours: [{ tourId: 'tour-1', versionId: 'version-2', name: 'Checkout walkthrough', mode: 'LIVE', defaultLocale: 'en', stepCount: 2, durationMs: 8000, publishedAt: new Date().toISOString() }],
};

const config = {
  tourId: 'tour-1',
  versionId: 'version-2',
  name: 'Checkout walkthrough',
  mode: 'LIVE',
  defaultLocale: 'en',
  steps: [
    { id: 'step-1', position: 0, title: { en: 'Open the cart', ar: 'افتح السلة' }, description: { en: 'The cart holds what the customer picked.', ar: 'السلة فيها اللي العميل اختاره.' } },
    { id: 'step-2', position: 1, title: { en: 'Press checkout', ar: 'اضغط الدفع' }, description: { en: 'This is the button that starts the order.', ar: 'ده الزرار اللي بيبدأ الطلب.' } },
  ],
};

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1');
  const json = (body, status = 200) => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(body));
  };
  if (url.pathname === `/api/portal/${token}`) return json(payload);
  if (url.pathname === `/api/portal/${arabicToken}`) return json({ ...payload, portal: { ...payload.portal, id: 'portal-ar', locale: 'ar' } });
  if (url.pathname === `/api/portal/${arabicToken}/tours`) return json(tours);
  if (url.pathname === `/api/portal/${arabicToken}/tours/tour-1/config`) return json(config);
  if (url.pathname === `/api/portal/${token}/tours`) return json(tours);
  if (url.pathname === `/api/portal/${token}/tours/tour-1/config`) return json(config);
  if (url.pathname === `/api/portal/${token}/tours/tour-1/sessions`) return json({ sessionId: 's-1', versionId: 'version-2' }, 201);
  if (url.pathname === `/api/portal/${token}/tour-sessions/events`) return json({ accepted: 1 }, 202);

  const file = url.pathname.startsWith('/p/') ? '/index.html' : url.pathname === '/' ? '/index.html' : url.pathname;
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
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(String(error)));

const report = { url: `${base}/p/${token}`, sectionVisible: false, listed: null, playerOpened: false, firstStep: null, secondStep: null, finished: false, pageErrors, screenshot: out, narrowScreenshot: out.replace(/\.png$/, '-390.png') };

try {
  await page.goto(`${base}/p/${token}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid="portal-tours"]', { timeout: 20_000 });
  report.sectionVisible = true;
  report.listed = (await page.locator('[data-testid="portal-tour-tour-1"]').innerText()).replace(/\s+/g, ' ').trim();

  await page.click('[data-testid="portal-tour-open-tour-1"]');
  await page.waitForSelector('[data-testid="portal-tour-player"]', { timeout: 10_000 });
  report.playerOpened = true;
  report.overlayBackground = await page.evaluate(() => {
    const node = document.querySelector('[data-testid="portal-tour-player"]');
    return node ? getComputedStyle(node).backgroundColor : null;
  });
  report.firstStep = (await page.locator('[data-testid="portal-tour-player"]').innerText()).replace(/\s+/g, ' ').slice(0, 160);

  await page.click('[data-testid="portal-tour-next"]');
  report.secondStep = (await page.locator('[data-testid="portal-tour-player"]').innerText()).replace(/\s+/g, ' ').slice(0, 160);
  await page.screenshot({ path: report.narrowScreenshot });

  await page.click('[data-testid="portal-tour-next"]');
  await page.waitForSelector('[data-testid="portal-tour-finished"]', { timeout: 10_000 });
  report.finished = true;

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.click('[data-testid="portal-tour-close"]');
  await page.waitForSelector('[data-testid="portal-tours"]', { timeout: 10_000 });
  await page.screenshot({ path: out, fullPage: true });

  // Both directions at phone width, with the language switch actually working.
  await page.setViewportSize({ width: 390, height: 844 });
  const toggle = page.locator('header button').first();
  await toggle.click();
  await page.waitForFunction(() => document.documentElement.dir === 'rtl', { timeout: 10_000 });
  report.arabicDir = await page.evaluate(() => document.documentElement.dir);
  report.arabicSection = (await page.locator('[data-testid="portal-tours"]').innerText()).replace(/\s+/g, ' ').trim();
  report.arabicScreenshot = out.replace(/\.png$/, '-ar-390.png');
  await page.screenshot({ path: report.arabicScreenshot, fullPage: true });

  // A portal whose own language is Arabic opens in Arabic, before anyone touches the switch.
  const arabicPage = await browser.newPage({ viewport: { width: 390, height: 844 } });
  arabicPage.on('pageerror', (error) => pageErrors.push(String(error)));
  await arabicPage.goto(`${base}/p/${arabicToken}`, { waitUntil: 'networkidle' });
  await arabicPage.waitForSelector('[data-testid="portal-tours"]', { timeout: 20_000 });
  report.defaultLocaleDir = await arabicPage.evaluate(() => document.documentElement.dir);
  report.defaultLocaleSection = (await arabicPage.locator('[data-testid="portal-tours"]').innerText()).replace(/\s+/g, ' ').trim();
  await arabicPage.close();
} finally {
  await browser.close();
  server.close();
}

console.log(JSON.stringify(report, null, 2));
if (!report.sectionVisible || !report.playerOpened || !report.finished || report.pageErrors.length > 0) process.exitCode = 1;
if (report.arabicDir !== 'rtl') process.exitCode = 1;
if (report.defaultLocaleDir !== 'rtl') process.exitCode = 1;
if (!report.defaultLocaleSection || !report.defaultLocaleSection.includes('جولات')) process.exitCode = 1;
if (!report.arabicSection || !report.arabicSection.includes('جولات')) process.exitCode = 1;
// rgba(...) with an alpha below 1 lets the portal page show through the player.
if (!report.overlayBackground || report.overlayBackground.startsWith('rgba')) process.exitCode = 1;
