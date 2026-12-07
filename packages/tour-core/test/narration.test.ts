import { describe, expect, it } from 'vitest';
import { isNarrationStale, narrationScriptHash } from '../src/index.js';

describe('the narration script hash', () => {
  it('is stable across whitespace-only edits', () => {
    const a = narrationScriptHash('Welcome to the tour');
    const b = narrationScriptHash('  Welcome\n\n to the   tour  ');
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it('changes when a word changes', () => {
    expect(narrationScriptHash('Welcome to the tour')).not.toBe(narrationScriptHash('Welcome to the product tour'));
  });

  it('marks audio stale when the script moved on, and current when it did not', () => {
    const hash = narrationScriptHash('Click export to download the report');
    expect(isNarrationStale('Click export to download the report', hash)).toBe(false);
    expect(isNarrationStale('Click export to download the report ', hash)).toBe(false);
    expect(isNarrationStale('Click share to send the report', hash)).toBe(true);
    expect(isNarrationStale('anything', null)).toBe(true);
  });
});
