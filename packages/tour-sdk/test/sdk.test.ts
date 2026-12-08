import { describe, expect, it, vi } from 'vitest';
import { createBatcher } from '../src/batcher.js';
import { createClient } from '../src/client.js';
import { TourSdkError } from '../src/errors.js';
import type { ConfigResponse, TourSdkEvent } from '../src/types.js';

function event(index: number): TourSdkEvent {
  return { type: 'STEP_VIEW', tourId: 'tour-1', tourKey: 'onboarding', stepIndex: index, stepId: `s${index}`, at: index, sessionId: 'sess' };
}

const config: ConfigResponse = {
  tours: [
    {
      id: 'tour-1',
      key: 'onboarding',
      name: 'Onboarding',
      defaultLocale: 'en',
      mode: 'LIVE',
      stepCount: 2,
      steps: [
        { id: 's1', position: 1, kind: 'EXPLAIN', route: '/', title: { en: 'One' }, description: { en: 'One' }, selector: { primary: '#a', fallbacks: [] } },
        { id: 's2', position: 2, kind: 'EXPLAIN', route: '/', title: { en: 'Two' }, description: { en: 'Two' }, selector: { primary: '#b', fallbacks: [] } },
      ],
    },
  ],
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function clientWith(fetchImpl: typeof fetch, extra: Partial<Parameters<typeof createClient>[0]> = {}) {
  return createClient({ key: 'pk_test_123', apiBase: 'https://devproof.test', fetch: fetchImpl, sessionId: () => 'sess', ...extra });
}

describe('the SDK refuses to invent a tour', () => {
  it('throws a typed error when no key is given', () => {
    expect(() => createClient({ key: '  ', apiBase: 'https://devproof.test', fetch: vi.fn() as unknown as typeof fetch })).toThrowError(TourSdkError);
    try {
      createClient({ key: '', apiBase: 'https://devproof.test', fetch: vi.fn() as unknown as typeof fetch });
    } catch (error) {
      expect((error as TourSdkError).code).toBe('NO_KEY');
    }
  });

  it('rejects ready() with FORBIDDEN when the origin is not allowed', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ error: 'nope' }, 403)) as unknown as typeof fetch;
    const client = clientWith(fetchImpl);
    await expect(client.ready()).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
    expect(client.list()).toEqual([]);
  });

  it('rejects ready() with CONFIG when the body is not a config', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ unexpected: true })) as unknown as typeof fetch;
    await expect(clientWith(fetchImpl).ready()).rejects.toMatchObject({ code: 'CONFIG' });
  });

  it('lists the published tours after ready(), without the steps', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(config)) as unknown as typeof fetch;
    const client = clientWith(fetchImpl);
    await client.ready();
    expect(client.list()).toEqual([
      { id: 'tour-1', key: 'onboarding', name: 'Onboarding', defaultLocale: 'en', mode: 'LIVE', stepCount: 2 },
    ]);
  });

  it('rejects start() for a key that is not published', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(config)) as unknown as typeof fetch;
    const client = clientWith(fetchImpl, { render: () => undefined });
    await expect(client.start('missing')).rejects.toMatchObject({ code: 'UNKNOWN_TOUR' });
  });
});

describe('starting a tour', () => {
  it('emits START and the renderer events, and resolves with the completion summary', async () => {
    const posted: TourSdkEvent[][] = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes('/api/tour/config')) return jsonResponse(config);
      posted.push((JSON.parse(String(init?.body)) as { events: TourSdkEvent[] }).events);
      return jsonResponse({ accepted: 1 }, 202);
    }) as unknown as typeof fetch;

    const client = clientWith(fetchImpl, {
      render: (_tour, host) => {
        host.onEvent({ type: 'STEP_VIEW', stepIndex: 0, stepId: 's1' });
        host.onEvent({ type: 'STEP_VIEW', stepIndex: 1, stepId: 's2' });
        host.done({ completed: true, stepsSeen: 2 });
      },
    });
    const complete = vi.fn();
    client.on('complete', complete);

    const summary = await client.start('onboarding');
    expect(summary).toMatchObject({ tourId: 'tour-1', completed: true, stepsSeen: 2, sessionId: 'sess' });
    expect(complete).toHaveBeenCalledTimes(1);

    await client.flush();
    const types = posted.flat().map((entry) => entry.type);
    expect(types).toContain('START');
    expect(types.filter((type) => type === 'STEP_VIEW')).toHaveLength(2);
    expect(types).toContain('COMPLETE');
  });

  it('reports abandonment when the visitor closes the tour', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(config)) as unknown as typeof fetch;
    const client = clientWith(fetchImpl, {
      render: (_tour, host) => {
        host.onEvent({ type: 'STEP_VIEW', stepIndex: 0, stepId: 's1' });
        host.done({ completed: false, stepsSeen: 1 });
      },
    });
    const abandon = vi.fn();
    client.on('abandon', abandon);
    const summary = await client.start('onboarding');
    expect(summary.completed).toBe(false);
    expect(abandon).toHaveBeenCalledTimes(1);
  });

  it('does not leave the host waiting when the renderer throws', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(config)) as unknown as typeof fetch;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const client = clientWith(fetchImpl, {
      render: () => {
        throw new Error('renderer blew up');
      },
    });
    const summary = await client.start('onboarding');
    expect(summary.completed).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('finishes the tour even when the events endpoint is unreachable', async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      if (String(url).includes('/api/tour/config')) return jsonResponse(config);
      throw new Error('network down');
    }) as unknown as typeof fetch;
    const client = clientWith(fetchImpl, {
      render: (_tour, host) => host.done({ completed: true, stepsSeen: 2 }),
    });
    await expect(client.start('onboarding')).resolves.toMatchObject({ completed: true });
  });
});

describe('the event batcher', () => {
  it('sends at twenty events without waiting for the timer', async () => {
    const post = vi.fn(async () => undefined);
    const batcher = createBatcher({ post });
    for (let index = 0; index < 20; index += 1) batcher.push(event(index));
    await Promise.resolve();
    expect(post).toHaveBeenCalledTimes(1);
    expect((post.mock.calls[0] as unknown as [TourSdkEvent[]])[0]).toHaveLength(20);
    expect(batcher.pending()).toBe(0);
  });

  it('sends what is left after ten seconds', async () => {
    vi.useFakeTimers();
    try {
      const post = vi.fn(async () => undefined);
      const batcher = createBatcher({ post });
      batcher.push(event(1));
      batcher.push(event(2));
      expect(post).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(post).toHaveBeenCalledTimes(1);
      expect((post.mock.calls[0] as unknown as [TourSdkEvent[]])[0]).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('drops a batch that fails to send and never retries it', async () => {
    const post = vi.fn(async () => {
      throw new Error('403');
    });
    const onDrop = vi.fn();
    const batcher = createBatcher({ post, onDrop });
    batcher.push(event(1));
    await batcher.flush();
    await batcher.flush();
    expect(post).toHaveBeenCalledTimes(1);
    expect(onDrop).toHaveBeenCalledTimes(1);
    expect(batcher.pending()).toBe(0);
  });

  it('stops sending after close()', async () => {
    const post = vi.fn(async () => undefined);
    const batcher = createBatcher({ post });
    batcher.stop();
    batcher.push(event(1));
    await batcher.flush();
    expect(post).not.toHaveBeenCalled();
  });
});
