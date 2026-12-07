import { describe, expect, it } from 'vitest';
import {
  assertScannableUrl,
  isCrawlableLink,
  isPrivateHost,
  isSafeToProbe,
  isSecretField,
  redactText,
  scanSite,
  scoreSelector,
  type RawPageFacts,
  type ScannerPage,
} from '../src/index.js';

function facts(url: string, links: string[], overrides: Partial<RawPageFacts> = {}): RawPageFacts {
  return {
    url,
    title: 'Fixture',
    headings: ['Fixture app'],
    landmarks: ['main'],
    navItems: [],
    elements: [
      {
        tag: 'button',
        role: null,
        name: 'Open menu',
        testId: null,
        id: null,
        ariaLabel: null,
        cssPath: 'body > button:nth-of-type(1)',
        text: 'Open menu',
        type: 'button',
        fieldName: null,
        inDialog: false,
        destructive: false,
      },
    ],
    links,
    forms: [],
    dialogs: [],
    tables: 0,
    cardRegions: 0,
    ...overrides,
  };
}

/** A browser stand-in: the crawl sees only this interface. */
function fakePage(site: Record<string, { links?: string[]; overrides?: Partial<RawPageFacts> }>, options: { failOn?: string } = {}): ScannerPage & { visited: string[] } {
  const visited: string[] = [];
  return {
    visited,
    async visit(url: string) {
      visited.push(url);
      if (options.failOn && url.includes(options.failOn)) throw new Error(`${url} answered 500`);
    },
    async collect() {
      const current = visited[visited.length - 1]!;
      const entry = site[current] ?? {};
      return facts(current, entry.links ?? [], entry.overrides ?? {});
    },
    async screenshot() {
      return;
    },
    requestLog: () => ({ total: visited.length, nonGet: [] }),
  };
}

describe('the authorization fence', () => {
  it('refuses loopback, link-local and private addresses', () => {
    expect(() => assertScannableUrl('http://169.254.169.254/latest/meta-data')).toThrow(/link-local/i);
    expect(() => assertScannableUrl('http://10.0.0.5/')).toThrow(/private/i);
    expect(() => assertScannableUrl('http://192.168.1.10:3000/')).toThrow(/private/i);
    expect(() => assertScannableUrl('http://172.20.0.3/')).toThrow(/private/i);
    expect(() => assertScannableUrl('http://localhost:5173/')).toThrow(/loopback/i);
    expect(isPrivateHost('127.0.0.1')).toMatch(/loopback/);
  });

  it('allows a local address only when the project source itself is local', () => {
    expect(assertScannableUrl('http://localhost:5173/', { allowLocal: true }).port).toBe('5173');
    expect(assertScannableUrl('https://tour.example/app').hostname).toBe('tour.example');
  });

  it('never visits a logout path and never leaves http', () => {
    expect(() => assertScannableUrl('https://tour.example/logout')).toThrow(/logout/i);
    expect(() => assertScannableUrl('file:///etc/passwd')).toThrow(/http/i);
  });

  it('refuses before any page is opened, and says why', async () => {
    const page = fakePage({});
    const result = await scanSite({ baseUrl: 'http://10.0.0.5/', page });
    expect(result.status).toBe('BLOCKED');
    expect(result.reason).toMatch(/private/i);
    expect(result.pages).toEqual([]);
    expect(page.visited).toEqual([]);
  });
});

