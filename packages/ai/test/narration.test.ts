import { describe, expect, it } from 'vitest';
import { AiError, synthesizeSpeech, type FetchLike, type FetchResponseLike, type ProviderConfig } from '../src/index.js';

const KEY = 'sk-live-abcdef1234567890';
const config: ProviderConfig = { provider: 'openai', model: 'tts-1', baseUrl: 'https://api.openai.com/v1', apiKey: KEY, timeoutMs: 5_000 };

const audio = (bytes = [1, 2, 3, 4]): FetchResponseLike => ({
  ok: true,
  status: 200,
  text: async () => '',
  arrayBuffer: async () => new Uint8Array(bytes).buffer,
});

const failure = (status: number, body: unknown): FetchResponseLike => ({
  ok: false,
  status,
  text: async () => JSON.stringify(body),
});

const deps = (response: FetchResponseLike | (() => Promise<FetchResponseLike>)) => ({
  fetch: (async () => (typeof response === 'function' ? response() : response)) as FetchLike,
});

async function outcomeOf(run: Promise<unknown>): Promise<string> {
  try {
    await run;
    return 'NO_ERROR';
  } catch (error) {
    expect(error).toBeInstanceOf(AiError);
    return (error as AiError).outcome;
  }
}

describe('speech synthesis', () => {
  it('returns the bytes, the mime type and what it spoke', async () => {
    const result = await synthesizeSpeech(config, { text: 'Welcome to the tour', voice: 'alloy' }, deps(audio()));
    expect(result.bytes.byteLength).toBe(4);
    expect(result.mimeType).toBe('audio/mpeg');
    expect(result.characters).toBe('Welcome to the tour'.length);
    expect(result.model).toBe('tts-1');
  });

  it('asks for the format, voice and speed it was given', async () => {
    let body: Record<string, unknown> = {};
    const fetch = (async (_url: string, init: { body: string }) => {
      body = JSON.parse(init.body) as Record<string, unknown>;
      return audio();
    }) as unknown as FetchLike;
    await synthesizeSpeech(config, { text: 'hi', voice: 'nova', speed: 0.75, format: 'wav' }, { fetch });
    expect(body).toMatchObject({ model: 'tts-1', input: 'hi', voice: 'nova', speed: 0.75, response_format: 'wav' });
  });

  it('maps a rejected key to INVALID_KEY and never echoes the key', async () => {
    const response = failure(401, { error: { message: `Incorrect API key provided: ${KEY}` } });
    const error = await synthesizeSpeech(config, { text: 'hi', voice: 'alloy' }, deps(response)).catch((caught: unknown) => caught);
    expect((error as AiError).outcome).toBe('INVALID_KEY');
    expect((error as Error).message).not.toContain(KEY);
  });

  it('maps the other failures to their own outcomes', async () => {
    expect(await outcomeOf(synthesizeSpeech(config, { text: 'hi', voice: 'alloy' }, deps(failure(429, {}))))).toBe('RATE_LIMITED');
    expect(await outcomeOf(synthesizeSpeech(config, { text: 'hi', voice: 'alloy' }, deps(failure(500, {}))))).toBe('PROVIDER_ERROR');
    expect(
      await outcomeOf(
        synthesizeSpeech(config, { text: 'hi', voice: 'alloy' }, deps(async () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          throw error;
        })),
      ),
    ).toBe('TIMEOUT');
  });

  it('refuses to call a provider with no key, or one it cannot speak through', async () => {
    expect(await outcomeOf(synthesizeSpeech({ ...config, apiKey: '' }, { text: 'hi', voice: 'alloy' }, deps(audio())))).toBe('NOT_CONFIGURED');
    expect(await outcomeOf(synthesizeSpeech({ ...config, provider: 'gemini' }, { text: 'hi', voice: 'alloy' }, deps(audio())))).toBe('NOT_CONFIGURED');
  });

  it('refuses to spend money on an empty script', async () => {
    expect(await outcomeOf(synthesizeSpeech(config, { text: '   ', voice: 'alloy' }, deps(audio())))).toBe('PROVIDER_ERROR');
  });

  it('treats an empty audio body as a provider error rather than storing silence', async () => {
    expect(await outcomeOf(synthesizeSpeech(config, { text: 'hi', voice: 'alloy' }, deps(audio([]))))).toBe('PROVIDER_ERROR');
  });
});
