import { describe, expect, it } from 'vitest';
import type { PlayerStep, TourPlayerConfig } from '@devproof/tour-core';
import { createTourController, type InteractionResult, type PlayerEvent, type PlayerHost } from '../src/controller.js';

function step(overrides: Partial<PlayerStep> = {}): PlayerStep {
  return {
    id: `step-${overrides.position ?? 1}`,
    position: 1,
    kind: 'EXPLAIN',
    route: '/',
    selector: { primary: '#hero', fallbacks: [] },
    targetLabel: null,
    title: { en: 'Welcome' },
    description: { en: 'The home page' },
    tooltipPosition: 'auto',
    spotlight: {},
    durationMs: 0,
    expectedAction: null,
    ...overrides,
  };
}

function config(steps: PlayerStep[]): TourPlayerConfig {
  return { id: 'tour-1', key: 'tour', name: 'Tour', defaultLocale: 'en', steps };
}

interface FakeHost extends PlayerHost {
  shown: number[];
  hidden: number;
  destroyed: number;
  waited: number;
}

function fakeHost(result: InteractionResult = 'satisfied'): FakeHost {
  const host: FakeHost = {
    shown: [],
    hidden: 0,
    destroyed: 0,
    waited: 0,
    show(_step, index) {
      host.shown.push(index);
    },
    hide() {
      host.hidden += 1;
    },
    destroy() {
      host.destroyed += 1;
    },
    async waitForInteraction() {
      host.waited += 1;
      return result;
    },
  };
  return host;
}

function record(): { events: PlayerEvent[]; onEvent: (event: PlayerEvent) => void } {
  const events: PlayerEvent[] = [];
  return { events, onEvent: (event) => events.push(event) };
}

describe('tour controller', () => {
  it('starts on the first step and reports START and STEP_VIEW', async () => {
    const host = fakeHost();
    const { events, onEvent } = record();
    const controller = createTourController(config([step({ position: 1 }), step({ position: 2 })]), { host, onEvent });

    await controller.start();

    expect(host.shown).toEqual([0]);
    expect(events.map((event) => event.type)).toEqual(['START', 'STEP_VIEW']);
    expect(controller.state()).toMatchObject({ status: 'running', index: 0, total: 2 });
  });

  it('advances, reports the step complete and finishes on the last step', async () => {
    const host = fakeHost();
    const { events, onEvent } = record();
    const controller = createTourController(config([step({ position: 1 }), step({ position: 2 })]), { host, onEvent });

    await controller.start();
    await controller.next();
    expect(controller.state().index).toBe(1);
    await controller.next();

    expect(controller.state().status).toBe('finished');
    expect(host.hidden).toBe(1);
    expect(events.map((event) => event.type)).toEqual([
      'START',
      'STEP_VIEW',
      'STEP_COMPLETE',
      'STEP_VIEW',
      'STEP_COMPLETE',
      'COMPLETE',
    ]);
  });

  it('goes back one step and reports the abandon', async () => {
    const host = fakeHost();
    const { events, onEvent } = record();
    const controller = createTourController(config([step({ position: 1 }), step({ position: 2 })]), { host, onEvent });

    await controller.start();
    await controller.next();
    await controller.previous();

    expect(controller.state().index).toBe(0);
    expect(events.map((event) => event.type)).toContain('STEP_ABANDON');
  });

  it('skips to the end without claiming completion', async () => {
    const host = fakeHost();
    const { events, onEvent } = record();
    const controller = createTourController(config([step({ position: 1 }), step({ position: 2 })]), { host, onEvent });

    await controller.start();
    await controller.skip();

    expect(controller.state().status).toBe('finished');
    expect(events.map((event) => event.type)).toContain('SKIP');
    expect(events.map((event) => event.type)).not.toContain('COMPLETE');
  });

  it('restarts from the first step', async () => {
    const host = fakeHost();
    const controller = createTourController(config([step({ position: 1 }), step({ position: 2 })]), { host });

    await controller.start();
    await controller.next();
    await controller.restart();

    expect(controller.state()).toMatchObject({ status: 'running', index: 0 });
    expect(host.shown).toEqual([0, 1, 0]);
  });

  it('waits for an action step and advances only when the interaction happens', async () => {
    const host = fakeHost('satisfied');
    const controller = createTourController(
      config([step({ position: 1, kind: 'ACTION', expectedAction: { type: 'click' } }), step({ position: 2 })]),
      { host },
    );

    await controller.start();
    await controller.next();

    expect(host.waited).toBe(1);
    expect(controller.state().index).toBe(1);
  });

  it('stays on an action step when the wait times out and reports the failure', async () => {
    const host = fakeHost('timeout');
    const { events, onEvent } = record();
    const controller = createTourController(
      config([step({ position: 1, kind: 'ACTION', expectedAction: { type: 'click' } }), step({ position: 2 })]),
      { host, onEvent },
    );

    await controller.start();
    await controller.next();

    expect(controller.state().index).toBe(0);
    expect(events.map((event) => event.type)).toContain('INTERACTION_FAILED');

    // The next press moves on, so a client is never trapped by a step that cannot detect them.
    await controller.next();
    expect(controller.state().index).toBe(1);
  });

  it('moves on from an action step the host cannot observe', async () => {
    const host = fakeHost('unsupported');
    const controller = createTourController(
      config([step({ position: 1, kind: 'ACTION', expectedAction: { type: 'click' } }), step({ position: 2 })]),
      { host },
    );

    await controller.start();
    await controller.next();

    expect(controller.state().index).toBe(1);
  });

  it('does not wait on an explanation step', async () => {
    const host = fakeHost();
    const controller = createTourController(config([step({ position: 1 }), step({ position: 2 })]), { host });

    await controller.start();
    await controller.next();

    expect(host.waited).toBe(0);
  });

  it('ignores next while paused and resumes afterwards', async () => {
    const host = fakeHost();
    const controller = createTourController(config([step({ position: 1 }), step({ position: 2 })]), { host });

    await controller.start();
    controller.pause();
    await controller.next();
    expect(controller.state()).toMatchObject({ status: 'paused', index: 0 });

    await controller.resume();
    await controller.next();
    expect(controller.state().index).toBe(1);
  });

  it('notifies subscribers on every state change and stops after unsubscribe', async () => {
    const host = fakeHost();
    const controller = createTourController(config([step({ position: 1 }), step({ position: 2 })]), { host });
    const seen: number[] = [];
    const unsubscribe = controller.subscribe((state) => seen.push(state.index));

    await controller.start();
    unsubscribe();
    await controller.next();

    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((index) => index === 0)).toBe(true);
  });

  it('stops and destroys the host', async () => {
    const host = fakeHost();
    const controller = createTourController(config([step({ position: 1 })]), { host });

    await controller.start();
    await controller.stop();

    expect(host.destroyed).toBe(1);
    expect(controller.state().status).toBe('finished');
  });
});
