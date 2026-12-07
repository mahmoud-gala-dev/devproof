import { describe, expect, it } from 'vitest';
import { canonicalJson, contentHash, pickLocale, validateTour, type TourDefinitionInput, type TourStepInput } from '../src/index.js';

function step(overrides: Partial<TourStepInput> = {}): TourStepInput {
  return {
    position: 1,
    kind: 'EXPLAIN',
    route: '/',
    selector: { primary: '#hero', fallbacks: [] },
    title: { en: 'Welcome' },
    description: { en: 'This is the home page' },
    ...overrides,
  };
}

const options = { defaultLocale: 'en' };

describe('canonical hashing', () => {
  it('is stable across key order in the same object', () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe(canonicalJson({ a: 2, b: 1 }));
  });

  it('gives the same hash to the same tour whatever order the steps arrive in', () => {
    const first = contentHash({ steps: [step({ position: 1 }), step({ position: 2, selector: { primary: '#nav', fallbacks: [] } })] });
    const second = contentHash({ steps: [step({ position: 2, selector: { primary: '#nav', fallbacks: [] } }), step({ position: 1 })] });
    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
  });

  it('changes when a step title changes', () => {
    const before = contentHash({ steps: [step({ position: 1 }), step({ position: 2 })] });
    const after = contentHash({ steps: [step({ position: 1 }), step({ position: 2, title: { en: 'Changed' } })] });
    expect(before).not.toBe(after);
  });

  it('changes when a fallback selector is added, because the tour now points somewhere else', () => {
    const before = contentHash({ steps: [step()] });
    const after = contentHash({ steps: [step({ selector: { primary: '#hero', fallbacks: ['main'] } })] });
    expect(before).not.toBe(after);
  });

  it('ignores branch order but not branch content', () => {
    const steps = [step({ position: 1 }), step({ position: 2 })];
    const a = contentHash({
      steps,
      branches: [
        { fromPosition: 1, toPosition: 2, condition: { always: true } },
        { fromPosition: 2, toPosition: 1, condition: { always: false } },
      ],
    });
    const b = contentHash({
      steps,
      branches: [
        { fromPosition: 2, toPosition: 1, condition: { always: false } },
        { fromPosition: 1, toPosition: 2, condition: { always: true } },
      ],
    });
    const c = contentHash({ steps, branches: [{ fromPosition: 1, toPosition: 2, condition: { always: false } }] });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});

describe('locale fallback', () => {
  it('uses the requested locale, then the default, then any text', () => {
    expect(pickLocale({ en: 'Hello', ar: 'مرحبا' }, 'ar', 'en')).toBe('مرحبا');
    expect(pickLocale({ en: 'Hello' }, 'ar', 'en')).toBe('Hello');
    expect(pickLocale({ fr: 'Bonjour' }, 'ar', 'en')).toBe('Bonjour');
    expect(pickLocale({}, 'ar', 'en')).toBe('');
  });

  it('treats whitespace-only text as missing', () => {
    expect(pickLocale({ en: 'Hello', ar: '   ' }, 'ar', 'en')).toBe('Hello');
  });
});

describe('validation', () => {
  it('accepts a well-formed tour', () => {
    expect(validateTour({ steps: [step(), step({ position: 2, selector: { primary: '#cta', fallbacks: [] } })] }, options)).toEqual([]);
  });

  it('refuses a tour with no steps', () => {
    const issues = validateTour({ steps: [] }, options);
    expect(issues.map((issue) => issue.code)).toContain('NO_STEPS');
  });

  it('refuses duplicate and gapped positions', () => {
    const duplicate = validateTour({ steps: [step(), step()] }, options);
    expect(duplicate.map((issue) => issue.code)).toContain('POSITION_DUPLICATE');

    const gap = validateTour({ steps: [step({ position: 1 }), step({ position: 3 })] }, options);
    expect(gap.map((issue) => issue.code)).toContain('POSITION_GAP');
  });

  it('refuses a route that is not a path', () => {
    const issues = validateTour({ steps: [step({ route: 'dashboard' })] }, options);
    expect(issues.map((issue) => issue.code)).toContain('BAD_ROUTE');
  });

  it('refuses a step with no title in the default locale', () => {
    const issues = validateTour({ steps: [step({ title: { ar: 'أهلا' } })] }, options);
    expect(issues.map((issue) => issue.code)).toContain('MISSING_TITLE');
  });

  it('refuses a step that points at nothing unless it declares itself full-page', () => {
    const missing = validateTour({ steps: [step({ selector: { primary: '', fallbacks: [] } })] }, options);
    expect(missing.map((issue) => issue.code)).toContain('MISSING_TARGET');

    const fullPage = validateTour(
      { steps: [step({ selector: { primary: '', fallbacks: [] }, spotlight: { fullPage: true } })] },
      options,
    );
    expect(fullPage).toEqual([]);
  });

  it('refuses an action step that declares no valid action', () => {
    const issues = validateTour({ steps: [step({ kind: 'ACTION', expectedAction: {} })] }, options);
    expect(issues.map((issue) => issue.code)).toContain('BAD_ACTION');

    const ok = validateTour({ steps: [step({ kind: 'ACTION', expectedAction: { type: 'click' } })] }, options);
    expect(ok).toEqual([]);
  });

  it('refuses a branch that points at a step which does not exist', () => {
    const issues = validateTour({ steps: [step()], branches: [{ fromPosition: 1, toPosition: 9, condition: {} }] }, options);
    expect(issues.map((issue) => issue.code)).toContain('BAD_BRANCH');
  });

  it('refuses a selector with a line break, because it cannot be a selector', () => {
    const issues = validateTour({ steps: [step({ selector: { primary: '#a\n#b', fallbacks: [] } })] }, options);
    expect(issues.map((issue) => issue.code)).toContain('BAD_SELECTOR');
  });
});
