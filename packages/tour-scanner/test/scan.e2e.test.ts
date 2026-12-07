import { existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openScannerPage, scanSite, type ScanResult } from '../src/index.js';
import { PAGES } from './fixture/pages.js';

function findChrome(): string | null {
  for (const candidate of [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return null;
}

const chrome = findChrome();
const maybe = chrome ? describe : describe.skip;

/**
 * The scanner is proven against a real browser and a real five-route app, because
 * "it found the pages" is a claim about a DOM, not about a mock.
 */
maybe('scanning the fixture app in Chrome', () => {
  let server: Server;
  let origin = '';
  let screenshots = '';
  let result: ScanResult;

  beforeAll(async () => {
    server = createServer((request, response) => {
      const pathname = (request.url ?? '/').split('?')[0]!.replace(/\/+$/, '') || '/';
      const body = PAGES[pathname];
      if (!body) {
        response.writeHead(404, { 'content-type': 'text/html' }).end('<h1>Not found</h1>');
        return;
      }
      response.writeHead(200, { 'content-type': 'text/html' }).end(body);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    origin = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
    screenshots = await mkdtemp(path.join(tmpdir(), 'devproof-scan-'));

    const page = await openScannerPage(chrome!, { width: 1440, height: 900 });
    try {
      result = await scanSite({ baseUrl: origin, page, screenshotDir: screenshots, maxPages: 25, maxDepth: 2, allowLocal: true });
    } finally {
      await page.close();
    }
  }, 120_000);

  afterAll(async () => {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
  });

  it('finds exactly the routes the app has', () => {
    expect(result.status).toBe('PASSED');
    expect(result.pages.map((page) => page.path).sort()).toEqual(['/', '/dashboard', '/docs', '/login', '/pricing']);
    expect(result.pageCount).toBe(5);
    expect(result.truncated).toBe(false);
  });

  it('never leaves the origin and never issues anything but a GET', () => {
    for (const page of result.pages) expect(new URL(page.url).origin).toBe(origin);
    expect(result.requests.nonGet).toEqual([]);
    expect(result.pages.some((page) => page.path === '/logout')).toBe(false);
    expect(result.skipped.some((entry) => entry.url.includes('other.example'))).toBe(true);
    expect(result.skipped.some((entry) => entry.url.endsWith('/report.pdf'))).toBe(true);
  });

  it('stores no password, no field value and no email', () => {
    const stored = JSON.stringify(result);
    expect(stored).not.toContain('hunter2-secret');
    expect(stored).not.toContain('sara@client.example');
    expect(stored).not.toContain('"value"');
    expect(stored).toContain('[redacted]');
  });

  it('reads structure: headings, forms, dialogs, tables, cards and stable selectors', () => {
    const home = result.pages.find((page) => page.path === '/')!;
    expect(home.headings).toContain('Fixture app');
    const menu = home.elements.find((element) => element.name === 'Open menu')!;
    expect(menu.selector).toEqual({ selector: '[data-testid="open-menu"]', kind: 'test-id' });
    expect(menu.stability).toBe('stable');

    const danger = home.elements.find((element) => element.name === 'Delete project')!;
    expect(danger.destructive).toBe(true);

    const login = result.pages.find((page) => page.path === '/login')!;
    expect(login.forms).toHaveLength(1);
    expect(login.forms[0]!.fields.map((field) => field.name)).toEqual(['email']);
    expect(JSON.stringify(login.forms)).not.toContain('password');

    const dashboard = result.pages.find((page) => page.path === '/dashboard')!;
    expect(dashboard.dialogs).toContain('Invite teammate');
    expect(dashboard.cardRegions).toBeGreaterThan(0);
    expect(dashboard.elements.some((element) => element.inDialog)).toBe(true);

    const pricing = result.pages.find((page) => page.path === '/pricing')!;
    expect(pricing.tables).toBe(1);
  });

  it('keeps the counts in the result equal to the pages it holds', () => {
    expect(result.pageCount).toBe(result.pages.length);
    expect(result.elementCount).toBe(result.pages.reduce((total, page) => total + page.elements.length, 0));
    expect(result.elementCount).toBeGreaterThan(10);
  });

  it('writes one screenshot per route', async () => {
    const files = await readdir(screenshots);
    expect(files.filter((file) => file.endsWith('.png'))).toHaveLength(5);
    for (const page of result.pages) expect(page.screenshotPath).not.toBeNull();
  });
});
