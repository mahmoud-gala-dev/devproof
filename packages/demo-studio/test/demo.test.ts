import { describe, expect, it } from 'vitest';
import { findBrowser } from '@devproof/demo-studio';

describe('demo studio', () => {
  it('finds a browser binary or reports none, never a guessed path', () => {
    const browser = findBrowser();
    if (browser) expect(browser.startsWith('/')).toBe(true);
    else expect(browser).toBeNull();
  });
});
