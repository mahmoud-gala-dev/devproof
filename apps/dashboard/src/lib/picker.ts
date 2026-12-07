/**
 * Turning a clicked element into a selector, and listening for that click inside
 * a same-origin preview frame. Both halves are plain DOM so they can be tested
 * without a browser and reused by any frame the editor embeds.
 */

function escapeValue(value: string): string {
  return value.replace(/([^\w-])/g, '\\$1');
}

function isUnique(doc: Document, selector: string): boolean {
  try {
    return doc.querySelectorAll(selector).length === 1;
  } catch {
    return false;
  }
}

function cssPath(element: Element): string {
  const parts: string[] = [];
  let node: Element | null = element;
  while (node && node.nodeType === 1 && parts.length < 6) {
    if (node.id) {
      parts.unshift(`#${escapeValue(node.id)}`);
      break;
    }
    const parent: Element | null = node.parentElement;
    if (!parent) break;
    const index = Array.from(parent.children).indexOf(node) + 1;
    parts.unshift(`${node.tagName.toLowerCase()}:nth-child(${index})`);
    node = parent;
  }
  return parts.join(' > ');
}

function implicitRole(element: Element): string | null {
  const tag = element.tagName.toLowerCase();
  if (tag === 'button') return 'button';
  if (tag === 'a' && element.hasAttribute('href')) return 'link';
  if (tag === 'input') return 'textbox';
  return null;
}

/**
 * The best selector this element can carry, in the same order the scanner scores
 * them: test id, then id, then aria-label, then role and name, then a CSS path.
 * A candidate is only used when it matches exactly one element on the page.
 */
export function selectorForElement(element: Element): string {
  const doc = element.ownerDocument;
  const testId = element.getAttribute('data-testid');
  if (testId) {
    const selector = `[data-testid="${testId}"]`;
    if (isUnique(doc, selector)) return selector;
  }
  if (element.id) {
    const selector = `#${escapeValue(element.id)}`;
    if (isUnique(doc, selector)) return selector;
  }
  const aria = element.getAttribute('aria-label');
  if (aria) {
    const selector = `${element.tagName.toLowerCase()}[aria-label="${aria.replace(/"/g, '\\"')}"]`;
    if (isUnique(doc, selector)) return selector;
  }
  const role = element.getAttribute('role') ?? implicitRole(element);
  if (role) {
    const selector = `${element.tagName.toLowerCase()}[role="${role}"]`;
    if (isUnique(doc, selector)) return selector;
  }
  return cssPath(element);
}

export interface PickerHandle {
  /** True while a click would be captured instead of reaching the page. */
  active(): boolean;
  detach(): void;
}

/**
 * Listen for one click inside a same-origin document and hand back the selector
 * of what was clicked. The click is swallowed so the preview never navigates or
 * submits while the author is picking a target.
 */
export function attachPicker(doc: Document, onPick: (selector: string) => void): PickerHandle {
  let active = true;
  const onClick = (event: Event) => {
    if (!active) return;
    event.preventDefault();
    event.stopPropagation();
    const target = event.target;
    if (!target || !(target as Element).tagName) return;
    active = false;
    doc.removeEventListener('click', onClick, true);
    onPick(selectorForElement(target as Element));
  };
  doc.addEventListener('click', onClick, true);
  return {
    active: () => active,
    detach: () => {
      active = false;
      doc.removeEventListener('click', onClick, true);
    },
  };
}