describe('link policy', () => {
  const base = new URL('https://tour.example/');

  it('follows same-origin pages only', () => {
    expect(isCrawlableLink('/pricing', base)).toBe(true);
    expect(isCrawlableLink('https://tour.example/docs', base)).toBe(true);
    expect(isCrawlableLink('https://other.example/docs', base)).toBe(false);
    expect(isCrawlableLink('mailto:sales@tour.example', base)).toBe(false);
    expect(isCrawlableLink('tel:+201000000000', base)).toBe(false);
    expect(isCrawlableLink('/report.pdf', base)).toBe(false);
    expect(isCrawlableLink('/logout', base)).toBe(false);
  });

  it('visits each route once, whatever order the links come in', async () => {
    const page = fakePage({
      'https://tour.example/': { links: ['/a', '/b', '/a#section'] },
      'https://tour.example/a': { links: ['/', '/b'] },
      'https://tour.example/b': { links: [] },
    });
    const result = await scanSite({ baseUrl: 'https://tour.example/', page, maxDepth: 3 });
    expect(page.visited).toEqual(['https://tour.example/', 'https://tour.example/a', 'https://tour.example/b']);
    expect(result.pageCount).toBe(3);
    expect(result.truncated).toBe(false);
  });

  it('honours the depth cap', async () => {
    const page = fakePage({
      'https://tour.example/': { links: ['/a'] },
      'https://tour.example/a': { links: ['/b'] },
      'https://tour.example/b': { links: [] },
    });
    const result = await scanSite({ baseUrl: 'https://tour.example/', page, maxDepth: 1 });
    expect(result.pageCount).toBe(2);
  });

  it('stops at maxPages and says it truncated', async () => {
    const site: Record<string, { links?: string[] }> = { 'https://tour.example/': { links: ['/p1'] } };
    for (let index = 1; index <= 40; index += 1) site[`https://tour.example/p${index}`] = { links: [`/p${index + 1}`] };
    const page = fakePage(site);
    const result = await scanSite({ baseUrl: 'https://tour.example/', page, maxPages: 5, maxDepth: 40 });
    expect(result.pageCount).toBe(5);
    expect(result.truncated).toBe(true);
  });

  it('reports a page that fails instead of pretending it was scanned', async () => {
    const page = fakePage({ 'https://tour.example/': { links: ['/broken'] } }, { failOn: '/broken' });
    await expect(scanSite({ baseUrl: 'https://tour.example/', page })).rejects.toThrow(/500/);
  });
});

describe('selectors', () => {
  it('prefers a test id, then an id, then an accessible name, then CSS', () => {
    const full = scoreSelector({ testId: 'cta', id: 'cta-button', ariaLabel: 'Start', role: 'button', name: 'Start', cssPath: 'body > button:nth-of-type(2)' });
    expect(full.selector).toEqual({ selector: '[data-testid="cta"]', kind: 'test-id' });
    expect(full.fallbacks.map((candidate) => candidate.kind)).toEqual(['id', 'aria-label', 'role-name']);
    expect(full.stability).toBe('stable');

    const byName = scoreSelector({ testId: null, id: null, ariaLabel: 'Start', role: 'button', name: 'Start', cssPath: 'body > button' });
    expect(byName.selector.kind).toBe('aria-label');
    expect(byName.stability).toBe('fair');

    const byPath = scoreSelector({ testId: null, id: null, ariaLabel: null, role: null, name: 'Start', cssPath: 'body > div > button:nth-of-type(2)' });
    expect(byPath.selector.kind).toBe('css-path');
    expect(byPath.stability).toBe('fragile');
  });

  it('keeps at most three fallbacks', () => {
    const scored = scoreSelector({ testId: 'a', id: 'b', ariaLabel: 'c', role: 'button', name: 'd', cssPath: 'body > e' });
    expect(scored.fallbacks).toHaveLength(3);
  });
});

describe('redaction', () => {
  it('replaces emails, phone numbers and long tokens', () => {
    expect(redactText('write to sara@client.example')).toBe('write to [redacted]');
    expect(redactText('call +20 100 000 0000 now')).toContain('[redacted]');
    expect(redactText('key 9f2c1d8e7a6b5c4d3e2f1a0b9c8d7e6f')).toBe('key [redacted]');
  });

  it('never reads a password or a secret-named field', () => {
    expect(isSecretField('password', 'password')).toBe(true);
    expect(isSecretField('apiKey', 'text')).toBe(true);
    expect(isSecretField('user_token', null)).toBe(true);
    expect(isSecretField('email', 'email')).toBe(false);
  });

  it('redacts the text it stores, and keeps field names but no values', async () => {
    const page = fakePage({
      'https://tour.example/': {
        overrides: {
          title: 'Acme for sara@client.example',
          headings: ['Signed in as sara@client.example'],
          elements: [
            {
              tag: 'button',
              role: null,
              name: 'Email sara@client.example',
              testId: 'mail',
              id: null,
              ariaLabel: null,
              cssPath: 'body > button',
              text: 'Email sara@client.example',
              type: 'button',
              fieldName: null,
              inDialog: false,
              destructive: false,
            },
          ],
          forms: [{ name: 'Sign in', fields: [{ label: 'Email', type: 'email', name: 'email' }] }],
        },
      },
    });
    const result = await scanSite({ baseUrl: 'https://tour.example/', page });
    const stored = JSON.stringify(result);
    expect(stored).not.toContain('sara@client.example');
    expect(stored).toContain('[redacted]');
    expect(stored).toContain('"name":"email"');
  });
});

