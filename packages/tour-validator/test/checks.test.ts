import { describe, expect, it } from 'vitest';
import {
  checkInteractionsWork,
  checkMobileLayout,
  checkNavigationOrder,
  checkNoOutdatedSteps,
  checkNoSensitiveData,
  checkRoutesAccessible,
  checkSelectorsStable,
  checkTargetsExist,
  checkTooltipsVisible,
  runChecks,
  summarize,
  type Box,
  type CheckContext,
  type NavigationResult,
  type PageSnapshot,
  type ValidationInput,
  type ValidationPage,
  type ValidationStep,
  type Viewport,
} from '../src/index.js';

const DESKTOP: Viewport = { width: 1440, height: 900 };
const MOBILE: Viewport = { width: 390, height: 844 };

interface RouteState {
  status?: number;
  finalUrl?: string;
  counts?: Record<string, number>;
  /** Tooltip box for this route, given the current viewport. */
  tooltip?: (viewport: Viewport) => Box | null;
  covering?: string | null;
  snapshot?: PageSnapshot;
}

interface Site {
  routes: Record<string, RouteState>;
  /** When set, mounting the player fails with this detail. */
  tooltipMissing?: string;
  act?: (step: ValidationStep) => { ok: boolean; detail: string };
  throwOn?: string;
}

class FakePage implements ValidationPage {
  viewport: Viewport = DESKTOP;
  supportsTooltips = true;
  visited: string[] = [];
  constructor(private readonly site: Site) {}

  private route(): RouteState {
    const route = this.visited[this.visited.length - 1] ?? '/';
    const state = this.site.routes[route];
    if (!state) throw new Error(`No fixture route ${route}`);
    return state;
  }

  async goto(route: string): Promise<NavigationResult> {
    if (this.site.throwOn === route) throw new Error(`browser died on ${route}`);
    if (!this.site.routes[route]) throw new Error(`No fixture route ${route}`);
    this.visited.push(route);
    const state = this.site.routes[route]!;
    return { status: state.status ?? 200, finalUrl: state.finalUrl ?? `http://localhost:3000${route}` };
  }

  async count(selector: string): Promise<number> {
    return this.route().counts?.[selector] ?? 0;
  }

  async box(selector: string): Promise<Box | null> {
    const tooltip = this.route().tooltip;
    return tooltip ? tooltip(this.viewport) : null;
  }

  async centerCoveredBy(): Promise<string | null> {
    return this.route().covering ?? null;
  }

  async showTooltipFor(step: ValidationStep): Promise<{ ok: boolean; detail?: string }> {
    const missing = this.site.tooltipMissing;
    if (missing) return { ok: false, detail: missing };
    const route = step.route;
    if (!this.site.routes[route]) throw new Error(`No fixture route ${route}`);
    this.visited.push(route);
    return { ok: true };
  }

  async act(step: ValidationStep): Promise<{ ok: boolean; detail: string }> {
    return this.site.act ? this.site.act(step) : { ok: true, detail: 'acted' };
  }

  async snapshot(): Promise<PageSnapshot> {
    return this.route().snapshot ?? { passwordValues: [], text: '' };
  }

  async setViewport(viewport: Viewport): Promise<void> {
    this.viewport = viewport;
  }
}

function step(overrides: Partial<ValidationStep> & { position: number }): ValidationStep {
  return {
    route: '/dashboard',
    selector: { primary: `#step-${overrides.position}` },
    ...overrides,
  };
}

function input(steps: ValidationStep[], overrides: Partial<ValidationInput> = {}): ValidationInput {
  return { steps, projectVersionId: null, desktop: DESKTOP, mobile: MOBILE, ...overrides };
}

function context(site: Site, options: ValidationInput): CheckContext {
  return { page: new FakePage(site), input: options };
}

/** A site where every check passes: two routes, one tooltip per route. */
function cleanSite(): Site {
  return {
    routes: {
      '/dashboard': {
        counts: { '#step-1': 1, '#step-2': 1 },
        tooltip: (viewport) =>
          viewport.width < 500 ? { x: 8, y: 8, width: 300, height: 160 } : { x: 100, y: 100, width: 320, height: 180 },
        snapshot: { passwordValues: [], text: 'Welcome back, owner@fixture.test' },
      },
      '/reports': {
        counts: { '#step-3': 1 },
        tooltip: (viewport) =>
          viewport.width < 500 ? { x: 8, y: 8, width: 300, height: 160 } : { x: 200, y: 120, width: 320, height: 180 },
        snapshot: { passwordValues: [], text: 'Monthly report' },
      },
    },
  };
}

