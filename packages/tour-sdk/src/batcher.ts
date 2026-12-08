import type { TourSdkEvent } from './types.js';

export interface BatcherOptions {
  post: (events: TourSdkEvent[]) => Promise<void>;
  size?: number;
  intervalMs?: number;
  onDrop?: (events: TourSdkEvent[], error: unknown) => void;
  setTimer?: (handler: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export interface Batcher {
  push(event: TourSdkEvent): void;
  flush(): Promise<void>;
  pending(): number;
  stop(): void;
}

/**
 * Twenty events or ten seconds, whichever comes first. A failed send drops the
 * batch: a page that keeps retrying a blocked endpoint is worse than a page that
 * loses telemetry, and the tour itself must never wait on this.
 */
export function createBatcher(options: BatcherOptions): Batcher {
  const size = options.size ?? 20;
  const intervalMs = options.intervalMs ?? 10_000;
  const setTimer = options.setTimer ?? ((handler, ms) => setTimeout(handler, ms));
  const clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  let queue: TourSdkEvent[] = [];
  let timer: unknown = null;
  let stopped = false;

  function arm(): void {
    if (timer !== null || stopped) return;
    timer = setTimer(() => {
      timer = null;
      void flush();
    }, intervalMs);
  }

  function disarm(): void {
    if (timer === null) return;
    clearTimer(timer);
    timer = null;
  }

  async function flush(): Promise<void> {
    if (queue.length === 0) return;
    const batch = queue;
    queue = [];
    disarm();
    try {
      await options.post(batch);
    } catch (error) {
      options.onDrop?.(batch, error);
    }
  }

  return {
    push(event) {
      if (stopped) return;
      queue.push(event);
      if (queue.length >= size) {
        void flush();
        return;
      }
      arm();
    },
    flush,
    pending: () => queue.length,
    stop() {
      stopped = true;
      disarm();
    },
  };
}
