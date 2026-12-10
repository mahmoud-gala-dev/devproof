import { costUsd, type AiProviderName } from '@devproof/ai';
import type { Prompt } from './prompt.js';

/** Rough English/Arabic mix: four characters per token. Said out loud in the UI. */
export const CHARS_PER_TOKEN = 4;
/** One step of JSON with both locales, measured against real drafts: about 120 tokens. */
export const TOKENS_PER_STEP = 120;

export interface GenerationEstimate {
  provider: AiProviderName;
  model: string;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  costUsd: number | null;
  pricingKnown: boolean;
  /** How the number was reached, so nobody reads it as a provider quote. */
  basis: string;
}

/**
 * What this generation is expected to cost before it runs. It uses the same
 * priceFor() table the usage row is priced with, so the before and after numbers
 * cannot come from two different tables.
 */
export function estimateGeneration(prompt: Prompt, provider: AiProviderName, model: string, maxSteps: number): GenerationEstimate {
  const estimatedInputTokens = Math.ceil((prompt.system.length + prompt.user.length) / CHARS_PER_TOKEN);
  const estimatedOutputTokens = maxSteps * TOKENS_PER_STEP;
  const cost = costUsd(provider, model, { inputTokens: estimatedInputTokens, outputTokens: estimatedOutputTokens });
  return {
    provider,
    model,
    estimatedInputTokens,
    estimatedOutputTokens,
    costUsd: cost,
    pricingKnown: cost !== null,
    basis: `${CHARS_PER_TOKEN} characters per token in, ${TOKENS_PER_STEP} tokens per step out, priced with priceFor(${provider}, ${model})`,
  };
}
