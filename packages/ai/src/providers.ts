import { AiError, type ChatMessage, type ChatResult, type FetchLike, type ProviderConfig } from './types.js';
import { redactSecrets } from './redact.js';

export const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';
export const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

/**
 * Map a provider response onto one distinct outcome. The body is inspected only to
 * tell an unknown model apart from a malformed request; it is redacted before it
 * is ever put in a message.
 */
export function classifyFailure(status: number, body: string): AiError {
  const text = redactSecrets(body).slice(0, 400);
  if (status === 401 || status === 403) return new AiError('INVALID_KEY', `The provider rejected the API key (HTTP ${status})`, status);
  if (status === 429) return new AiError('RATE_LIMITED', 'The provider rate-limited this request (HTTP 429)', status);
  if (status === 404) {
    return /model/i.test(body)
      ? new AiError('UNKNOWN_MODEL', 'The provider does not know this model (HTTP 404)', status)
      : new AiError('PROVIDER_ERROR', `The provider endpoint was not found (HTTP 404): ${text}`, status);
  }
  if (status === 400) {
    if (/api[_ ]?key|api key|credential/i.test(body)) return new AiError('INVALID_KEY', 'The provider rejected the API key (HTTP 400)', status);
    if (/model/i.test(body)) return new AiError('UNKNOWN_MODEL', 'The provider does not know this model (HTTP 400)', status);
    return new AiError('PROVIDER_ERROR', `The provider rejected the request (HTTP 400): ${text}`, status);
  }
  if (status >= 500) return new AiError('PROVIDER_ERROR', `The provider failed (HTTP ${status})`, status);
  return new AiError('PROVIDER_ERROR', `Unexpected provider response (HTTP ${status}): ${text}`, status);
}

function networkOutcome(error: unknown): AiError {
  if (error instanceof AiError) return error;
  const name = error instanceof Error ? error.name : '';
  if (name === 'AbortError') return new AiError('TIMEOUT', 'The provider did not answer before the timeout');
  const message = error instanceof Error ? error.message : String(error);
  return new AiError('NETWORK_FAILURE', `The provider could not be reached: ${redactSecrets(message)}`);
}

interface CallOptions {
  fetch: FetchLike;
  timeoutMs: number;
}

async function postJson(url: string, headers: Record<string, string>, body: unknown, options: CallOptions): Promise<{ status: number; text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1000, options.timeoutMs));
  const started = Date.now();
  try {
    const response = await options.fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await response.text();
    if (!response.ok) throw classifyFailure(response.status, text);
    void started;
    return { status: response.status, text };
  } catch (error) {
    throw networkOutcome(error);
  } finally {
    clearTimeout(timer);
  }
}

function parseJson(text: string, provider: string): Record<string, unknown> {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new AiError('PROVIDER_ERROR', `The ${provider} response was not JSON: ${redactSecrets(text).slice(0, 200)}`);
  }
}

/** OpenAI-compatible chat completions: works for OpenAI, Azure-style gateways and local servers. */
export async function callOpenAiCompatible(
  config: ProviderConfig,
  messages: ChatMessage[],
  options: CallOptions & { maxTokens?: number; temperature?: number },
): Promise<ChatResult> {
  const base = (config.baseUrl || DEFAULT_OPENAI_BASE_URL).replace(/\/$/, '');
  const started = Date.now();
  const { text } = await postJson(
    `${base}/chat/completions`,
    { authorization: `Bearer ${config.apiKey}` },
    {
      model: config.model,
      messages: messages.map((message) => ({ role: message.role, content: message.content })),
      temperature: options.temperature ?? 0.2,
      max_tokens: options.maxTokens ?? 800,
    },
    { fetch: options.fetch, timeoutMs: config.timeoutMs },
  );
  const body = parseJson(text, 'OpenAI-compatible');
  const choices = body.choices as Array<{ message?: { content?: string } }> | undefined;
  const content = choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new AiError('PROVIDER_ERROR', 'The provider returned no message content');
  const usage = (body.usage ?? {}) as { prompt_tokens?: number; completion_tokens?: number };
  return {
    text: content,
    usage: { inputTokens: usage.prompt_tokens ?? 0, outputTokens: usage.completion_tokens ?? 0 },
    latencyMs: Date.now() - started,
  };
}

/** Gemini generateContent. */
export async function callGemini(
  config: ProviderConfig,
  messages: ChatMessage[],
  options: CallOptions & { maxTokens?: number; temperature?: number },
): Promise<ChatResult> {
  const base = (config.baseUrl || DEFAULT_GEMINI_BASE_URL).replace(/\/$/, '');
  const started = Date.now();
  const system = messages.filter((message) => message.role === 'system').map((message) => message.content).join('\n\n');
  const userText = messages.filter((message) => message.role === 'user').map((message) => message.content).join('\n\n');
  const { text } = await postJson(
    `${base}/models/${encodeURIComponent(config.model)}:generateContent`,
    { 'x-goog-api-key': config.apiKey },
    {
      contents: [{ role: 'user', parts: [{ text: userText }] }],
      ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
      generationConfig: { temperature: options.temperature ?? 0.2, maxOutputTokens: options.maxTokens ?? 800 },
    },
    { fetch: options.fetch, timeoutMs: config.timeoutMs },
  );
  const body = parseJson(text, 'Gemini');
  const candidates = body.candidates as Array<{ content?: { parts?: Array<{ text?: string }> } }> | undefined;
  const content = candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('') ?? '';
  if (!content) throw new AiError('PROVIDER_ERROR', 'The provider returned no message content');
  const usage = (body.usageMetadata ?? {}) as { promptTokenCount?: number; candidatesTokenCount?: number };
  return {
    text: content,
    usage: { inputTokens: usage.promptTokenCount ?? 0, outputTokens: usage.candidatesTokenCount ?? 0 },
    latencyMs: Date.now() - started,
  };
}

export function callProvider(
  config: ProviderConfig,
  messages: ChatMessage[],
  options: CallOptions & { maxTokens?: number; temperature?: number },
): Promise<ChatResult> {
  return config.provider === 'gemini' ? callGemini(config, messages, options) : callOpenAiCompatible(config, messages, options);
}
