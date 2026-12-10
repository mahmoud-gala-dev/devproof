import { TOUR_KIND_PROFILES } from './kinds.js';
import type { ReducedScan } from './reduce.js';

export interface PromptInput {
  kind: keyof typeof TOUR_KIND_PROFILES;
  locale: 'en' | 'ar';
  productName: string;
  scan: ReducedScan;
}

export interface Prompt {
  system: string;
  user: string;
}

/**
 * The instruction the model gets. It may only describe what is in the scan, must
 * reuse the selector it was given verbatim, and must answer in JSON; the parser
 * refuses anything else rather than repairing it into something plausible.
 */
export function buildPrompt(input: PromptInput): Prompt {
  const profile = TOUR_KIND_PROFILES[input.kind];
  const system = [
    'You write product tours. You may only describe screens, controls and headings that appear in the evidence you are given.',
    'Never invent a feature, a menu item or a route that is not in the evidence.',
    `This tour is for: ${profile.purpose}`,
    `Tone: ${profile.tone}. Depth: ${profile.depth}. At most ${profile.maxSteps} steps.`,
    'Each step must copy one selector from the evidence exactly as written.',
    'Answer with JSON only: {"steps":[{"position":1,"route":"/","selector":"<selector from evidence>","title":{"en":"...","ar":"..."},"description":{"en":"...","ar":"..."},"kind":"EXPLAIN"}]}',
    'Write both en and ar for every step. If you cannot write Arabic, omit the ar key rather than guessing.',
  ].join('\n');

  const user = [`Product: ${input.productName}`, `Primary language: ${input.locale}`, `Evidence (${input.scan.pageCount} pages):`, JSON.stringify(input.scan, null, 2)].join('\n');

  return { system, user };
}