const CLEAN_STEPS: ValidationStep[] = [
  step({ position: 1, selector: { primary: '#step-1' }, stability: 'stable', generatedForProjectVersionId: 'v1' }),
  step({
    position: 2,
    selector: { primary: '#step-2' },
    expectedAction: { type: 'click' },
    stability: 'stable',
    generatedForProjectVersionId: 'v1',
  }),
  step({ position: 3, route: '/reports', selector: { primary: '#step-3' }, stability: 'stable', generatedForProjectVersionId: 'v1' }),
];

const CLEAN_INPUT = input(CLEAN_STEPS, { projectVersionId: 'v1', allowedEmails: ['owner@fixture.test'] });

describe('the nine checks on a page that passes them all', () => {
  it('records nine passes and a PASSED summary', async () => {
    const results = await runChecks(new FakePage(cleanSite()), CLEAN_INPUT);
    expect(results).toHaveLength(9);
    expect(results.map((result) => result.status)).toEqual(Array(9).fill('PASSED'));
    expect(summarize(results)).toEqual({ status: 'PASSED', reason: null });
  });

  it('walks the routes in step order', async () => {
    const page = new FakePage(cleanSite());
    await runChecks(page, CLEAN_INPUT);
    expect(page.visited[0]).toBe('/dashboard');
    expect(page.visited).toContain('/reports');
    // The navigation check walks the steps in order, so /reports comes last in its run.
    expect(page.visited.lastIndexOf('/dashboard')).toBeLessThan(page.visited.lastIndexOf('/reports'));
  });
});

describe('targets exist', () => {
  it('fails with the position and selector of the missing target', async () => {
    const site = cleanSite();
    site.routes['/reports']!.counts = {};
    const result = await checkTargetsExist(context(site, CLEAN_INPUT));
    expect(result.status).toBe('FAILED');
    expect(result.position).toBe(3);
    expect(result.selector).toBe('#step-3');
    expect(result.detail).toContain('step 3');
  });

  it('skips a full-page step with no selector and passes the rest', async () => {
    const steps = [step({ position: 1, selector: { primary: '' }, spotlight: { fullPage: true } })];
    const result = await checkTargetsExist(context(cleanSite(), input(steps)));
    expect(result.status).toBe('SKIPPED');
    expect(result.detail).toContain('no step with a target selector');
  });
});

describe('selectors are stable', () => {
  it('fails a selector that matches more than one element, with the count', async () => {
    const site = cleanSite();
    site.routes['/dashboard']!.counts = { '#step-1': 1, '#step-2': 3 };
    const result = await checkSelectorsStable(context(site, CLEAN_INPUT));
    expect(result.status).toBe('FAILED');
    expect(result.detail).toContain('matches 3 elements');
  });

  it('fails a selector the scanner marked fragile', async () => {
    const steps = [step({ position: 1, stability: 'fragile' })];
    const result = await checkSelectorsStable(context(cleanSite(), input(steps)));
    expect(result.status).toBe('FAILED');
    expect(result.detail).toContain('fragile');
  });

  it('is skipped, not passed, when no step carries stability provenance', async () => {
    const steps = [step({ position: 1 })];
    const result = await checkSelectorsStable(context(cleanSite(), input(steps)));
    expect(result.status).toBe('SKIPPED');
    expect(result.detail).toContain('no stability provenance');
  });
});

describe('routes are accessible', () => {
  it('fails a route that answers 500', async () => {
    const site = cleanSite();
    site.routes['/reports']!.status = 500;
    const result = await checkRoutesAccessible(context(site, CLEAN_INPUT));
    expect(result.status).toBe('FAILED');
    expect(result.detail).toContain('/reports answered 500');
  });

  it('fails a route that redirects to a login page', async () => {
    const site = cleanSite();
    site.routes['/reports']!.finalUrl = 'http://localhost:3000/login?next=/reports';
    const result = await checkRoutesAccessible(context(site, CLEAN_INPUT));
    expect(result.status).toBe('FAILED');
    expect(result.detail).toContain('login page');
  });
});

