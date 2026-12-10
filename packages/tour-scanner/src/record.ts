import { createRequire } from 'node:module';
import path from 'node:path';
import type { Page } from 'playwright-core';

/**
 * The rrweb options a recorded demonstration must use. Inputs are masked, marked
 * text is masked, password fields are blocked outright, and canvas and fonts stay
 * off: they bloat the artifact and capture pixels nothing can redact.
 */
export const RECORDING_CONFIG = {
  maskAllInputs: true,
  maskTextSelector: '[data-devproof-redact]',
  blockSelector: 'input[type="password"]',
  recordCanvas: false,
  collectFonts: false,
} as const;

/** rrweb's exports map hides the UMD build, so it is found next to the entry point. */
export function rrwebUmdPath(): string {
  const requireHere = createRequire(import.meta.url);
  return path.join(path.dirname(requireHere.resolve('rrweb')), 'rrweb.umd.min.cjs');
}

declare global {
  interface Window {
    rrweb?: { record: (options: Record<string, unknown>) => () => void };
    __dpRecording?: unknown[];
    __dpStopRecording?: () => void;
  }
}

/** Start recording the page that is loaded now. Returns nothing: the events come from stopPageRecording. */
export async function startPageRecording(page: Page): Promise<void> {
  await page.addScriptTag({ path: rrwebUmdPath() });
  await page.evaluate((config) => {
    if (!window.rrweb) throw new Error('rrweb did not load');
    window.__dpRecording = [];
    window.__dpStopRecording = window.rrweb.record({
      ...config,
      emit: (event: unknown) => {
        window.__dpRecording?.push(event);
      },
    });
  }, RECORDING_CONFIG);
}

/** Stop and return what was recorded on this page. Safe to call when nothing is recording. */
export async function stopPageRecording(page: Page): Promise<unknown[]> {
  return (await page.evaluate(() => {
    const stop = window.__dpStopRecording;
    if (typeof stop === 'function') stop();
    window.__dpStopRecording = undefined;
    const events = window.__dpRecording ?? [];
    window.__dpRecording = [];
    return events;
  })) as unknown[];
}
