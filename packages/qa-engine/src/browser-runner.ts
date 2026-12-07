import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';
import type { TestCaseResult, TestRunResult } from './types.js';
import { blockedRun, runStatusFrom } from './types.js';

export interface BrowserRunOptions {
  baseUrl: string;
  routes: string[];
  viewports: number[];
  kind: 'E2E' | 'RESPONSIVE';
  screenshotDir: string;
  timeoutMs?: number;
  /** Path to a Chrome/Chromium binary. Falls back to CHROME_PATH then the usual locations. */
  executablePath?: string;
}

function findBrowser(): string | null {
  const candidates = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * Real browser checks: navigation, console errors, failed network requests and
 * horizontal overflow at each viewport. If the browser or the target is
 * unreachable, the case is BLOCKED - it never becomes PASSED.
 */
export async function runBrowserChecks(options: BrowserRunOptions): Promise<TestRunResult> {
  const environment = `local-browser:${options.baseUrl}`;
  const executablePath = options.executablePath ?? findBrowser();
  const startedAt = new Date();

  if (!executablePath) {
    return blockedRun({
      kind: options.kind,
      environment,
      browser: 'chrome',
      reason: 'no Chrome or Chromium binary found on this machine (set CHROME_PATH)',
    });
  }

  await mkdir(options.screenshotDir, { recursive: true });

  let browser;
  try {
    browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  } catch (error) {
    return blockedRun({
      kind: options.kind,
      environment,
      browser: 'chrome',
      reason: `browser failed to launch: ${error instanceof Error ? error.message : String(error)}`,
    });
  }

  const results: TestCaseResult[] = [];
  const artifacts: TestRunResult['artifacts'] = [];
  const routes = options.routes.length > 0 ? options.routes : ['/'];
  const viewports = options.viewports.length > 0 ? options.viewports : [375, 1440];

  try {
    for (const route of routes) {
      for (const width of viewports) {
        const name = `${route} @ ${width}px`;
        const pageStarted = Date.now();
        const consoleErrors: string[] = [];
        const failedRequests: string[] = [];
        const context = await browser.newContext({ viewport: { width, height: 900 } });
        const page = await context.newPage();
        page.on('console', (message) => {
          if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 300));
        });
        page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message.slice(0, 300)}`));
        page.on('response', (response) => {
          if (response.status() >= 400) failedRequests.push(`${response.status()} ${response.url().slice(0, 200)}`);
        });

        const url = new URL(route, options.baseUrl).toString();
        try {
          await page.goto(url, { waitUntil: 'networkidle', timeout: options.timeoutMs ?? 30_000 });
        } catch (error) {
          results.push({
            name,
            suite: options.kind,
            status: 'BLOCKED',
            durationMs: null,
            errorMessage: `navigation failed: ${error instanceof Error ? error.message.slice(0, 400) : String(error)}`,
            executed: false,
          });
          await context.close();
          continue;
        }

        const overflow = await page.evaluate(() => {
          const doc = (globalThis as unknown as { document: { documentElement: { scrollWidth: number; clientWidth: number } } }).document.documentElement;
          return { scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth };
        });
        const hasOverflow = overflow.scrollWidth > overflow.clientWidth + 1;

        const screenshotName = `${route.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'root'}-${width}.png`;
        const screenshotPath = path.join(options.screenshotDir, screenshotName);
        try {
          await page.screenshot({ path: screenshotPath, fullPage: false });
          artifacts.push({ name: screenshotName, path: screenshotPath, mimeType: 'image/png', kind: 'SCREENSHOT' });
        } catch {
          // A screenshot failure does not fail the check; it is simply not attached.
        }

        const problems: string[] = [];
        if (consoleErrors.length > 0) problems.push(`${consoleErrors.length} console error(s): ${consoleErrors.slice(0, 3).join(' | ')}`);
        if (failedRequests.length > 0) problems.push(`${failedRequests.length} failed request(s): ${failedRequests.slice(0, 3).join(' | ')}`);
        if (hasOverflow) problems.push(`horizontal overflow: content ${overflow.scrollWidth}px wide in a ${overflow.clientWidth}px viewport`);

        results.push({
          name,
          suite: options.kind,
          status: problems.length === 0 ? 'PASSED' : 'FAILED',
          durationMs: Date.now() - pageStarted,
          errorMessage: problems.length === 0 ? null : problems.join('; '),
          executed: true,
        });
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }

  const endedAt = new Date();
  return {
    kind: options.kind,
    status: runStatusFrom(results),
    environment,
    browser: 'chrome',
    startedAt,
    endedAt,
    durationMs: endedAt.getTime() - startedAt.getTime(),
    results,
    artifacts,
  };
}
