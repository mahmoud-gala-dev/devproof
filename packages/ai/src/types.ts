export const AI_PROVIDERS = ['openai', 'gemini'] as const;
export type AiProviderName = (typeof AI_PROVIDERS)[number];

/**
 * The distinct results a connection test can produce. They are never collapsed
 * into one "failed": an invalid key, an unknown model, a rate limit, a timeout
 * and an unreachable network each need a different fix.
 */
export const AI_OUTCOMES = [
  'WORKING',
  'INVALID_KEY',
  'UNKNOWN_MODEL',
  'RATE_LIMITED',
  'TIMEOUT',
  'NETWORK_FAILURE',
  'PROVIDER_ERROR',
  'NOT_CONFIGURED',
] as const;
export type AiOutcome = (typeof AI_OUTCOMES)[number];

export const AI_OPERATIONS = [
  'GENERATE_TEXT',
  'ANALYZE_PROJECT',
  'EXPLAIN_FAILURE',
  'GENERATE_DOCUMENTATION',
  'CLIENT_SUMMARY',
  'GENERATE_PRESENTATION',
  'SUGGEST_IMPROVEMENTS',
  'RELEASE_SUMMARY',
  'GENERATE_TOUR',
] as const;
export type AiOperation = (typeof AI_OPERATIONS)[number];

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface ChatMessage {
  role: 'system' | 'user';
  content: string;
}

export interface ProviderConfig {
  provider: AiProviderName;
  model: string;
  baseUrl: string | null;
  apiKey: string;
  timeoutMs: number;
}

export interface ChatResult {
  text: string;
  usage: AiUsage;
  latencyMs: number;
}

/** A provider failure with its distinct outcome and a message that carries no secret. */
export class AiError extends Error {
  readonly outcome: AiOutcome;
  readonly status: number | undefined;
  constructor(outcome: AiOutcome, message: string, status?: number) {
    super(message);
    this.name = 'AiError';
    this.outcome = outcome;
    this.status = status;
  }
}

export interface FetchResponseLike {
  ok: boolean;
  status: number;
  text(): Promise<string>;
  /** Present on a real fetch response; speech needs the bytes, not the text. */
  arrayBuffer?(): Promise<ArrayBuffer>;
}

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<FetchResponseLike>;
