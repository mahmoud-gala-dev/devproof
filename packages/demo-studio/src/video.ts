import { mkdir, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { launchBrowser } from './browser.js';

export interface VideoOptions {
  url: string;
  outputDir: string;
  viewport: { width: number; height: number };
  /** Ordered steps: wait, scroll or click, each with a millisecond budget. */
  steps?: Array<{ action: 'wait' | 'scroll' | 'click'; selector?: string; ms?: number }>;
  timeoutMs?: number;
}

export interface VideoResult {
  status: 'RECORDED' | 'BLOCKED';
  path: string | null;
  bytes: number;
  durationMs: number;
  steps: number;
  reason?: string;
}

/**
 * Record a real browser session to WebM. Playwright writes the file when the
 * context closes, so the file is only reported after it exists on disk.
 */
export async function recordVideo(options: VideoOptions): Promise<VideoResult> {
  const startedAt = Date.now();
  try {
    await mkdir(options.outputDir, { recursive: true });
  } catch (error) {
    return { status: 'BLOCKED', path: null, bytes: 0, durationMs: 0, steps: 0, reason: `cannot create output dir: ${String(error)}` };
  }

  let browser;
  try {
    browser = await launchBrowser();
  } catch (error) {
    return { status: 'BLOCKED', path: null, bytes: 0, durationMs: 0, steps: 0, reason: String(error instanceof Error ? error.message : error) };
  }

  try {
    const context = await browser.newContext({
      viewport: options.viewport,
      recordVideo: { dir: options.outputDir, size: options.viewport },
    });
    const page = await context.newPage();
    try {
      await page.goto(options.url, { waitUntil: 'networkidle', timeout: options.timeoutMs ?? 30_000 });
    } catch (error) {
      await context.close();
      return {
        status: 'BLOCKED',
        path: null,
        bytes: 0,
        durationMs: 0,
        steps: 0,
        reason: `navigation failed: ${error instanceof Error ? error.message.slice(0, 300) : String(error)}`,
      };
    }

    const steps = options.steps ?? [{ action: 'wait', ms: 1500 }, { action: 'scroll', ms: 1200 }, { action: 'wait', ms: 800 }];
    let performed = 0;
    for (const step of steps) {
      try {
        if (step.action === 'wait') await page.waitForTimeout(step.ms ?? 1000);
        else if (step.action === 'scroll') {
          await page.mouse.wheel(0, 700);
          await page.waitForTimeout(step.ms ?? 800);
        } else if (step.action === 'click' && step.selector) {
          await page.click(step.selector, { timeout: 5000 });
          await page.waitForTimeout(step.ms ?? 500);
        }
        performed += 1;
      } catch {
        // A step that cannot run is skipped; the recording still shows what happened.
      }
    }

    const video = page.video();
    await context.close();
    const savedPath = video ? await video.path() : null;
    if (!savedPath) {
      return { status: 'BLOCKED', path: null, bytes: 0, durationMs: Date.now() - startedAt, steps: performed, reason: 'the browser wrote no video file' };
    }
    const size = (await stat(savedPath)).size;
    const files = await readdir(options.outputDir);
    return {
      status: 'RECORDED',
      path: savedPath,
      bytes: size,
      durationMs: Date.now() - startedAt,
      steps: performed,
      ...(files.length === 0 ? { reason: 'video directory empty' } : {}),
    };
  } finally {
    await browser.close();
  }
}
