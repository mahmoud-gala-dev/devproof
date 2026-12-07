import type { ScanEvidence } from '../src/reduce.js';

/**
 * A scan as the scanner really returns it, including the things the model must
 * never see: form values, raw HTML and an email address typed into a field.
 */
export function fixtureScan(): ScanEvidence & Record<string, unknown> {
  return {
    baseUrl: 'https://app.example.test',
    html: '<!doctype html><html><body><input type="password" value="hunter2"></body></html>',
    pages: [
      {
        url: 'https://app.example.test/',
        path: '/',
        title: 'Home',
        headings: ['Welcome', 'Getting started'],
        elements: [
          { tag: 'a', role: 'link', name: 'Get started', selector: { selector: '[data-testid="cta"]', kind: 'test-id' }, stability: 'stable', text: 'Get started' },
          { tag: 'input', role: 'textbox', name: 'Email', selector: { selector: '#email', kind: 'id' }, stability: 'stable', value: 'someone@example.com' },
        ],
        forms: [{ name: 'signin', fields: [{ label: 'Password', type: 'password', name: 'password' }] }],
        values: { password: 'hunter2' },
      },
      {
        url: 'https://app.example.test/dashboard',
        path: '/dashboard',
        title: 'Dashboard',
        headings: ['Your numbers'],
        elements: [
          { tag: 'div', role: null, name: 'Stats', selector: { selector: '[data-testid="stats"]', kind: 'test-id' }, stability: 'stable' },
          { tag: 'button', role: 'button', name: 'Export', selector: { selector: 'button.export', kind: 'css-path' }, stability: 'fragile' },
        ],
      },
    ],
  } as unknown as ScanEvidence & Record<string, unknown>;
}
