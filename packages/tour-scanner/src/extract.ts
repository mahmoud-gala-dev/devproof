/// <reference lib="dom" />
import type { RawElement, RawPageFacts } from './types.js';

/**
 * Runs inside the page. It reads structure only: no field value is ever read, and
 * anything matching a secret field name is skipped before it can reach the
 * result. Everything here has to stay serialisable — Playwright ships this
 * function's source to the browser.
 */
export function extractPageFacts(): RawPageFacts {
  const SECRET = /pass(word)?|token|secret|api[-_]?key|otp|cvv|cvc|ssn|iban|card[-_]?number/i;

  const accessibleName = (element: Element): string => {
    const labelled = element.getAttribute('aria-labelledby');
    if (labelled) {
      const text = labelled
        .split(/\s+/)
        .map((id) => element.ownerDocument.getElementById(id)?.textContent?.trim() ?? '')
        .filter(Boolean)
        .join(' ');
      if (text) return text;
    }
    const aria = element.getAttribute('aria-label');
    if (aria && aria.trim()) return aria.trim();
    const text = (element.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (text) return text;
    const title = element.getAttribute('title');
    return title ? title.trim() : '';
  };

  const cssPath = (element: Element): string => {
    const parts: string[] = [];
    let node: Element | null = element;
    let guard = 0;
    while (node && node.nodeType === 1 && guard < 6) {
      const tag = node.tagName.toLowerCase();
      if (tag === 'html' || tag === 'body') break;
      const parent: Element | null = node.parentElement;
      if (!parent) {
        parts.unshift(tag);
        break;
      }
      const index = Array.from(parent.children).filter((child) => child.tagName === node!.tagName).indexOf(node) + 1;
      parts.unshift(`${tag}:nth-of-type(${index})`);
      node = parent;
      guard += 1;
    }
    return parts.length > 0 ? `body > ${parts.join(' > ')}` : 'body';
  };

  const elements: RawElement[] = [];
  const seen = new Set<Element>();

  const record = (element: Element, inDialog: boolean): void => {
    if (seen.has(element)) return;
    seen.add(element);
    const tag = element.tagName.toLowerCase();
    const type = element.getAttribute('type');
    const fieldName = element.getAttribute('name');
    if (tag === 'input' && (type === 'password' || (fieldName && SECRET.test(fieldName)))) return;
    if (element.hasAttribute('data-devproof-redact')) return;
    const name = accessibleName(element);
    elements.push({
      tag,
      role: element.getAttribute('role'),
      name,
      testId: element.getAttribute('data-testid'),
      id: element.getAttribute('id'),
      ariaLabel: element.getAttribute('aria-label'),
      cssPath: cssPath(element),
      text: name,
      type,
      fieldName,
      inDialog,
      destructive: /delete|remove|pay|buy|submit|send|publish|logout|sign out|deactivate|checkout/i.test(name),
    });
  };

  for (const element of Array.from(document.querySelectorAll('a, button, [role="button"], [role="tab"], [role="menuitem"], input, select, textarea, [data-testid]'))) {
    record(element, element.closest('[role="dialog"], dialog') !== null);
  }

  const forms = Array.from(document.querySelectorAll('form')).map((form) => ({
    name: accessibleName(form),
    fields: Array.from(form.querySelectorAll('input, select, textarea'))
      .map((field) => {
        const type = field.getAttribute('type') ?? field.tagName.toLowerCase();
        const name = field.getAttribute('name');
        if (type === 'password' || (name && SECRET.test(name))) return null;
        const id = field.getAttribute('id');
        const label = id ? (document.querySelector(`label[for="${id}"]`)?.textContent ?? '').trim() : '';
        return { label: label || (field.getAttribute('aria-label') ?? ''), type, name };
      })
      .filter((field): field is { label: string; type: string; name: string | null } => field !== null),
  }));

  const links = Array.from(document.querySelectorAll('a[href]')).map((anchor) => anchor.getAttribute('href') ?? '');

  return {
    url: location.href,
    title: document.title,
    headings: Array.from(document.querySelectorAll('h1, h2, h3')).map((heading) => (heading.textContent ?? '').replace(/\s+/g, ' ').trim()),
    landmarks: Array.from(document.querySelectorAll('header, nav, main, aside, footer, [role="navigation"], [role="main"]')).map(
      (element) => element.tagName.toLowerCase(),
    ),
    navItems: Array.from(document.querySelectorAll('nav a, [role="navigation"] a')).map((anchor) => (anchor.textContent ?? '').replace(/\s+/g, ' ').trim()),
    elements,
    links,
    forms,
    dialogs: Array.from(document.querySelectorAll('[role="dialog"], dialog')).map(accessibleName),
    tables: document.querySelectorAll('table').length,
    cardRegions: document.querySelectorAll('[class*="card" i], [data-testid*="card" i]').length,
  };
}
