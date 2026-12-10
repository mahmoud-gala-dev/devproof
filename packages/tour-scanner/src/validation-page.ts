import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import type { Box, ValidationPage, ValidationStep, Viewport } from '@devproof/tour-validator';

/** A step as the player needs it: real text, real selector, real tooltip position. */
export interface PlayerStep {
  id: string;
  position: number;
  kind: string;
  route: string;
  selector: { primary: string; fallbacks: string[] };
  title: Record<string, string>;
  description: Record<string, string>;
  tooltipPosition?: string;
  targetLabel?: string | null;
  spotlight?: Record<string, unknown>;
  durationMs?: number;
  expectedAction?: unknown;
}

export interface PlayerMountOptions {
  /** Absolute path to `packages/tour-sdk/dist/tour.global.js`. */
  bundlePath: string;
  defaultLocale: string;
  steps: PlayerStep[];
}

const POPOVER = '[data-dp-popover]';

/**
 * A real browser behind the validator's ValidationPage handle. It can navigate,
 * measure and read; the only thing it can write to the application under test is
 * a step's own declared action.
 *
 * When a player bundle is given, the handle also renders each step's tooltip the
 * way a run would: it intercepts the SDK's config request and answers with that
 * one step, so the tooltip exists on the page and the two tooltip checks measure
 * something real. Without a bundle the run reports those checks as BLOCKED.
 */
export async function openValidationPage(
  executablePath: string,
  baseUrl: string,
  initial: Viewport,
  player?: PlayerMountOptions,
) {
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: initial, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  let currentViewport = initial;
  let currentStep: PlayerStep | null = null;
  const absolute = (route: string) => new URL(route, baseUrl).toString();

  let bundleSource = '';
  if (player) {
    // The bundle is served from the page's own origin so the SDK's script tag has a
    // real src; the app under test serves nothing itself.
    bundleSource = await readFile(player.bundlePath, 'utf8');
    await context.route('**/__devproof-tour/sdk.js', async (route) => {
      await route.fulfill({ status: 200, contentType: 'text/javascript', body: bundleSource });
    });
    // The app under test knows nothing about DevProof: its config and event routes
    // are answered here, in the browser, for the length of this run.
    await context.route('**/api/tour/config*', async (route) => {
      const step = currentStep;
      const tours = step
        ? [
            {
              id: `validation-${step.position}`,
              key: 'validation',
              name: 'Validation run',
              defaultLocale: player.defaultLocale,
              mode: 'LIVE',
              steps: [{ ...step, position: 1 }],
            },
          ]
        : [];
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ tours }) });
    });
    await context.route('**/api/tour/events', async (route) => {
      await route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ accepted: 0 }) });
    });
  }

  const handle: ValidationPage = {
    get viewport() {
      return currentViewport;
    },
    supportsTooltips: Boolean(player),
    async goto(route: string) {
      const response = await page.goto(absolute(route), { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await page.waitForTimeout(150);
      return { status: response?.status() ?? 0, finalUrl: page.url() };
    },
    async count(selector: string) {
      return page.locator(selector).count();
    },
    async box(selector: string): Promise<Box | null> {
      const locator = page.locator(selector).first();
      if ((await locator.count()) === 0) return null;
      const box = await locator.boundingBox();
      return box ? { x: box.x, y: box.y, width: box.width, height: box.height } : null;
    },
    async centerCoveredBy(selector: string) {
      const locator = page.locator(selector).first();
      const box = await locator.boundingBox();
      if (!box) return null;
      return page.evaluate(
        ({ x, y, selector: target }) => {
          const element = document.elementFromPoint(x, y);
          if (!element) return null;
          const own = document.querySelector(target);
          if (own && (own === element || own.contains(element))) return null;
          const name = element.tagName.toLowerCase();
          const classes = typeof element.className === 'string' ? element.className.split(' ').filter(Boolean).slice(0, 2) : [];
          return classes.length > 0 ? `${name}.${classes.join('.')}` : name;
        },
        { x: box.x + box.width / 2, y: box.y + box.height / 2, selector },
      );
    },
    async showTooltipFor(step: ValidationStep) {
      if (!player) return { ok: false, detail: 'the tour player is not mounted in this run' };
      const playerStep = player.steps.find((candidate) => candidate.position === step.position);
      if (!playerStep) return { ok: false, detail: `no player step was sent for position ${step.position}` };
      currentStep = playerStep;

      const navigation = await handle.goto(step.route);
      if (navigation.status >= 400) return { ok: false, detail: `route ${step.route} answered ${navigation.status}` };

      await page.evaluate(() => {
        (window as unknown as { DEVPROOF_TOUR_KEY?: string }).DEVPROOF_TOUR_KEY = 'pk_validation';
      });
      await page.addScriptTag({ url: new URL('/__devproof-tour/sdk.js', absolute(step.route)).toString() });

      const failure = await page.evaluate(async (key) => {
        const client = (window as unknown as { DevProofTours?: { ready: () => Promise<void>; start: (key: string) => Promise<unknown> } }).DevProofTours;
        if (!client) return 'the SDK did not install itself on the page';
        try {
          await client.ready();
        } catch (error) {
          return error instanceof Error ? error.message : String(error);
        }
        // start() settles when the tour ends, which is after the tooltip we came to
        // measure, so it is not awaited here; the popover is what the check waits for.
        void client.start(key).catch(() => undefined);
        return null;
      }, 'validation');
      if (failure) return { ok: false, detail: failure };

      try {
        await page.waitForSelector(POPOVER, { timeout: 8_000 });
      } catch {
        return { ok: false, detail: 'the player rendered no tooltip for this step' };
      }
      await page.waitForTimeout(120);
      return { ok: true };
    },
    async act(step) {
      const action = step.expectedAction;
      if (!action) return { ok: false, detail: 'the step declares no action' };
      const selector = action.selector ?? step.selector.primary;
      try {
        if (action.type === 'navigate') {
          const result = await handle.goto(step.route);
          return result.status < 400 ? { ok: true, detail: 'navigated' } : { ok: false, detail: `navigation answered ${result.status}` };
        }
        const locator = page.locator(selector).first();
        if ((await locator.count()) === 0) return { ok: false, detail: `"${selector}" was not on the page` };
        if (action.type === 'click') {
          await locator.click({ timeout: 5_000 });
          return { ok: true, detail: 'clicked' };
        }
        await locator.fill('validation@example.test', { timeout: 5_000 });
        return { ok: true, detail: 'filled with a disposable value' };
      } catch (error) {
        return { ok: false, detail: error instanceof Error ? error.message : String(error) };
      }
    },
    async snapshot() {
      return page.evaluate(() => {
        const passwordValues = Array.from(document.querySelectorAll('input[type="password"]'))
          .map((input) => (input as HTMLInputElement).value)
          .filter((value) => value.length > 0);
        return { passwordValues, text: document.body?.innerText ?? '' };
      });
    },
    async setViewport(viewport: Viewport) {
      currentViewport = viewport;
      await page.setViewportSize(viewport);
    },
  };

  return {
    handle,
    async screenshot(path: string) {
      await page.screenshot({ path: path as `${string}.png`, fullPage: true });
    },
    async close() {
      await browser.close();
    },
  };
}
