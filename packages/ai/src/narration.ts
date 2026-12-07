import { classifyFailure, DEFAULT_OPENAI_BASE_URL } from './providers.js';
import { redactSecrets } from './redact.js';
import { AiError, type FetchLike, type ProviderConfig } from './types.js';

export type SpeechFormat = 'mp3' | 'opus' | 'wav';

export interface SpeechInput {
  text: string;
  /** A provider voice name. The caller chooses it; this module never guesses one. */
  voice: string;
  /** 0.25 to 4.0, the range the OpenAI speech endpoint accepts. */
  speed?: number;
  format?: SpeechFormat;
}

export interface SpeechResult {
  bytes: Buffer;
  mimeType: string;
  provider: string;
  model: string;
  latencyMs: number;
  /** What the provider bills speech by: characters, not tokens. */
  characters: number;
}

const MIME: Record<SpeechFormat, string> = {
  mp3: 'audio/mpeg',
  opus: 'audio/ogg',
  wav: 'audio/wav',
};

/**
 * One speech call against an OpenAI-compatible `/audio/speech` endpoint. It
 * answers with bytes, and every failure becomes the same outcome vocabulary the
 * chat adapters use, so the caller has one thing to handle and the message never
 * carries the key.
 */
export async function synthesizeSpeech(
  config: ProviderConfig,
  input: SpeechInput,
  deps: { fetch: FetchLike },
): Promise<SpeechResult> {
  const text = input.text.trim();
  if (text.length === 0) throw new AiError('PROVIDER_ERROR', 'There is no narration text to speak');
  if (!config.apiKey) throw new AiError('NOT_CONFIGURED', 'No API key is stored for this provider');
  if (config.provider !== 'openai') {
    throw new AiError('NOT_CONFIGURED', `Speech is not wired for ${config.provider} yet; only an OpenAI-compatible endpoint is supported`);
  }

  const format: SpeechFormat = input.format ?? 'mp3';
  const base = (config.baseUrl ?? DEFAULT_OPENAI_BASE_URL).replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1000, config.timeoutMs));
  const started = Date.now();

  try {
    const response = await deps.fetch(`${base}/audio/speech`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({
        model: config.model,
        input: text,
        voice: input.voice,
        speed: input.speed ?? 1,
        response_format: format,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      // The body of a failure is text; the body of a success is audio.
      const body = await response.text().catch(() => '');
      throw classifyFailure(response.status, body);
    }
    if (typeof response.arrayBuffer !== 'function') {
      throw new AiError('PROVIDER_ERROR', 'The transport returned no body for the speech response');
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.byteLength === 0) throw new AiError('PROVIDER_ERROR', 'The provider returned an empty audio file');

    return {
      bytes,
      mimeType: MIME[format],
      provider: config.provider,
      model: config.model,
      latencyMs: Date.now() - started,
      characters: text.length,
    };
  } catch (error) {
    if (error instanceof AiError) throw error;
    const name = error instanceof Error ? error.name : '';
    const message = error instanceof Error ? error.message : String(error);
    if (name === 'AbortError') throw new AiError('TIMEOUT', 'The speech request did not finish before the timeout');
    throw new AiError('NETWORK_FAILURE', `The speech endpoint could not be reached: ${redactSecrets(message)}`);
  } finally {
    clearTimeout(timer);
  }
}