describe('interaction policy', () => {
  it('probes only clearly non-destructive controls', () => {
    expect(isSafeToProbe('Open menu', 'button')).toBe(true);
    expect(isSafeToProbe('Next', null)).toBe(true);
    expect(isSafeToProbe('Show details', 'button')).toBe(true);
    expect(isSafeToProbe('Delete project', 'button')).toBe(false);
    expect(isSafeToProbe('Open and pay', 'button')).toBe(false);
    expect(isSafeToProbe('Open', 'submit')).toBe(false);
  });
});

describe('counts', () => {
  it('page and element counts match what the pages contain', async () => {
    const page = fakePage({ 'https://tour.example/': { links: ['/a'] }, 'https://tour.example/a': { links: [] } });
    const result = await scanSite({ baseUrl: 'https://tour.example/', page });
    expect(result.pageCount).toBe(result.pages.length);
    expect(result.elementCount).toBe(result.pages.reduce((total, entry) => total + entry.elements.length, 0));
    expect(result.requests.nonGet).toEqual([]);
  });
});

describe('interaction probes', () => {
  const site = { 'https://shop.example/': { links: [] } };

  it('records nothing when the job did not ask for probing', async () => {
    const result = await scanSite({ baseUrl: 'https://shop.example/', page: fakePage(site) });
    expect(result.pages[0]!.interactions).toEqual([]);
  });

  it('clicks the safe controls and records what each one did', async () => {
    const clicked: string[] = [];
    const page = fakePage(site);
    page.probe = async (candidate) => {
      clicked.push(candidate.selector);
      return { outcome: 'dialog', detail: 'opened a dialog' };
    };
    const result = await scanSite({ baseUrl: 'https://shop.example/', page, probeInteractions: true });
    expect(clicked).toHaveLength(1);
    expect(result.pages[0]!.interactions[0]).toMatchObject({ name: 'Open menu', outcome: 'dialog' });
  });

  it('never clicks a destructive control', async () => {
    const clicked: string[] = [];
    const page = fakePage({
      'https://shop.example/': {
        links: [],
        overrides: {
          elements: [
            {
              tag: 'button',
              role: null,
              name: 'Delete account',
              testId: null,
              id: null,
              ariaLabel: null,
              cssPath: 'body > button:nth-of-type(1)',
              text: 'Delete account',
              type: 'button',
              fieldName: null,
              inDialog: false,
              destructive: true,
            },
          ],
        },
      },
    });
    page.probe = async (candidate) => {
      clicked.push(candidate.selector);
      return { outcome: 'no-change', detail: 'nothing' };
    };
    const result = await scanSite({ baseUrl: 'https://shop.example/', page, probeInteractions: true });
    expect(clicked).toEqual([]);
    expect(result.pages[0]!.interactions).toEqual([]);
  });

  it('records a probe that threw as a fact instead of failing the scan', async () => {
    const page = fakePage(site);
    page.probe = async () => {
      throw new Error('the element went away');
    };
    const result = await scanSite({ baseUrl: 'https://shop.example/', page, probeInteractions: true });
    expect(result.status).toBe('PASSED');
    expect(result.pages[0]!.interactions[0]!.detail).toContain('the element went away');
  });

  it('caps how many controls one page may click', async () => {
    const elements = Array.from({ length: 9 }, (_, index) => ({
      tag: 'button',
      role: null,
      name: `Button ${index}`,
      testId: null,
      id: null,
      ariaLabel: null,
      cssPath: `body > button:nth-of-type(${index + 1})`,
      text: `Button ${index}`,
      type: 'button',
      fieldName: null,
      inDialog: false,
      destructive: false,
    }));
    const page = fakePage({ 'https://shop.example/': { links: [], overrides: { elements } } });
    page.probe = async () => ({ outcome: 'no-change', detail: 'nothing' });
    const result = await scanSite({ baseUrl: 'https://shop.example/', page, probeInteractions: true, maxProbes: 3 });
    expect(result.pages[0]!.interactions).toHaveLength(3);
  });
});
