import type { AiService } from '@devproof/ai';
import { AiError } from '@devproof/ai';
import type { TourKind } from '@devproof/shared-types';
import { buildPrompt } from './prompt.js';
import { GenerationError, parseDraft, type ParsedDraft } from './parse.js';
import { reduceScan, type ReducedScan, type ScanEvidence } from './reduce.js';

export interface GenerateInput {
  organizationId: string;
  projectId: string | null;
  productName: string;
  kind: TourKind;
  locale: 'en' | 'ar';
  scan: ScanEvidence;
  provider?: 'openai' | 'gemini';
}

export type GenerateResult =
  | {
      status: 'DRAFTED';
      draft: ParsedDraft;
      reduced: ReducedScan;
      provider: string;
      model: string;
      usage: { inputTokens: number; outputTokens: number };
      costUsd: number | null;
      usageId: string;
    }
  | { status: 'BLOCKED'; code: 'NOT_CONFIGURED' | 'INVALID_JSON' | 'NO_STEPS'; reason: string; reduced: ReducedScan };

/**
 * Generate a tour draft from scan evidence. Nothing here writes a tour: it returns
 * what the model said after the evidence filter, and the caller decides whether to
 * open a draft version. With no provider configured the answer is BLOCKED and no
 * usage is recorded, because nothing was spent.
 */
export async function generateTourDraft(ai: AiService, input: GenerateInput): Promise<GenerateResult> {
  const reduced = reduceScan(input.scan);
  const prompt = buildPrompt({ kind: input.kind, locale: input.locale, productName: input.productName, scan: reduced });

  let answer;
  try {
    answer = await ai.run(input.organizationId, {
      operation: 'GENERATE_TOUR',
      data: prompt.user,
      instruction: prompt.system,
      projectId: input.projectId,
      provider: input.provider,
      label: `${input.kind} tour draft`,
    });
  } catch (error) {
    if (error instanceof AiError && error.outcome === 'NOT_CONFIGURED') {
      return {
        status: 'BLOCKED',
        code: 'NOT_CONFIGURED',
        reason: 'AI is switched off or has no key, so no draft was generated and nothing was charged.',
        reduced,
      };
    }
    throw error;
  }

  try {
    const draft = parseDraft(answer.text, reduced, input.kind, { defaultLocale: input.locale });
    return {
      status: 'DRAFTED',
      draft,
      reduced,
      provider: answer.provider,
      model: answer.model,
      usage: answer.usage,
      costUsd: answer.costUsd ?? null,
      usageId: answer.usageId,
    };
  } catch (error) {
    if (error instanceof GenerationError) {
      return { status: 'BLOCKED', code: error.code, reason: error.message, reduced };
    }
    throw error;
  }
}
