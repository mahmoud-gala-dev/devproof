import { chromium } from 'playwright-core';
import type { Box, ValidationPage, Viewport } from '@devproof/tour-validator';

/** What an input step types: a disposable value, never a real one. */
const TEST_INPUT_VALUE = 'validation@example.test';

/**
 * A real browser behind the validator's ValidationPage handle. It can navigate,
 * measure and read; the only thing it can write to the application under test is
 * a step's own declared action.
 *
 * `supportsTooltips` is false: this run does not mount the tour player, so no
 * tooltip exists on the page and the two tooltip checks report BLOCKED instead
 * of inventing a pass.
 */
export async function openValidationPage(executablePath: string, baseUrl: string, initial: Viewport) {
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: initial, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  let currentViewport = initial;
  const absolute = (route: string) => new URL(route, baseUrl).toString();

  const handle: ValidationPage = {
    get viewport() {
      return currentViewport;
    },
    supportsTooltips: false,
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
        await locator.fill(TEST_INPUT_VALUE, { timeout: 5_000 });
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
