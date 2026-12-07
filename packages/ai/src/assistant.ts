import { callProvider } from './providers.js';
import { SYSTEM_PROMPT, detectInjection, parseSections, verifyFacts, wrapUntrusted, type AnswerSections, type FactCheck, type InjectionSignal } from './prompts.js';
import { costUsd } from './pricing.js';
import type { AiOperation, AiProviderName, AiUsage, FetchLike, ProviderConfig } from './types.js';

export interface AssistantAnswer {
  operation: AiOperation;
  provider: AiProviderName;
  model: string;
  text: string;
  sections: AnswerSections;
  factCheck: FactCheck;
  injectionSignals: InjectionSignal[];
  usage: AiUsage;
  latencyMs: number;
  /** Null when the model has no published price here: never estimated. */
  costUsd: number | null;
}

const INSTRUCTIONS: Record<AiOperation, string> = {
  GENERATE_TEXT: 'Write the text the user asked for, using only the provided data.',
  ANALYZE_PROJECT: 'Explain this project architecture for a developer who has never seen it: the shape of the app, its main parts and how they fit.',
  EXPLAIN_FAILURE: 'Explain why these test results failed and what would most likely fix each failure. Quote the evidence you used.',
  GENERATE_DOCUMENTATION: 'Draft developer documentation for this project: setup, structure, the main flows and the things a new developer must know.',
  CLIENT_SUMMARY: 'Write a short client-facing summary of this delivery: what was built, what was verified, and what the client should do next. Plain language, no internal jargon.',
  GENERATE_PRESENTATION: 'Prepare a presentation outline for this delivery: one line per slide, in delivery order.',
  SUGGEST_IMPROVEMENTS: 'Suggest concrete improvements, ordered by value, based only on the evidence provided.',
  RELEASE_SUMMARY: 'Write release notes: what changed, what was tested, what is known to be unfinished.',
  GENERATE_TOUR: 'Write a product tour from the scan evidence: one step per screen or control, copying the selector exactly as given.',
};

export class AiAssistant {
  constructor(
    private readonly config: ProviderConfig,
    private readonly deps: { fetch: FetchLike },
  ) {}

  async run(operation: AiOperation, input: { data: string; label?: string; extraInstruction?: string }): Promise<AssistantAnswer> {
    const label = input.label ?? 'project data';
    const instruction = [INSTRUCTIONS[operation], input.extraInstruction].filter(Boolean).join('\n');
    const user = `${instruction}\n\n${wrapUntrusted(label, input.data)}`;
    const started = Date.now();
    const result = await callProvider(
      this.config,
      [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: user },
      ],
      { fetch: this.deps.fetch, timeoutMs: this.config.timeoutMs, maxTokens: 900 },
    );
    const sections = parseSections(result.text);
    const factCheck = verifyFacts(sections.facts, input.data);
    return {
      operation,
      provider: this.config.provider,
      model: this.config.model,
      text: result.text,
      sections,
      factCheck,
      injectionSignals: detectInjection(input.data),
      usage: result.usage,
      latencyMs: result.latencyMs || Date.now() - started,
      costUsd: costUsd(this.config.provider, this.config.model, result.usage),
    };
  }

  analyzeProject(data: string, label?: string) {
    return this.run('ANALYZE_PROJECT', { data, label });
  }
  explainFailure(data: string, label?: string) {
    return this.run('EXPLAIN_FAILURE', { data, label });
  }
  generateDocumentation(data: string, label?: string) {
    return this.run('GENERATE_DOCUMENTATION', { data, label });
  }
  generateClientSummary(data: string, label?: string) {
    return this.run('CLIENT_SUMMARY', { data, label });
  }
  generatePresentation(data: string, label?: string) {
    return this.run('GENERATE_PRESENTATION', { data, label });
  }
  suggestImprovements(data: string, label?: string) {
    return this.run('SUGGEST_IMPROVEMENTS', { data, label });
  }
  releaseSummary(data: string, label?: string) {
    return this.run('RELEASE_SUMMARY', { data, label });
  }
  generateText(instruction: string, data: string, label?: string) {
    return this.run('GENERATE_TEXT', { data, label, extraInstruction: instruction });
  }
}
