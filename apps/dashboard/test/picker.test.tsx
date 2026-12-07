import { describe, expect, it, vi } from 'vitest';
import { attachPicker, selectorForElement } from '../src/lib/picker';

function page(html: string): Document {
  document.body.innerHTML = html;
  return document;
}

describe('selectorForElement', () => {
  it('prefers a test id, then an id, then an aria-label', () => {
    page(`
      <div>
        <button data-testid="save" id="save-button" aria-label="Save the draft">Save</button>
        <a id="help" href="/help">Help</a>
        <input aria-label="Email address" />
      </div>
    `);
    expect(selectorForElement(document.querySelector('[data-testid="save"]')!)).toBe('[data-testid="save"]');
    expect(selectorForElement(document.querySelector('#help')!)).toBe('#help');
    expect(selectorForElement(document.querySelector('input')!)).toBe('input[aria-label="Email address"]');
  });

  it('falls back to a css path when nothing else is unique', () => {
    page('<div><span>one</span><span>two</span></div>');
    const second = document.querySelectorAll('span')[1]!;
    expect(selectorForElement(second)).toBe('body:nth-child(2) > div:nth-child(1) > span:nth-child(2)');
  });

  it('returns a selector that matches exactly one element', () => {
    page('<div><button aria-label="Close">x</button><button aria-label="Close">y</button><button data-testid="unique">z</button></div>');
    const unique = document.querySelector('[data-testid="unique"]')!;
    expect(document.querySelectorAll(selectorForElement(unique))).toHaveLength(1);
  });
});

describe('attachPicker', () => {
  it('hands back the selector of the clicked element and swallows the click', () => {
    page('<div><button data-testid="cta">Get started</button></div>');
    const onPick = vi.fn();
    const handle = attachPicker(document, onPick);
    const button = document.querySelector('[data-testid="cta"]')!;
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    button.dispatchEvent(event);
    expect(onPick).toHaveBeenCalledWith('[data-testid="cta"]');
    expect(event.defaultPrevented).toBe(true);
    expect(handle.active()).toBe(false);
  });

  it('picks only one element, and stops listening when detached', () => {
    page('<button data-testid="one">1</button><button data-testid="two">2</button>');
    const onPick = vi.fn();
    const handle = attachPicker(document, onPick);
    document.querySelector('[data-testid="one"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    document.querySelector('[data-testid="two"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onPick).toHaveBeenCalledTimes(1);

    const second = attachPicker(document, onPick);
    second.detach();
    document.querySelector('[data-testid="two"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(handle.active()).toBe(false);
  });
});
