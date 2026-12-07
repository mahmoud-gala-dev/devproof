import type { AiProviderName, AiUsage } from './types.js';

interface Price {
  inputPerMillion: number;
  outputPerMillion: number;
}

/**
 * Published list prices, in US dollars per million tokens. A model that is not in
 * this table has no known price here, and the cost is then recorded as unavailable
 * rather than estimated.
 */
const PRICES: Record<string, Price> = {
  'openai:gpt-4o-mini': { inputPerMillion: 0.15, outputPerMillion: 0.6 },
  'openai:gpt-4o': { inputPerMillion: 2.5, outputPerMillion: 10 },
  'openai:gpt-4.1-mini': { inputPerMillion: 0.4, outputPerMillion: 1.6 },
  'gemini:gemini-1.5-flash': { inputPerMillion: 0.075, outputPerMillion: 0.3 },
  'gemini:gemini-2.0-flash': { inputPerMillion: 0.1, outputPerMillion: 0.4 },
};

export function priceFor(provider: AiProviderName, model: string): Price | null {
  return PRICES[`${provider}:${model}`] ?? null;
}

/** Returns null when the model has no known price: never a guess. */
export function costUsd(provider: AiProviderName, model: string, usage: AiUsage): number | null {
  const price = priceFor(provider, model);
  if (!price) return null;
  const cost = (usage.inputTokens / 1_000_000) * price.inputPerMillion + (usage.outputTokens / 1_000_000) * price.outputPerMillion;
  return Math.round(cost * 1_000_000) / 1_000_000;
}