describe('expected interactions work', () => {
  it('is skipped when no step declares an interaction', async () => {
    const result = await checkInteractionsWork(context(cleanSite(), input([step({ position: 1 })])));
    expect(result.status).toBe('SKIPPED');
  });

  it('fails with the step whose action did not run', async () => {
    const steps = [step({ position: 1, expectedAction: { type: 'click' } })];
    const site = { ...cleanSite(), act: () => ({ ok: false, detail: 'the button was covered' }) };
    const result = await checkInteractionsWork(context(site, input(steps)));
    expect(result.status).toBe('FAILED');
    expect(result.detail).toContain('the button was covered');
  });

  it('passes when every declared action ran', async () => {
    const steps = [step({ position: 1, expectedAction: { type: 'input' } })];
    const result = await checkInteractionsWork(context(cleanSite(), input(steps)));
    expect(result.status).toBe('PASSED');
  });
});

describe('navigation works in order', () => {
  it('fails at the step where the tour breaks', async () => {
    const site = cleanSite();
    site.routes['/reports']!.counts = {};
    const result = await checkNavigationOrder(context(site, CLEAN_INPUT));
    expect(result.status).toBe('FAILED');
    expect(result.position).toBe(3);
    expect(result.detail).toContain('breaks at step 3');
  });
});

describe('mobile layouts work', () => {
  it('reports a step whose tooltip the player could not render', async () => {
    const site = { ...cleanSite(), tooltipMissing: 'the player did not start' };
    const result = await checkMobileLayout(context(site, CLEAN_INPUT));
    expect(result.status).toBe('FAILED');
    expect(result.detail).toContain('the player did not start');
  });

  it('fails a tooltip that overflows 390x844 and restores the desktop viewport', async () => {
    const site = cleanSite();
    site.routes['/reports']!.tooltip = () => ({ x: 300, y: 40, width: 320, height: 180 });
    const page = new FakePage(site);
    const result = await checkMobileLayout({ page, input: CLEAN_INPUT });
    expect(result.status).toBe('FAILED');
    expect(result.detail).toContain('overflows 390x844');
    expect(page.viewport).toEqual(DESKTOP);
  });

  it('passes when the tooltip fits at the mobile viewport', async () => {
    const result = await checkMobileLayout(context(cleanSite(), CLEAN_INPUT));
    expect(result.status).toBe('PASSED');
  });
});

describe('a run without the player mounted', () => {
  it('reports both tooltip checks as BLOCKED, and the summary as BLOCKED', async () => {
    const page = new FakePage(cleanSite());
    page.supportsTooltips = false;
    const results = await runChecks(page, CLEAN_INPUT);
    const tooltipChecks = results.filter((result) => result.id === 'tooltips-visible' || result.id === 'mobile-layout');
    expect(tooltipChecks.map((result) => result.status)).toEqual(['BLOCKED', 'BLOCKED']);
    expect(tooltipChecks[0]!.detail).toContain('player was not mounted');
    expect(summarize(results).status).toBe('BLOCKED');
  });
});

describe('tooltips remain visible', () => {
  it('reports a step whose tooltip the player could not render', async () => {
    const site = { ...cleanSite(), tooltipMissing: 'the player did not start' };
    const result = await checkTooltipsVisible(context(site, CLEAN_INPUT));
    expect(result.status).toBe('FAILED');
    expect(result.detail).toContain('the player did not start');
  });

  it('fails a tooltip covered by another element, naming it', async () => {
    const site = cleanSite();
    site.routes['/dashboard']!.covering = 'div.driver-overlay';
    const result = await checkTooltipsVisible(context(site, CLEAN_INPUT));
    expect(result.status).toBe('FAILED');
    expect(result.detail).toContain('div.driver-overlay');
  });

  it('fails a tooltip that is outside the viewport', async () => {
    const site = cleanSite();
    site.routes['/dashboard']!.tooltip = () => ({ x: 1400, y: 100, width: 320, height: 180 });
    const result = await checkTooltipsVisible(context(site, CLEAN_INPUT));
    expect(result.status).toBe('FAILED');
    expect(result.detail).toContain('outside 1440x900');
  });
});

