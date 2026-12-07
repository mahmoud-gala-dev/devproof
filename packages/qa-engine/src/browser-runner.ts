import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';
import type { TestCaseResult, TestRunResult } from './types.js';
import { blockedRun, runStatusFrom } from './types.js';

export interface BrowserAuth {
  /** Page that hosts the sign-in form; defaults to the base URL. */
  loginPath?: string;
  email: string;
  password: string;
  emailSelector?: string;
  passwordSelector?: string;
  submitSelector?: string;
}

export interface BrowserRunOptions {
  baseUrl: string;
  routes: string[];
  viewports: number[];
  kind: 'E2E' | 'RESPONSIVE';
  screenshotDir: string;
  timeoutMs?: number;
  /** Path to a Chrome/Chromium binary. Falls back to CHROME_PATH then the usual locations. */
  executablePath?: string;
  /** Optional sign-in performed once, before the checks, so the app is not a login wall. */
  auth?: BrowserAuth | null;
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

  // Sign in once and reuse the session for every route and viewport. Without this
  // an authenticated app answers 401 and the layout was never really seen.
  let storageState: Awaited<ReturnType<Awaited<ReturnType<typeof browser.newContext>>['storageState']>> | undefined;
  let authError: string | null = null;
  if (options.auth) {
    const authContext = await browser.newContext();
    const authPage = await authContext.newPage();
    try {
      const loginUrl = new URL(options.auth.loginPath ?? '/', options.baseUrl).toString();
      await authPage.goto(loginUrl, { waitUntil: 'networkidle', timeout: options.timeoutMs ?? 30_000 });
      const submitSelector = options.auth.submitSelector ?? 'button[type=submit]';
      // Wait for the form to be interactive: clicking before hydration does nothing.
      await authPage.waitForSelector(submitSelector, { state: 'visible', timeout: options.timeoutMs ?? 30_000 });
      await authPage.fill(options.auth.emailSelector ?? 'input[type=email], input[name=email]', options.auth.email);
      await authPage.fill(options.auth.passwordSelector ?? 'input[type=password], input[name=password]', options.auth.password);
      const loginUrlPath = new URL(loginUrl).pathname;
      await authPage.click(submitSelector);
      await Promise.race([
        authPage.waitForURL((url) => url.pathname !== loginUrlPath, { timeout: 15_000 }),
        authPage.waitForTimeout(15_000),
      ]).catch(() => undefined);
      await authPage.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
      storageState = await authContext.storageState();
    } catch (error) {
      authError = error instanceof Error ? error.message.slice(0, 300) : String(error);
    } finally {
      await authContext.close();
    }
  }
  const routes = options.routes.length > 0 ? options.routes : ['/'];
  const viewports = options.viewports.length > 0 ? options.viewports : [375, 1440];

  try {
    for (const route of routes) {
      for (const width of viewports) {
        const name = `${route} @ ${width}px`;
        const pageStarted = Date.now();
        const consoleErrors: string[] = [];
        const failedRequests: string[] = [];
        const context = await browser.newContext({ viewport: { width, height: 900 }, ...(storageState ? { storageState } : {}) });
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
        const authWall = failedRequests.some((entry) => entry.startsWith('401') || entry.startsWith('403'));
        if (authWall && !options.auth) {
          results.push({
            name,
            suite: options.kind,
            status: 'BLOCKED',
            durationMs: Date.now() - pageStarted,
            errorMessage: 'authentication required: this app answered 401/403 and no credentials are configured for the project, so the layout was never seen',
            executed: false,
          });
          await context.close();
          continue;
        }
        if (authWall && options.auth) {
          problems.push(`sign-in did not take effect${authError ? ` (${authError})` : ''}: the app still answered 401/403`);
        }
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
