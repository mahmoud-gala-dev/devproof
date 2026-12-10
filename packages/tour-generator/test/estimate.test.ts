import { describe, expect, it } from 'vitest';
import { costUsd } from '@devproof/ai';
import { buildPrompt } from '../src/prompt.js';
import { estimateGeneration } from '../src/estimate.js';
import { reduceScan } from '../src/reduce.js';
import { fixtureScan } from './fixture.js';

const reduced = reduceScan(fixtureScan());
const prompt = buildPrompt({ kind: 'ADMIN', locale: 'en', productName: 'Example', scan: reduced });

describe('the cost shown before generating', () => {
  it('is the same priceFor() table the usage row is priced with', () => {
    const estimate = estimateGeneration(prompt, 'openai', 'gpt-4o-mini', 8);
    const same = costUsd('openai', 'gpt-4o-mini', {
      inputTokens: estimate.estimatedInputTokens,
      outputTokens: estimate.estimatedOutputTokens,
    });
    expect(estimate.costUsd).toBe(same);
    expect(estimate.pricingKnown).toBe(true);
    expect(estimate.costUsd).toBeGreaterThan(0);
  });

  it('reports pricing as unknown instead of guessing for a model with no price', () => {
    const estimate = estimateGeneration(prompt, 'openai', 'gpt-9-unknown', 8);
    expect(estimate.costUsd).toBeNull();
    expect(estimate.pricingKnown).toBe(false);
  });

  it('says how the number was reached', () => {
    const estimate = estimateGeneration(prompt, 'gemini', 'gemini-2.0-flash', 6);
    expect(estimate.basis).toContain('priceFor(gemini, gemini-2.0-flash)');
    expect(estimate.estimatedOutputTokens).toBe(6 * 120);
  });
});
