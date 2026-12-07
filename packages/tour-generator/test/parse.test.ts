import { describe, expect, it } from 'vitest';
import { GenerationError, parseDraft } from '../src/parse.js';
import { reduceScan } from '../src/reduce.js';
import { fixtureScan } from './fixture.js';

const reduced = reduceScan(fixtureScan());
const options = { defaultLocale: 'en' };

describe('parsing a draft', () => {
  it('keeps a step whose selector exists and drops one that was invented', () => {
    const answer = JSON.stringify({
      steps: [
        { position: 1, route: '/', selector: '[data-testid="cta"]', title: { en: 'Start here', ar: 'ابدأ من هنا' }, description: { en: 'The first button', ar: 'أول زر' } },
        { position: 2, route: '/dashboard', selector: '#does-not-exist', title: { en: 'Imaginary', ar: 'خيالي' }, description: { en: 'Invented', ar: 'مُختلق' } },
      ],
    });
    const draft = parseDraft(answer, reduced, 'CUSTOMER', options);
    expect(draft.steps).toHaveLength(1);
    expect(draft.steps[0]!.selector).toBe('[data-testid="cta"]');
    expect(draft.dropped).toEqual([{ position: 2, selector: '#does-not-exist', reason: 'DROPPED_SELECTOR' }]);
  });

  it('fails cleanly when the answer is not JSON', () => {
    expect(() => parseDraft('Sure! Here is your tour:', reduced, 'CUSTOMER', options)).toThrow(GenerationError);
    try {
      parseDraft('not json at all', reduced, 'CUSTOMER', options);
    } catch (error) {
      expect((error as GenerationError).code).toBe('INVALID_JSON');
    }
  });

  it('fails cleanly when the JSON has no steps array', () => {
    try {
      parseDraft('{"tour":"nope"}', reduced, 'CUSTOMER', options);
      throw new Error('should have thrown');
    } catch (error) {
      expect((error as GenerationError).code).toBe('NO_STEPS');
    }
  });

  it('drops a step on a route the scan never visited', () => {
    const answer = JSON.stringify({
      steps: [{ position: 1, route: '/admin', selector: '[data-testid="cta"]', title: { en: 'Admin' }, description: {} }],
    });
    const draft = parseDraft(answer, reduced, 'CUSTOMER', options);
    expect(draft.steps).toHaveLength(0);
    expect(draft.dropped[0]!.reason).toBe('DROPPED_ROUTE');
  });

  it('drops a step with no title in the default locale', () => {
    const answer = JSON.stringify({ steps: [{ position: 1, route: '/', selector: '#email', title: { ar: 'بريد' }, description: {} }] });
    const draft = parseDraft(answer, reduced, 'CUSTOMER', options);
    expect(draft.steps).toHaveLength(0);
    expect(draft.dropped[0]!.reason).toBe('MISSING_TITLE');
  });

  it('records the steps that came back without Arabic instead of inventing it', () => {
    const answer = JSON.stringify({
      steps: [
        { position: 1, route: '/', selector: '#email', title: { en: 'Your email' }, description: { en: 'Type it here' } },
        { position: 2, route: '/dashboard', selector: '[data-testid="stats"]', title: { en: 'Numbers', ar: 'الأرقام' }, description: {} },
      ],
    });
    const draft = parseDraft(answer, reduced, 'CUSTOMER', options);
    expect(draft.missingArabic).toEqual([1]);
    expect(draft.steps[1]!.title.ar).toBe('الأرقام');
  });

  it('never returns more steps than the kind allows', () => {
    const steps = Array.from({ length: 9 }, () => ({ route: '/', selector: '#email', title: { en: 'Step' }, description: {} }));
    const draft = parseDraft(JSON.stringify({ steps }), reduced, 'EXECUTIVE', options);
    expect(draft.steps).toHaveLength(5);
    expect(draft.dropped.filter((drop) => drop.reason === 'OVER_BUDGET')).toHaveLength(4);
  });
});
