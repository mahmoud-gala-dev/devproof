import type { PlayerStep, TourPlayerConfig } from '@devproof/tour-core/player';
import type { TourEventType } from '@devproof/shared-types';

export type PlayerStatus = 'idle' | 'running' | 'paused' | 'finished';

export interface PlayerEvent {
  type: TourEventType;
  stepIndex: number;
  stepId: string | null;
  at: number;
}

export type InteractionResult = 'satisfied' | 'timeout' | 'unsupported';

/**
 * What the controller needs from whatever is drawing the tour. Driver.js is one
 * implementation; a test or the SDK can supply another. Keeping this small is
 * what makes the player testable without a browser.
 */
export interface PlayerHost {
  show(step: PlayerStep, index: number, total: number): void | Promise<void>;
  hide(): void | Promise<void>;
  destroy(): void;
  waitForInteraction?(step: PlayerStep, timeoutMs: number): Promise<InteractionResult>;
}

export interface ControllerOptions {
  host: PlayerHost;
  locale?: string;
  defaultLocale?: string;
  onEvent?: (event: PlayerEvent) => void;
  /** How long an action step waits for its interaction before offering to move on. */
  interactionTimeoutMs?: number;
}

export interface PlayerState {
  status: PlayerStatus;
  index: number;
  total: number;
  awaitingAction: boolean;
}

export interface TourController {
  start(): Promise<void>;
  next(): Promise<void>;
  previous(): Promise<void>;
  skip(): Promise<void>;
  restart(): Promise<void>;
  pause(): void;
  resume(): Promise<void>;
  stop(): Promise<void>;
  state(): PlayerState;
  current(): PlayerStep | null;
  subscribe(listener: (state: PlayerState) => void): () => void;
}

/**
 * The tour's behaviour, with no DOM and no framework: which step is current,
 * when an action step has been satisfied, what event to report, and what happens
 * when the user skips, restarts or closes.
 *
 * An ACTION step does not advance until its interaction happens. If the host
 * cannot observe the interaction, or the wait times out, the controller reports
 * INTERACTION_FAILED and stays on the step; the next press then moves on, so a
 * client is never trapped by a step that cannot detect them.
 */
export function createTourController(tour: TourPlayerConfig, options: ControllerOptions): TourController {
  const steps = [...tour.steps].sort((a, b) => a.position - b.position);
  const listeners = new Set<(state: PlayerState) => void>();
  const interactionTimeoutMs = options.interactionTimeoutMs ?? 20_000;

  let index = -1;
  let status: PlayerStatus = 'idle';
  let awaitingAction = false;
  /** Set when an action step's wait timed out, so the next press moves on instead of waiting again. */
  let actionFailed = false;
  let busy = false;
  let stopped = false;
  let seen = 0;

  const snapshot = (): PlayerState => ({ status, index, total: steps.length, awaitingAction });

  function emit(type: TourEventType, step: PlayerStep | null): void {
    options.onEvent?.({ type, stepIndex: step ? step.position - 1 : index, stepId: step?.id ?? null, at: Date.now() });
  }

  function notify(): void {
    const state = snapshot();
    for (const listener of listeners) listener(state);
  }

  function setStatus(next: PlayerStatus): void {
    status = next;
    notify();
  }

  async function render(position: number): Promise<void> {
    const step = steps[position];
    if (!step) return;
    actionFailed = false;
    await options.host.show(step, position, steps.length);
    emit('STEP_VIEW', step);
    notify();
  }

  async function advance(): Promise<void> {
    const step = steps[index] ?? null;
    if (step) emit('STEP_COMPLETE', step);
    if (index >= steps.length - 1) {
      await finish();
      return;
    }
    index += 1;
    await render(index);
  }

  async function finish(): Promise<void> {
    const last = steps[index] ?? null;
    await options.host.hide();
    setStatus('finished');
    emit('COMPLETE', last);
  }

  return {
    async start() {
      if (stopped || steps.length === 0) return;
      index = 0;
      seen = 1;
      setStatus('running');
      emit('START', steps[0] ?? null);
      await render(0);
    },

    async next() {
      if (busy || status !== 'running') return;
      const step = steps[index];
      if (!step) return;

      if (step.kind === 'ACTION' && !awaitingAction && !actionFailed) {
        busy = true;
        awaitingAction = true;
        notify();
        let result: InteractionResult = 'unsupported';
        try {
          result = options.host.waitForInteraction
            ? await options.host.waitForInteraction(step, interactionTimeoutMs)
            : 'unsupported';
        } finally {
          awaitingAction = false;
          busy = false;
          notify();
        }
        if (result === 'satisfied') {
          await advance();
          seen += 1;
          return;
        }
        if (result === 'timeout') {
          actionFailed = true;
          emit('INTERACTION_FAILED', step);
          return;
        }
        await advance();
        seen += 1;
        return;
      }

      await advance();
      seen += 1;
    },

    async previous() {
      if (busy || status !== 'running' || index <= 0) return;
      const step = steps[index] ?? null;
      if (step) emit('STEP_ABANDON', step);
      index -= 1;
      await render(index);
    },

    async skip() {
      if (status === 'finished') return;
      const step = steps[index] ?? null;
      if (step) emit('SKIP', step);
      await options.host.hide();
      setStatus('finished');
    },

    async restart() {
      if (steps.length === 0) return;
      stopped = false;
      await options.host.hide();
      index = 0;
      seen = 1;
      setStatus('running');
      emit('START', steps[0] ?? null);
      await render(0);
    },

    pause() {
      if (status !== 'running') return;
      setStatus('paused');
    },

    async resume() {
      if (status !== 'paused') return;
      setStatus('running');
    },

    async stop() {
      if (status === 'finished') return;
      const step = steps[index] ?? null;
      if (step && status === 'running') emit('STEP_ABANDON', step);
      stopped = true;
      await options.host.hide();
      options.host.destroy();
      setStatus('finished');
    },

    state() {
      return snapshot();
    },

    current() {
      return steps[index] ?? null;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export type { PlayerStep, TourPlayerConfig };
export type TourControllerSummary = { stepsSeen: number };
