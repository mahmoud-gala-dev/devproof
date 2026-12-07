import { describe, expect, it } from 'vitest';
import { AiError, callGemini, callOpenAiCompatible, classifyFailure, type FetchLike, type FetchResponseLike, type ProviderConfig } from '../src/index.js';

const config = (overrides: Partial<ProviderConfig> = {}): ProviderConfig => ({
  provider: 'openai',
  model: 'gpt-4o-mini',
  baseUrl: null,
  apiKey: 'sk-test-key-1234567890',
  timeoutMs: 5000,
  ...overrides,
});

const json = (status: number, body: unknown): FetchResponseLike => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
});

const stub = (response: FetchResponseLike | (() => Promise<never>)): FetchLike => async () => {
  if (typeof response === 'function') return response();
  return response;
};

const messages = [{ role: 'user' as const, content: 'hello' }];

describe('openai-compatible adapter', () => {
  it('reads the real response shape', async () => {
    const fetch = stub(json(200, { choices: [{ message: { content: 'OK' } }], usage: { prompt_tokens: 12, completion_tokens: 4 } }));
    const result = await callOpenAiCompatible(config(), messages, { fetch, timeoutMs: 5000 });
    expect(result.text).toBe('OK');
    expect(result.usage).toEqual({ inputTokens: 12, outputTokens: 4 });
  });

  it('calls the configured base url, so a gateway works too', async () => {
    let called = '';
    const fetch: FetchLike = async (url) => {
      called = url;
      return json(200, { choices: [{ message: { content: 'OK' } }], usage: {} });
    };
    await callOpenAiCompatible(config({ baseUrl: 'http://127.0.0.1:8080/v1' }), messages, { fetch, timeoutMs: 5000 });
    expect(called).toBe('http://127.0.0.1:8080/v1/chat/completions');
  });

  it('reports an invalid key as INVALID_KEY, not as a generic failure', async () => {
    const fetch = stub(json(401, { error: { message: 'Incorrect API key provided: sk-test-key-1234567890' } }));
    await expect(callOpenAiCompatible(config(), messages, { fetch, timeoutMs: 5000 })).rejects.toMatchObject({ outcome: 'INVALID_KEY' });
  });

  it('reports an unknown model as UNKNOWN_MODEL', async () => {
    const fetch = stub(json(404, { error: { message: 'The model `gpt-9` does not exist' } }));
    await expect(callOpenAiCompatible(config({ model: 'gpt-9' }), messages, { fetch, timeoutMs: 5000 })).rejects.toMatchObject({ outcome: 'UNKNOWN_MODEL' });
  });

  it('reports a rate limit as RATE_LIMITED', async () => {
    const fetch = stub(json(429, { error: { message: 'Rate limit reached' } }));
    await expect(callOpenAiCompatible(config(), messages, { fetch, timeoutMs: 5000 })).rejects.toMatchObject({ outcome: 'RATE_LIMITED' });
  });

  it('reports a provider failure as PROVIDER_ERROR', async () => {
    const fetch = stub(json(503, { error: { message: 'upstream unavailable' } }));
    await expect(callOpenAiCompatible(config(), messages, { fetch, timeoutMs: 5000 })).rejects.toMatchObject({ outcome: 'PROVIDER_ERROR' });
  });

  it('reports an aborted request as TIMEOUT', async () => {
    const fetch: FetchLike = async () => {
      const error = new Error('The operation was aborted');
      error.name = 'AbortError';
      throw error;
    };
    await expect(callOpenAiCompatible(config(), messages, { fetch, timeoutMs: 5000 })).rejects.toMatchObject({ outcome: 'TIMEOUT' });
  });

  it('reports an unreachable host as NETWORK_FAILURE', async () => {
    const fetch: FetchLike = async () => {
      throw new TypeError('fetch failed');
    };
    await expect(callOpenAiCompatible(config(), messages, { fetch, timeoutMs: 5000 })).rejects.toMatchObject({ outcome: 'NETWORK_FAILURE' });
  });

  it('never puts the key in the error message', async () => {
    const fetch = stub(json(401, { error: { message: 'Incorrect API key provided: sk-test-key-1234567890' } }));
    const error = await callOpenAiCompatible(config(), messages, { fetch, timeoutMs: 5000 }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AiError);
    expect((error as Error).message).not.toContain('sk-test-key-1234567890');
    // When the provider body is echoed back at all, the key inside it is redacted.
    const echoed = classifyFailure(400, 'bad request for key sk-test-key-1234567890');
    expect(echoed.message).toContain('[redacted]');
    expect(echoed.message).not.toContain('sk-test-key-1234567890');
  });
});

describe('gemini adapter', () => {
  it('reads the real response shape', async () => {
    const fetch = stub(json(200, { candidates: [{ content: { parts: [{ text: 'OK' }] } }], usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 2 } }));
    const result = await callGemini(config({ provider: 'gemini', model: 'gemini-1.5-flash' }), messages, { fetch, timeoutMs: 5000 });
    expect(result.text).toBe('OK');
    expect(result.usage).toEqual({ inputTokens: 7, outputTokens: 2 });
  });

  it('reports an invalid key from a 400 body', async () => {
    const fetch = stub(json(400, { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } }));
    await expect(callGemini(config({ provider: 'gemini' }), messages, { fetch, timeoutMs: 5000 })).rejects.toMatchObject({ outcome: 'INVALID_KEY' });
  });

  it('sends the key in a header, never in the url', async () => {
    let url = '';
    let headers: Record<string, string> = {};
    const fetch: FetchLike = async (target, init) => {
      url = target;
      headers = init.headers;
      return json(200, { candidates: [{ content: { parts: [{ text: 'OK' }] } }], usageMetadata: {} });
    };
    await callGemini(config({ provider: 'gemini', apiKey: 'AIzaTESTKEY0000000000000000' }), messages, { fetch, timeoutMs: 5000 });
    expect(url).not.toContain('AIzaTESTKEY');
    expect(headers['x-goog-api-key']).toBe('AIzaTESTKEY0000000000000000');
  });
});

describe('classifyFailure', () => {
  it('keeps every outcome distinct', () => {
    expect(classifyFailure(401, '').outcome).toBe('INVALID_KEY');
    expect(classifyFailure(403, '').outcome).toBe('INVALID_KEY');
    expect(classifyFailure(404, '{"error":{"message":"model not found"}}').outcome).toBe('UNKNOWN_MODEL');
    expect(classifyFailure(429, '').outcome).toBe('RATE_LIMITED');
    expect(classifyFailure(500, '').outcome).toBe('PROVIDER_ERROR');
    expect(classifyFailure(400, '{"error":{"message":"model does not exist"}}').outcome).toBe('UNKNOWN_MODEL');
  });
});
