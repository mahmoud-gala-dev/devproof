import { readFileSync } from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PortalView } from '../src/PortalView';
import type { PortalPayload } from '../src/types';

const payload: PortalPayload = {
  portal: {
    id: 'p1',
    title: 'Nile Storefront delivery',
    companyName: 'Nile Retail Group',
    accentColor: '#22c55e',
    introduction: 'The storefront is ready for review.',
    features: [{ title: 'Checkout', description: 'Card and wallet checkout.' }],
    deliveryNotes: 'Handover call on Thursday.',
    contactEmail: 'ops@nile.example',
    contactPhone: '+20 100 000 0000',
    locale: 'ar',
    theme: 'dark',
    logoUrl: null,
    publishedAt: '2026-12-07T00:00:00.000Z',
    expiresAt: null,
  },
  project: { name: 'Nile Storefront', summary: null, type: 'WEB_APP', technologyTags: ['react'] },
  files: [
    { id: 'f1', section: 'reports', label: 'qa-suite.png', mimeType: 'image/png', byteSize: 2048, sha256: 'a'.repeat(64), url: '/api/portal/x/file/f1' },
  ],
};

/** Every Latin run must sit inside an isolated bdi, never bare in an RTL flow. */
function bareLatinRuns(markup: string, runs: string[]): string[] {
  // Attribute values (href, alt, src) are not text runs: strip them first so the
  // check is about what the reader sees inside an RTL paragraph.
  const html = markup.replace(/\s(href|alt|src|class|style|id|title|controls|loading|preload|download|type|autocomplete)="[^"]*"/gi, '');
  const bare: string[] = [];
  for (const run of runs) {
    const escaped = run.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matches = [...html.matchAll(new RegExp(escaped, 'g'))];
    for (const match of matches) {
      const before = html.slice(0, match.index ?? 0);
      const opened = before.lastIndexOf('<bdi');
      const closed = before.lastIndexOf('</bdi>');
      const tag = opened > closed ? before.slice(opened) : '';
      if (!tag.includes('dir="ltr"')) bare.push(run);
    }
  }
  return bare;
}

describe('client portal bidi isolation', () => {
  it('renders the Arabic page right to left', () => {
    const html = renderToStaticMarkup(<PortalView payload={payload} lang="ar" onToggleLang={() => {}} />);
    expect(html).toContain('dir="rtl"');
    expect(html).toContain('مقدمة');
  });

  it('keeps every Latin run isolated inside the Arabic page', () => {
    const html = renderToStaticMarkup(<PortalView payload={payload} lang="ar" onToggleLang={() => {}} />);
    const latin = [
      'Nile Retail Group',
      'Nile Storefront delivery',
      'Nile Storefront',
      'WEB_APP',
      'The storefront is ready for review.',
      'Checkout',
      'Card and wallet checkout.',
      'Handover call on Thursday.',
      'ops@nile.example',
      '+20 100 000 0000',
      'qa-suite.png',
      '2 KB',
    ];
    expect(bareLatinRuns(html, latin)).toEqual([]);
  });

  it('isolates the Latin runs on the English page too, so the rule cannot rot', () => {
    const html = renderToStaticMarkup(<PortalView payload={payload} lang="en" onToggleLang={() => {}} />);
    expect(html).toContain('dir="ltr"');
    expect(bareLatinRuns(html, ['qa-suite.png', 'Nile Retail Group'])).toEqual([]);
  });

  it('carries the CSS rule that makes bdi isolate, not just the attribute', () => {
    const css = readFileSync(path.join(__dirname, '..', 'src', 'styles.css'), 'utf8');
    expect(css).toMatch(/\.portal-shell bdi\s*\{[^}]*unicode-bidi:\s*isolate/);
    expect(css).toMatch(/\.portal-shell bdi\[dir='ltr'\]\s*\{[^}]*unicode-bidi:\s*isolate/);
  });
});
