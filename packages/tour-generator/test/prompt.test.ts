import { describe, expect, it } from 'vitest';
import { buildPrompt } from '../src/prompt.js';
import { reduceScan } from '../src/reduce.js';
import { fixtureScan } from './fixture.js';

const reduced = reduceScan(fixtureScan());
const prompt = buildPrompt({ kind: 'CUSTOMER', locale: 'en', productName: 'Example', scan: reduced });
const sent = `${prompt.system}\n${prompt.user}`;

describe('the prompt payload', () => {
  it('carries no raw HTML', () => {
    expect(sent).not.toContain('<input');
    expect(sent).not.toContain('<!doctype');
    expect(sent).not.toContain('<html');
  });

  it('carries no form value, no password and no email address', () => {
    expect(sent).not.toContain('hunter2');
    expect(sent).not.toContain('someone@example.com');
    expect(sent.toLowerCase()).not.toContain('password');
  });

  it('carries the selectors the model must reuse, verbatim', () => {
    // The evidence travels as JSON, so a selector keeps its exact characters inside the string.
    const inJson = (value: string) => JSON.stringify(value).slice(1, -1);
    expect(sent).toContain(inJson('[data-testid="cta"]'));
    expect(sent).toContain('#email');
    expect(sent).toContain('button.export');
  });

  it('asks for JSON only and for both locales', () => {
    expect(prompt.system).toContain('Answer with JSON only');
    expect(prompt.system).toContain('"steps"');
    expect(prompt.system).toContain('Write both en and ar');
  });

  it('states the step budget of the chosen kind', () => {
    const executive = buildPrompt({ kind: 'EXECUTIVE', locale: 'en', productName: 'Example', scan: reduced });
    expect(executive.system).toContain('At most 5 steps');
  });
});

describe('the reduced scan', () => {
  it('keeps routes, titles, headings, names, roles and selectors', () => {
    expect(reduced.pages.map((page) => page.path)).toEqual(['/', '/dashboard']);
    expect(reduced.pages[1]!.elements[1]).toEqual({ name: 'Export', role: 'button', tag: 'button', selector: 'button.export', stability: 'fragile' });
  });

  it('drops everything else, including values and raw HTML', () => {
    const serialised = JSON.stringify(reduced);
    expect(serialised).not.toContain('hunter2');
    expect(serialised).not.toContain('someone@example.com');
    expect(serialised).not.toContain('<input');
    expect(serialised).not.toContain('forms');
  });

  it('caps pages and elements and says when it trimmed', () => {
    const many = {
      baseUrl: 'https://app.example.test',
      pages: Array.from({ length: 70 }, (_, pageIndex) => ({
        path: `/p${pageIndex}`,
        title: `Page ${pageIndex}`,
        headings: [],
        elements: Array.from({ length: 50 }, (_, elementIndex) => ({
          tag: 'div',
          role: null,
          name: `E${elementIndex}`,
          selector: { selector: `#e${elementIndex}`, kind: 'id' as const },
          stability: 'stable' as const,
        })),
      })),
    };
    const capped = reduceScan(many as never);
    expect(capped.pageCount).toBe(60);
    expect(capped.pages[0]!.elements).toHaveLength(40);
    expect(capped.trimmed).toBe(true);
  });
});
