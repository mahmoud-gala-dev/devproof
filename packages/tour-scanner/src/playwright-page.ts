import { chromium, type Browser, type Page } from 'playwright-core';
import { extractPageFacts } from './extract.js';
import type { ScannerPage } from './crawl.js';
import type { RawPageFacts } from './types.js';

export interface PlaywrightScannerPage extends ScannerPage {
  browser: Browser;
  page: Page;
  close(): Promise<void>;
}

/**
 * A real browser behind the ScannerPage interface. Requests are recorded so the
 * result can prove the scan never issued anything but a GET.
 */
export async function openScannerPage(executablePath: string, viewport: { width: number; height: number }): Promise<PlaywrightScannerPage> {
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  const methods: string[] = [];

  page.on('request', (request) => methods.push(request.method()));

  return {
    browser,
    page,
    async visit(url: string) {
      const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      if (!response) throw new Error(`no response from ${url}`);
      if (response.status() >= 400) throw new Error(`${url} answered ${response.status()}`);
      await page.waitForTimeout(250);
    },
    async collect(): Promise<RawPageFacts> {
      return (await page.evaluate(extractPageFacts)) as RawPageFacts;
    },
    async screenshot(path: string) {
      await page.screenshot({ path: path as `${string}.png`, fullPage: true });
    },
    requestLog() {
      return { total: methods.length, nonGet: methods.filter((method) => method !== 'GET') };
    },
    async close() {
      await browser.close();
    },
  };
}
