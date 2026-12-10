import { createBatcher, type Batcher } from './batcher.js';
import { mountTourPlayer } from './mount.js';
import { TourSdkError } from './errors.js';
import type { ConfigResponse, InitOptions, StartSummary, TourConfig, TourSdkEvent, TourSummary } from './types.js';

export type Listener = (summary: StartSummary) => void;

export interface TourClient {
  ready(): Promise<void>;
  list(): TourSummary[];
  start(key: string): Promise<StartSummary>;
  on(event: 'complete' | 'abandon', listener: Listener): () => void;
  /** Send what is queued now. The host never has to call this; it is here for tests and unload. */
  flush(): Promise<void>;
  close(): void;
}

function randomId(): string {
  return `s_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

export function createClient(options: InitOptions): TourClient {
  if (!options.key || !options.key.trim()) {
    throw new TourSdkError('NO_KEY', 'A publishable tour key is required.');
  }
  const doFetch = options.fetch ?? (typeof fetch === 'function' ? fetch : null);
  if (!doFetch) throw new TourSdkError('CONFIG', 'No fetch implementation is available in this environment.');
  const fetchImpl: typeof fetch = doFetch;
  const apiBase = options.apiBase.replace(/\/+$/, '');
  const now = options.now ?? (() => Date.now());
  const sessionId = (options.sessionId ?? randomId)();
  const listeners = new Map<'complete' | 'abandon', Set<Listener>>([
    ['complete', new Set()],
    ['abandon', new Set()],
  ]);

  let tours: TourConfig[] | null = null;
  let loading: Promise<void> | null = null;
  let batcher: Batcher | null = null;
  let warned = false;

  function warnOnce(message: string): void {
    if (warned) return;
    warned = true;
    // One line, once: a host page's console is not our log file.
    console.warn(`[devproof-tours] ${message}`);
  }

  function events(): Batcher {
    batcher = batcher ?? createBatcher({
      post: async (batch) => {
        const response = await fetchImpl(`${apiBase}/api/tour/events`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-devproof-key': options.key },
          body: JSON.stringify({ events: batch }),
          keepalive: true,
        });
        if (!response.ok) throw new TourSdkError('NETWORK', `Events were refused with ${response.status}.`, response.status);
      },
      onDrop: (batch, error) => warnOnce(`dropped ${batch.length} events: ${error instanceof Error ? error.message : String(error)}`),
    });
    return batcher;
  }

  function emit(type: string, tour: TourConfig, stepIndex: number, stepId: string | null): void {
    const event: TourSdkEvent = { type, tourId: tour.id, tourKey: tour.key, stepIndex, stepId, at: now(), sessionId };
    events().push(event);
  }

  async function load(): Promise<void> {
    const response = await fetchImpl(`${apiBase}/api/tour/config?key=${encodeURIComponent(options.key)}`, {
      method: 'GET',
      headers: { 'x-devproof-key': options.key },
      credentials: 'omit',
    });
    if (response.status === 403) {
      throw new TourSdkError('FORBIDDEN', 'This key is not allowed on this origin.', 403);
    }
    if (!response.ok) {
      throw new TourSdkError('CONFIG', `The tour config could not be read (${response.status}).`, response.status);
    }
    const body = (await response.json()) as ConfigResponse;
    if (!body || !Array.isArray(body.tours)) throw new TourSdkError('CONFIG', 'The tour config was not in the expected shape.');
    tours = body.tours;
  }

  return {
    ready() {
      loading = loading ?? load();
      return loading;
    },

    list() {
      return (tours ?? []).map((tour) => ({
        id: tour.id,
        key: tour.key,
        name: tour.name,
        defaultLocale: tour.defaultLocale,
        mode: tour.mode,
        stepCount: tour.steps.length,
      }));
    },

    async start(key) {
      await this.ready();
      const tour = (tours ?? []).find((entry) => entry.key === key);
      if (!tour) throw new TourSdkError('UNKNOWN_TOUR', `No published tour has the key ${key}.`);
      // The default renderer is the product's own player; a host with its own passes `render`.
      const render =
        options.render ??
        (typeof document === 'undefined'
          ? null
          : (config: TourConfig, host: Parameters<NonNullable<InitOptions['render']>>[1]) => {
              mountTourPlayer(config, host);
            });
      if (!render) throw new TourSdkError('CONFIG', 'No renderer is configured and there is no document to draw into.');

      let stepsSeen = 0;
      let settled = false;
      const finish = (completed: boolean): StartSummary => {
        settled = true;
        const summary: StartSummary = { tourId: tour.id, completed, stepsSeen, sessionId };
        for (const listener of listeners.get(completed ? 'complete' : 'abandon') ?? []) listener(summary);
        return summary;
      };

      emit('START', tour, 0, tour.steps[0]?.id ?? null);
      const result = await new Promise<StartSummary>((resolve) => {
        void (async () =>
          render(tour, {
            onEvent: (event) => {
              // START is the SDK's, and the end is reported through done(): forwarding
              // the renderer's copies too would double every run in the analytics.
              if (event.type === 'START' || event.type === 'COMPLETE' || event.type === 'SKIP') return;
              if (event.type === 'STEP_VIEW') stepsSeen += 1;
              emit(event.type, tour, event.stepIndex, event.stepId);
            },
            done: ({ completed, stepsSeen: seen }) => {
              if (settled) return;
              stepsSeen = seen;
              emit(completed ? 'COMPLETE' : 'SKIP', tour, tour.steps.length - 1, null);
              resolve(finish(completed));
            },
          }))().catch((error: unknown) => {
          // A renderer that throws must not leave the host waiting forever.
          warnOnce(`renderer failed: ${error instanceof Error ? error.message : String(error)}`);
          if (!settled) resolve(finish(false));
        });
      });
      void batcher?.flush();
      return result;
    },

    on(event, listener) {
      const set = listeners.get(event);
      set?.add(listener);
      return () => set?.delete(listener);
    },

    async flush() {
      await batcher?.flush();
    },

    close() {
      batcher?.stop();
    },
  };
}
