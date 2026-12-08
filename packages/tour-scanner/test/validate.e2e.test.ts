import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openValidationPage } from '../src/index.js';
import { runChecks, summarize, type ValidationInput, type ValidationStep } from '@devproof/tour-validator';
import { PAGES } from './fixture/pages.js';

function findChrome(): string | null {
  for (const candidate of [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return null;
}

const chrome = findChrome();
const here = path.dirname(fileURLToPath(import.meta.url));
const playerBundle = path.resolve(here, '../../tour-sdk/dist/tour.global.js');
const maybe = chrome ? describe : describe.skip;

/**
 * The validator is proven against a real browser and the same five-route fixture
 * the scanner uses, because "the selector resolves" is a claim about a DOM.
 *
 * The player is not mounted in these runs, so the two tooltip checks must come
 * back BLOCKED. A run that says PASSED without measuring a tooltip would be the
 * exact failure this phase exists to prevent.
 */
maybe('validating a tour against the fixture app in Chrome', () => {
  let server: Server;
  let origin = '';

  beforeAll(async () => {
    server = createServer((request, response) => {
      const pathname = (request.url ?? '/').split('?')[0]!.replace(/\/+$/, '') || '/';
      const body = PAGES[pathname];
      if (!body) {
        response.writeHead(404, { 'content-type': 'text/html' }).end('<h1>Not found</h1>');
        return;
      }
      response.writeHead(200, { 'content-type': 'text/html' }).end(body);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    origin = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const steps: ValidationStep[] = [
    { position: 1, route: '/', selector: { primary: '#danger' }, stability: 'stable', generatedForProjectVersionId: 'v1' },
    {
      position: 2,
      route: '/',
      selector: { primary: '[data-testid="open-menu"]' },
      expectedAction: { type: 'click' },
      stability: 'stable',
      generatedForProjectVersionId: 'v1',
    },
    {
      position: 3,
      route: '/pricing',
      selector: { primary: 'button[aria-label="Show plans"]' },
      stability: 'stable',
      generatedForProjectVersionId: 'v1',
    },
    { position: 4, route: '/docs', selector: { primary: 'h2' }, stability: 'stable', generatedForProjectVersionId: 'v1' },
  ];

  const input: ValidationInput = {
    steps,
    projectVersionId: 'v1',
    allowedEmails: ['sales@fixture.example', 'sara@client.example'],
    desktop: { width: 1440, height: 900 },
    mobile: { width: 390, height: 844 },
  };

  it('passes the seven checks it can run and blocks the two tooltip checks', async () => {
    const opened = await openValidationPage(chrome!, origin, input.desktop);
    try {
      const checks = await runChecks(opened.handle, input);
      const byId = Object.fromEntries(checks.map((check) => [check.id, check]));
      expect(checks).toHaveLength(9);
      expect(byId['targets-exist']!.status).toBe('PASSED');
      expect(byId['selectors-stable']!.status).toBe('PASSED');
      expect(byId['routes-accessible']!.status).toBe('PASSED');
      expect(byId['interactions-work']!.status).toBe('PASSED');
      expect(byId['navigation-order']!.status).toBe('PASSED');
      expect(byId['no-sensitive-data']!.status).toBe('PASSED');
      expect(byId['no-outdated-steps']!.status).toBe('PASSED');
      expect(byId['mobile-layout']!.status).toBe('BLOCKED');
      expect(byId['tooltips-visible']!.status).toBe('BLOCKED');
      expect(summarize(checks).status).toBe('BLOCKED');
    } finally {
      await opened.close();
    }
  });

  it('fails a selector that matches two cards, with the count', async () => {
    const opened = await openValidationPage(chrome!, origin, input.desktop);
    try {
      const checks = await runChecks(opened.handle, {
        ...input,
        steps: [{ position: 1, route: '/docs', selector: { primary: '.card' }, stability: 'stable' }],
      });
      const stable = checks.find((check) => check.id === 'selectors-stable')!;
      expect(stable.status).toBe('FAILED');
      expect(stable.detail).toContain('matches 2 elements');
    } finally {
      await opened.close();
    }
  });

  it('fails the password page without repeating the password value', async () => {
    const opened = await openValidationPage(chrome!, origin, input.desktop);
    try {
      const checks = await runChecks(opened.handle, {
        ...input,
        steps: [{ position: 1, route: '/login', selector: { primary: '#password' }, stability: 'stable' }],
      });
      const sensitive = checks.find((check) => check.id === 'no-sensitive-data')!;
      expect(sensitive.status).toBe('FAILED');
      expect(sensitive.detail).toContain('password field value');
      expect(sensitive.detail).not.toContain('hunter2-secret');
      const routes = checks.find((check) => check.id === 'routes-accessible')!;
      expect(routes.status).toBe('FAILED');
      expect(routes.detail).toContain('login page');
    } finally {
      await opened.close();
    }
  });

  it('mounts the real player and measures a tooltip that exists', async () => {
    if (!existsSync(playerBundle)) {
      throw new Error(`missing ${playerBundle}: build packages/tour-sdk first`);
    }
    const opened = await openValidationPage(chrome!, origin, input.desktop, {
      bundlePath: playerBundle,
      defaultLocale: 'en',
      steps: steps.map((step) => ({
        id: `s${step.position}`,
        position: step.position,
        kind: 'EXPLAIN',
        route: step.route,
        selector: { primary: step.selector.primary, fallbacks: step.selector.fallbacks ?? [] },
        title: { en: `Step ${step.position}` },
        description: { en: 'A short line of tooltip text for the check.' },
        tooltipPosition: 'bottom',
        spotlight: {},
        durationMs: 0,
        expectedAction: step.expectedAction ?? null,
      })),
    });
    try {
      expect(opened.handle.supportsTooltips).toBe(true);
      const checks = await runChecks(opened.handle, input);
      const byId = Object.fromEntries(checks.map((check) => [check.id, check]));
      expect(byId['tooltips-visible']!.status, byId['tooltips-visible']!.detail).toBe('PASSED');
      expect(byId['mobile-layout']!.status, byId['mobile-layout']!.detail).toBe('PASSED');
      expect(summarize(checks).status).toBe('PASSED');
    } finally {
      await opened.close();
    }
  }, 180_000);

  it('runs the nine checks on a ten-step tour well inside the 90 second budget', async () => {
    const targets = [
      { route: '/', selector: '#danger' },
      { route: '/', selector: '[data-testid="open-menu"]' },
      { route: '/', selector: 'a[href="/pricing"]' },
      { route: '/', selector: 'a[href="/docs"]' },
      { route: '/', selector: 'a[href="/dashboard"]' },
      { route: '/', selector: 'h1' },
      { route: '/pricing', selector: 'button[aria-label="Show plans"]' },
      { route: '/pricing', selector: 'table' },
      { route: '/pricing', selector: 'table th:first-child' },
      { route: '/pricing', selector: 'h1' },
    ];
    const tenSteps: ValidationStep[] = targets.map((target, index) => ({
      position: index + 1,
      route: target.route,
      selector: { primary: target.selector },
      stability: 'stable',
      generatedForProjectVersionId: 'v1',
    }));
    const tenInput: ValidationInput = { ...input, steps: tenSteps };

    const started = Date.now();
    const opened = await openValidationPage(chrome!, origin, tenInput.desktop, {
      bundlePath: playerBundle,
      defaultLocale: 'en',
      steps: tenSteps.map((step) => ({
        id: `s${step.position}`,
        position: step.position,
        kind: 'EXPLAIN',
        route: step.route,
        selector: { primary: step.selector.primary, fallbacks: [] },
        title: { en: `Step ${step.position}` },
        description: { en: 'A short line of tooltip text for the check.' },
        tooltipPosition: 'bottom',
        spotlight: {},
        durationMs: 0,
        expectedAction: null,
      })),
    });
    let checks;
    try {
      checks = await runChecks(opened.handle, tenInput);
    } finally {
      await opened.close();
    }
    const elapsedMs = Date.now() - started;

    const byId = Object.fromEntries(checks.map((check) => [check.id, check]));
    expect(byId['tooltips-visible']!.status, byId['tooltips-visible']!.detail).toBe('PASSED');
    expect(byId['mobile-layout']!.status, byId['mobile-layout']!.detail).toBe('PASSED');
    expect(byId['targets-exist']!.status).toBe('PASSED');
    expect(summarize(checks).status).toBe('PASSED');
    // The spec's budget for a ten-step tour. The measured number goes in the report.
    expect(elapsedMs).toBeLessThan(90_000);
    console.log(`ten-step validation took ${Math.round(elapsedMs / 100) / 10}s`);
  }, 180_000);
});
