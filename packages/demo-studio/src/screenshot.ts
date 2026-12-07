import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { launchBrowser } from './browser.js';

export interface ScreenshotOptions {
  url: string;
  outputDir: string;
  name?: string;
  viewport: { width: number; height: number };
  fullPage?: boolean;
  selector?: string | null;
  waitMs?: number;
  timeoutMs?: number;
  /** Optional sign-in so an authenticated page is captured, not the login wall. */
  auth?: { loginPath?: string; email: string; password: string; emailSelector?: string; passwordSelector?: string; submitSelector?: string } | null;
}

export interface ScreenshotResult {
  status: 'CAPTURED' | 'BLOCKED';
  path: string | null;
  width: number;
  height: number;
  bytes: number;
  reason?: string;
}

/** Capture a real screenshot of a running app. A failure is BLOCKED, never a fake path. */
export async function captureScreenshot(options: ScreenshotOptions): Promise<ScreenshotResult> {
  const name = options.name ?? `shot-${Date.now()}`;
  try {
    await mkdir(options.outputDir, { recursive: true });
  } catch (error) {
    return { status: 'BLOCKED', path: null, width: 0, height: 0, bytes: 0, reason: `cannot create output dir: ${String(error)}` };
  }
  const outputPath = path.join(options.outputDir, `${name}.png`);

  let browser;
  try {
    browser = await launchBrowser();
  } catch (error) {
    return { status: 'BLOCKED', path: null, width: 0, height: 0, bytes: 0, reason: String(error instanceof Error ? error.message : error) };
  }

  try {
    const context = await browser.newContext({ viewport: options.viewport });
    const page = await context.newPage();
    if (options.auth) {
      const loginUrl = new URL(options.auth.loginPath ?? '/', options.url).toString();
      const submitSelector = options.auth.submitSelector ?? 'button[type=submit]';
      await page.goto(loginUrl, { waitUntil: 'networkidle', timeout: options.timeoutMs ?? 30_000 });
      await page.waitForSelector(submitSelector, { state: 'visible', timeout: options.timeoutMs ?? 30_000 });
      await page.fill(options.auth.emailSelector ?? 'input[type=email], input[name=email]', options.auth.email);
      await page.fill(options.auth.passwordSelector ?? 'input[type=password], input[name=password]', options.auth.password);
      await page.click(submitSelector);
      await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
      await page.waitForTimeout(1500);
    }
    try {
      await page.goto(options.url, { waitUntil: 'networkidle', timeout: options.timeoutMs ?? 30_000 });
    } catch (error) {
      await context.close();
      return {
        status: 'BLOCKED',
        path: null,
        width: 0,
        height: 0,
        bytes: 0,
        reason: `navigation failed: ${error instanceof Error ? error.message.slice(0, 300) : String(error)}`,
      };
    }
    if (options.waitMs) await page.waitForTimeout(options.waitMs);
    const target = options.selector ? page.locator(options.selector) : page;
    await target.screenshot({ path: outputPath, fullPage: options.fullPage ?? true });
    await context.close();
  } finally {
    await browser.close();
  }

  const { statSync } = await import('node:fs');
  const size = statSync(outputPath).size;
  return { status: 'CAPTURED', path: outputPath, width: options.viewport.width, height: options.viewport.height, bytes: size };
}
