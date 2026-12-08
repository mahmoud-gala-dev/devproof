import type {
  Box,
  CheckContext,
  CheckOutcome,
  TourCheckId,
  ValidationInput,
  ValidationPage,
  ValidationStep,
  Viewport,
} from './types.js';

export const CHECK_TITLES: Record<TourCheckId, string> = {
  'targets-exist': 'Target elements exist',
  'selectors-stable': 'Selectors are stable',
  'routes-accessible': 'Routes are accessible',
  'interactions-work': 'Expected interactions work',
  'navigation-order': 'Navigation works in order',
  'mobile-layout': 'Mobile layouts work',
  'tooltips-visible': 'Tooltips remain visible',
  'no-sensitive-data': 'No sensitive data is exposed',
  'no-outdated-steps': 'No broken or outdated steps',
};

export const DEFAULT_TOOLTIP_SELECTOR = '[data-dp-popover]';

const LOGIN_URL = /(?:^|[/?#])(?:log-?in|sign-?in|auth|sso)(?:[/?#]|$)/i;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const TOKEN_SHAPES = [
  /\b(?:sk|pk|rk)_(?:live|test)?_?[A-Za-z0-9]{16,}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{16,}\b/,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/,
  /\b[A-Fa-f0-9]{32,}\b/,
];

function outcome(
  id: TourCheckId,
  status: CheckOutcome['status'],
  detail: string,
  extra: { position?: number; selector?: string } = {},
): CheckOutcome {
  return { id, title: CHECK_TITLES[id], status, detail, ...extra };
}

function insideViewport(box: Box, viewport: Viewport): boolean {
  return box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width && box.y + box.height <= viewport.height;
}

function targetOf(step: ValidationStep): string {
  return step.selector?.primary?.trim() ?? '';
}

function isFullPage(step: ValidationStep): boolean {
  return step.spotlight?.fullPage === true;
}

function routesOf(input: ValidationInput): string[] {
  const seen = new Set<string>();
  for (const step of [...input.steps].sort((a, b) => a.position - b.position)) seen.add(step.route);
  return [...seen];
}

/** 1. Every step's selector resolves on its own route. */
export async function checkTargetsExist({ page, input }: CheckContext): Promise<CheckOutcome> {
  const missing: Array<{ position: number; selector: string }> = [];
  let checked = 0;
  for (const step of [...input.steps].sort((a, b) => a.position - b.position)) {
    const selector = targetOf(step);
    if (!selector) {
      if (isFullPage(step)) continue;
      missing.push({ position: step.position, selector: '' });
      continue;
    }
    await page.goto(step.route);
    checked += 1;
    const count = await page.count(selector);
    if (count === 0) missing.push({ position: step.position, selector });
  }
  if (missing.length > 0) {
    const first = missing[0]!;
    return outcome(
      'targets-exist',
      'FAILED',
      `${missing.length} of ${checked} selectors resolved to nothing: ` +
        missing.map((item) => `step ${item.position} "${item.selector}"`).join(', '),
      { position: first.position, selector: first.selector },
    );
  }
  if (checked === 0) return outcome('targets-exist', 'SKIPPED', 'The tour has no step with a target selector.');
  return outcome('targets-exist', 'PASSED', `${checked} selectors resolved on their routes.`);
}

/**
 * 2. A selector that matches more than one element fails with the count. A
 * selector the scanner already called fragile fails too, but only when the step
 * carries that provenance: an unproven step is reported, not assumed stable.
 */
export async function checkSelectorsStable({ page, input }: CheckContext): Promise<CheckOutcome> {
  const multi: Array<{ position: number; selector: string; count: number }> = [];
  const fragile: Array<{ position: number; selector: string }> = [];
  let withoutProvenance = 0;
  for (const step of [...input.steps].sort((a, b) => a.position - b.position)) {
    const selector = targetOf(step);
    if (!selector) continue;
    if (!step.stability) withoutProvenance += 1;
    if (step.stability === 'fragile') fragile.push({ position: step.position, selector });
    await page.goto(step.route);
    const count = await page.count(selector);
    if (count > 1) multi.push({ position: step.position, selector, count });
  }
  if (multi.length > 0) {
    const first = multi[0]!;
    return outcome(
      'selectors-stable',
      'FAILED',
      multi.map((item) => `step ${item.position} "${item.selector}" matches ${item.count} elements`).join('; '),
      { position: first.position, selector: first.selector },
    );
  }
  if (fragile.length > 0) {
    const first = fragile[0]!;
    return outcome(
      'selectors-stable',
      'FAILED',
      `The scanner marked these selectors fragile: ` +
        fragile.map((item) => `step ${item.position} "${item.selector}"`).join(', '),
      { position: first.position, selector: first.selector },
    );
  }
  if (withoutProvenance > 0) {
    return outcome(
      'selectors-stable',
      'SKIPPED',
      `Every selector matched one element, but ${withoutProvenance} steps carry no stability provenance from the scanner, so fragility could not be judged.`,
    );
  }
  return outcome('selectors-stable', 'PASSED', 'Every selector matched exactly one element and none is marked fragile.');
}

/** 3. Each route answers below 400 without landing on a login page. */
export async function checkRoutesAccessible({ page, input }: CheckContext): Promise<CheckOutcome> {
  const routes = routesOf(input);
  if (routes.length === 0) return outcome('routes-accessible', 'SKIPPED', 'The tour declares no routes.');
  const bad: string[] = [];
  for (const route of routes) {
    const result = await page.goto(route);
    if (result.status >= 400) bad.push(`${route} answered ${result.status}`);
    else if (LOGIN_URL.test(result.finalUrl)) bad.push(`${route} redirected to a login page (${result.finalUrl})`);
  }
  if (bad.length > 0) return outcome('routes-accessible', 'FAILED', bad.join('; '));
  return outcome('routes-accessible', 'PASSED', `${routes.length} routes answered below 400 without a login redirect.`);
}

/** 4. Every declared action can be performed in the disposable context. */
export async function checkInteractionsWork({ page, input }: CheckContext): Promise<CheckOutcome> {
  const actionSteps = input.steps
    .filter((step) => step.expectedAction && ['click', 'input', 'navigate'].includes(step.expectedAction.type))
    .sort((a, b) => a.position - b.position);
  if (actionSteps.length === 0) return outcome('interactions-work', 'SKIPPED', 'No step declares an interaction.');
  const failures: string[] = [];
  for (const step of actionSteps) {
    await page.goto(step.route);
    const result = await page.act(step);
    if (!result.ok) failures.push(`step ${step.position} (${step.expectedAction?.type}): ${result.detail}`);
  }
  if (failures.length > 0) {
    const first = actionSteps[0]!;
    return outcome('interactions-work', 'FAILED', failures.join('; '), {
      position: first.position,
      selector: targetOf(first),
    });
  }
  return outcome('interactions-work', 'PASSED', `${actionSteps.length} declared interactions ran.`);
}

/** 5. The tour can move from the first step to the last, in order. */
export async function checkNavigationOrder({ page, input }: CheckContext): Promise<CheckOutcome> {
  const steps = [...input.steps].sort((a, b) => a.position - b.position);
  if (steps.length === 0) return outcome('navigation-order', 'SKIPPED', 'The tour has no steps.');
  let currentRoute: string | null = null;
  for (const step of steps) {
    if (step.route !== currentRoute) {
      const result = await page.goto(step.route);
      if (result.status >= 400) {
        return outcome('navigation-order', 'FAILED', `Could not reach step ${step.position}'s route ${step.route} (${result.status}).`, {
          position: step.position,
        });
      }
      currentRoute = step.route;
    }
    const selector = targetOf(step);
    if (selector && (await page.count(selector)) === 0) {
      return outcome('navigation-order', 'FAILED', `The tour breaks at step ${step.position}: "${selector}" is not on ${step.route}.`, {
        position: step.position,
        selector,
      });
    }
  }
  return outcome('navigation-order', 'PASSED', `Walked all ${steps.length} steps in order.`);
}

/** 6. The same walk at the mobile viewport, where a tooltip that overflows fails. */
export async function checkMobileLayout({ page, input }: CheckContext): Promise<CheckOutcome> {
  const tooltipSelector = input.tooltipSelector ?? DEFAULT_TOOLTIP_SELECTOR;
  if (!page.supportsTooltips) {
    return outcome('mobile-layout', 'BLOCKED', 'The tour player was not mounted in this run, so no tooltip existed to measure.');
  }
  const steps = [...input.steps].sort((a, b) => a.position - b.position);
  if (steps.length === 0) return outcome('mobile-layout', 'SKIPPED', 'The tour has no steps.');
  const desktop = page.viewport;
  const overflowing: string[] = [];
  try {
    await page.setViewport(input.mobile);
    for (const step of steps) {
      const shown = await page.showTooltipFor(step);
      if (!shown.ok) {
        overflowing.push(`step ${step.position}: ${shown.detail ?? 'the player did not render this step'}`);
        continue;
      }
      const selector = targetOf(step);
      if (selector && (await page.count(selector)) === 0) {
        overflowing.push(`step ${step.position} "${selector}" is missing at ${input.mobile.width}x${input.mobile.height}`);
        continue;
      }
      const box = await page.box(tooltipSelector);
      if (!box) {
        overflowing.push(`step ${step.position} has no tooltip at ${input.mobile.width}x${input.mobile.height}`);
        continue;
      }
      if (!insideViewport(box, input.mobile)) {
        overflowing.push(
          `step ${step.position}'s tooltip ${Math.round(box.x)},${Math.round(box.y)} ${Math.round(box.width)}x${Math.round(box.height)} overflows ${input.mobile.width}x${input.mobile.height}`,
        );
      }
    }
  } finally {
    await page.setViewport(desktop);
  }
  if (overflowing.length > 0) {
    return outcome('mobile-layout', 'FAILED', overflowing.join('; '));
  }
  return outcome('mobile-layout', 'PASSED', `${steps.length} steps held at ${input.mobile.width}x${input.mobile.height}.`);
}

/** 7. Each tooltip is inside the viewport and nothing covers its centre point. */
export async function checkTooltipsVisible({ page, input }: CheckContext): Promise<CheckOutcome> {
  const tooltipSelector = input.tooltipSelector ?? DEFAULT_TOOLTIP_SELECTOR;
  if (!page.supportsTooltips) {
    return outcome('tooltips-visible', 'BLOCKED', 'The tour player was not mounted in this run, so no tooltip existed to measure.');
  }
  const steps = [...input.steps].sort((a, b) => a.position - b.position);
  if (steps.length === 0) return outcome('tooltips-visible', 'SKIPPED', 'The tour has no steps.');
  const problems: string[] = [];
  for (const step of steps) {
    const shown = await page.showTooltipFor(step);
    if (!shown.ok) {
      problems.push(`step ${step.position}: ${shown.detail ?? 'the player did not render this step'}`);
      continue;
    }
    const box = await page.box(tooltipSelector);
    if (!box) {
      problems.push(`step ${step.position} rendered no tooltip`);
      continue;
    }
    if (!insideViewport(box, page.viewport)) {
      problems.push(`step ${step.position}'s tooltip is outside ${page.viewport.width}x${page.viewport.height}`);
      continue;
    }
    const covering = await page.centerCoveredBy(tooltipSelector);
    if (covering) problems.push(`step ${step.position}'s tooltip is covered by ${covering}`);
  }
  if (problems.length > 0) return outcome('tooltips-visible', 'FAILED', problems.join('; '));
  return outcome('tooltips-visible', 'PASSED', `${steps.length} tooltips were visible and uncovered.`);
}

/** 8. No password value, token-shaped string or unlisted address in the DOM. */
export async function checkNoSensitiveData({ page, input }: CheckContext): Promise<CheckOutcome> {
  const allowed = new Set((input.allowedEmails ?? []).map((email) => email.toLowerCase()));
  const routes = routesOf(input);
  if (routes.length === 0) return outcome('no-sensitive-data', 'SKIPPED', 'The tour declares no routes.');
  const findings: string[] = [];
  for (const route of routes) {
    await page.goto(route);
    const snapshot = await page.snapshot();
    if (snapshot.passwordValues.length > 0) {
      findings.push(`${route} exposes ${snapshot.passwordValues.length} password field value(s)`);
    }
    for (const shape of TOKEN_SHAPES) {
      const match = snapshot.text.match(shape);
      if (match) findings.push(`${route} contains a token-shaped string (${match[0].slice(0, 6)}…)`);
    }
    const emails = (snapshot.text.match(EMAIL) ?? []).map((email) => email.toLowerCase());
    const unexpected = [...new Set(emails.filter((email) => !allowed.has(email)))];
    if (unexpected.length > 0) findings.push(`${route} shows ${unexpected.length} address(es) outside the allow-list (${unexpected[0]})`);
  }
  if (findings.length > 0) return outcome('no-sensitive-data', 'FAILED', findings.join('; '));
  return outcome('no-sensitive-data', 'PASSED', `${routes.length} routes carried no password value, token shape or unlisted address.`);
}

/**
 * 9. A step whose selector was generated against a different project version is
 * outdated. A step with no provenance cannot be judged, and the check says so
 * rather than passing it.
 */
export async function checkNoOutdatedSteps({ input }: CheckContext): Promise<CheckOutcome> {
  const withProvenance = input.steps.filter((step) => step.generatedForProjectVersionId);
  if (input.steps.length === 0) return outcome('no-outdated-steps', 'SKIPPED', 'The tour has no steps.');
  if (!input.projectVersionId) {
    return outcome('no-outdated-steps', 'SKIPPED', 'The tour is not pinned to a project version, so nothing can be compared.');
  }
  if (withProvenance.length === 0) {
    return outcome(
      'no-outdated-steps',
      'SKIPPED',
      `None of the ${input.steps.length} steps records the project version its selector came from, so staleness could not be judged.`,
    );
  }
  const outdated = withProvenance.filter((step) => step.generatedForProjectVersionId !== input.projectVersionId);
  if (outdated.length > 0) {
    const first = outdated[0]!;
    return outcome(
      'no-outdated-steps',
      'FAILED',
      outdated
        .map((step) => `step ${step.position} was generated for version ${step.generatedForProjectVersionId}`)
        .join('; ') + `, but the tour is pinned to ${input.projectVersionId}`,
      { position: first.position, selector: targetOf(first) },
    );
  }
  return outcome('no-outdated-steps', 'PASSED', `${withProvenance.length} steps were generated for the pinned version.`);
}

export type CheckRunner = (context: CheckContext) => Promise<CheckOutcome>;

export const CHECKS: ReadonlyArray<{ id: TourCheckId; run: CheckRunner }> = [
  { id: 'targets-exist', run: checkTargetsExist },
  { id: 'selectors-stable', run: checkSelectorsStable },
  { id: 'routes-accessible', run: checkRoutesAccessible },
  { id: 'interactions-work', run: checkInteractionsWork },
  { id: 'navigation-order', run: checkNavigationOrder },
  { id: 'mobile-layout', run: checkMobileLayout },
  { id: 'tooltips-visible', run: checkTooltipsVisible },
  { id: 'no-sensitive-data', run: checkNoSensitiveData },
  { id: 'no-outdated-steps', run: checkNoOutdatedSteps },
];

/**
 * Runs the nine checks in order. A check that throws is recorded as BLOCKED with
 * its error, never dropped: a missing row would read as a pass.
 */
export async function runChecks(page: ValidationPage, input: ValidationInput): Promise<CheckOutcome[]> {
  const results: CheckOutcome[] = [];
  for (const check of CHECKS) {
    try {
      results.push(await check.run({ page, input }));
    } catch (error) {
      results.push(
        outcome(check.id, 'BLOCKED', `The check could not run: ${error instanceof Error ? error.message : String(error)}`),
      );
    }
  }
  return results;
}
