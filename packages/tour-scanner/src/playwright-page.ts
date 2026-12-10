import { chromium, type Browser, type Page } from 'playwright-core';
import { extractPageFacts } from './extract.js';
import { startPageRecording, stopPageRecording } from './record.js';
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
    /** Recording is per page: the events are collected before the next navigation. */
    async startRecording() {
      await startPageRecording(page);
    },
    async stopRecording() {
      return stopPageRecording(page);
    },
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
    /**
     * Click one control and say what it did. A dialog is dismissed again, and the
     * page is put back where it was, so a probe cannot change the crawl.
     */
    async probe(candidate: { selector: string; name: string }) {
      const before = page.url();
      const sizeBefore = await page.evaluate(() => document.body.innerHTML.length);
      let dialogSeen = false;
      const onDialog = (dialog: { dismiss: () => Promise<void> }) => {
        dialogSeen = true;
        void dialog.dismiss();
      };
      page.on('dialog', onDialog);
      try {
        await page.locator(candidate.selector).first().click({ timeout: 5_000 });
        await page.waitForTimeout(300);
        if (dialogSeen) return { outcome: 'dialog' as const, detail: 'clicking it opened a dialog, which was dismissed' };
        if (page.url() !== before) {
          const moved = page.url();
          await page.goBack({ waitUntil: 'domcontentloaded', timeout: 15_000 }).catch(() => undefined);
          return { outcome: 'navigated' as const, detail: `clicking it navigated to ${moved}` };
        }
        const sizeAfter = await page.evaluate(() => document.body.innerHTML.length);
        return sizeAfter === sizeBefore
          ? { outcome: 'no-change' as const, detail: 'nothing visible changed' }
          : { outcome: 'changed' as const, detail: 'the page changed without a dialog or a navigation' };
      } finally {
        page.off('dialog', onDialog);
      }
    },
    requestLog() {
      return { total: methods.length, nonGet: methods.filter((method) => method !== 'GET') };
    },
    async close() {
      await browser.close();
    },
  };
}