describe('no sensitive data is exposed', () => {
  it('fails a page carrying a password field value', async () => {
    const site = cleanSite();
    site.routes['/dashboard']!.snapshot = { passwordValues: ['hunter2-secret'], text: '' };
    const result = await checkNoSensitiveData(context(site, CLEAN_INPUT));
    expect(result.status).toBe('FAILED');
    expect(result.detail).toContain('password field value');
    expect(result.detail).not.toContain('hunter2-secret');
  });

  it('fails a token-shaped string without repeating it', async () => {
    const site = cleanSite();
    site.routes['/dashboard']!.snapshot = { passwordValues: [], text: 'key ghp_abcdefghijklmnopqrstuvwx here' };
    const result = await checkNoSensitiveData(context(site, CLEAN_INPUT));
    expect(result.status).toBe('FAILED');
    expect(result.detail).toContain('token-shaped');
    expect(result.detail).not.toContain('ghp_abcdefghijklmnopqrstuvwx');
  });

  it('fails an address outside the allow-list but accepts the listed one', async () => {
    const site = cleanSite();
    site.routes['/dashboard']!.snapshot = { passwordValues: [], text: 'owner@fixture.test and someone@else.test' };
    const failing = await checkNoSensitiveData(context(site, CLEAN_INPUT));
    expect(failing.status).toBe('FAILED');
    expect(failing.detail).toContain('someone@else.test');

    site.routes['/dashboard']!.snapshot = { passwordValues: [], text: 'owner@fixture.test only' };
    const passing = await checkNoSensitiveData(context(site, CLEAN_INPUT));
    expect(passing.status).toBe('PASSED');
  });
});

describe('no broken or outdated steps', () => {
  it('reports a step generated for another version as outdated, not missing', async () => {
    const steps = [
      step({ position: 1, generatedForProjectVersionId: 'v1' }),
      step({ position: 2, generatedForProjectVersionId: 'v0' }),
    ];
    const result = await checkNoOutdatedSteps(context(cleanSite(), input(steps, { projectVersionId: 'v1' })));
    expect(result.status).toBe('FAILED');
    expect(result.detail).toContain('generated for version v0');
    expect(result.position).toBe(2);
  });

  it('is skipped when no step records the version it was generated for', async () => {
    const steps = [step({ position: 1 })];
    const result = await checkNoOutdatedSteps(context(cleanSite(), input(steps, { projectVersionId: 'v1' })));
    expect(result.status).toBe('SKIPPED');
    expect(result.detail).toContain('could not be judged');
  });
});

describe('a check that throws', () => {
  it('is recorded as BLOCKED with its error instead of disappearing', async () => {
    const site = cleanSite();
    site.throwOn = '/dashboard';
    const results = await runChecks(new FakePage(site), CLEAN_INPUT);
    const blocked = results.filter((result) => result.status === 'BLOCKED');
    expect(blocked.length).toBeGreaterThan(0);
    expect(blocked[0]!.detail).toContain('browser died on /dashboard');
    expect(summarize(results).status).toBe('BLOCKED');
  });
});

describe('the summary', () => {
  const passing = { id: 'targets-exist' as const, title: 'Target elements exist', status: 'PASSED' as const, detail: 'ok' };

  it('is FAILED when any check failed', () => {
    const result = summarize([passing, { ...passing, id: 'routes-accessible', status: 'FAILED', detail: 'boom' }]);
    expect(result.status).toBe('FAILED');
    expect(result.reason).toContain('routes-accessible');
  });

  it('is BLOCKED when a check could not run, even with no failures', () => {
    expect(summarize([passing, { ...passing, id: 'mobile-layout', status: 'BLOCKED', detail: 'no chrome' }]).status).toBe('BLOCKED');
  });

  it('keeps a skipped check in the reason so it is never read as a pass', () => {
    const result = summarize([passing, { ...passing, id: 'interactions-work', status: 'SKIPPED', detail: 'No step declares an interaction.' }]);
    expect(result.status).toBe('PASSED');
    expect(result.reason).toContain('interactions-work');
    expect(result.reason).toContain('No step declares an interaction.');
  });

  it('is BLOCKED when nothing ran at all', () => {
    expect(summarize([])).toEqual({ status: 'BLOCKED', reason: 'No check ran.' });
  });
});
