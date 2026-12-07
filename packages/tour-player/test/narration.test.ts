import { describe, expect, it, vi } from 'vitest';
import { createNarrator, type AudioLike } from '../src/narration.js';
import type { PlayerStep } from '@devproof/tour-core/player';

function step(id: string, narration?: Array<{ locale: string; url: string }>): PlayerStep {
  return {
    id,
    position: 1,
    kind: 'INFO',
    route: '/',
    selector: { type: 'css', value: '#a' },
    targetLabel: null,
    title: { en: 'A', ar: 'أ' },
    description: { en: 'A', ar: 'أ' },
    tooltipPosition: 'bottom',
    spotlight: {},
    durationMs: 0,
    expectedAction: null,
    ...(narration ? { narration } : {}),
  };
}

function fakeAudio(behaviour: { failPlay?: boolean; failEvent?: boolean } = {}) {
  const element: AudioLike & { listeners: Array<() => void>; plays: number; pauses: number } = {
    src: '',
    currentTime: 0,
    muted: false,
    playbackRate: 1,
    listeners: [],
    plays: 0,
    pauses: 0,
    addEventListener(_type, listener) {
      element.listeners.push(listener);
    },
    play() {
      element.plays += 1;
      if (behaviour.failEvent) {
        for (const listener of element.listeners) listener();
        return Promise.resolve();
      }
      if (behaviour.failPlay) return Promise.reject(new Error('NotAllowedError'));
      element.currentTime = 0.4;
      return Promise.resolve();
    },
    pause() {
      element.pauses += 1;
    },
  };
  return element;
}

describe('narration layer', () => {
  it('plays the clip for the active locale and applies the chosen speed', () => {
    const audio = fakeAudio();
    const narrator = createNarrator({ createAudio: () => audio });
    narrator.setSpeed(1.25);
    narrator.play(step('s1', [{ locale: 'en', url: '/en.mp3' }, { locale: 'ar', url: '/ar.mp3' }]), 'ar', 'en');
    expect(audio.src).toBe('/ar.mp3');
    expect(audio.playbackRate).toBe(1.25);
    expect(audio.plays).toBe(1);
    expect(audio.currentTime).toBeGreaterThan(0);
  });

  it('falls back to the default locale when the step has no clip in the active one', () => {
    const audio = fakeAudio();
    const narrator = createNarrator({ createAudio: () => audio });
    narrator.play(step('s1', [{ locale: 'en', url: '/en.mp3' }]), 'fr', 'en');
    expect(audio.src).toBe('/en.mp3');
  });

  it('a clip that cannot load warns once and does not throw, so the tour keeps moving', async () => {
    const audio = fakeAudio({ failPlay: true });
    const onWarning = vi.fn();
    const narrator = createNarrator({ createAudio: () => audio, onWarning });
    expect(() => narrator.play(step('s1', [{ locale: 'en', url: '/missing.mp3' }]), 'en', 'en')).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onWarning).toHaveBeenCalledTimes(1);
    expect(onWarning.mock.calls[0]?.[0]).toContain('could not play');
    // The step still has no audio for this locale, and playback is attempted once per view.
    narrator.play(step('s1', [{ locale: 'en', url: '/missing.mp3' }]), 'en', 'en');
    expect(audio.plays).toBe(2);
  });

  it('an error event on the element is reported without interrupting the player', () => {
    const audio = fakeAudio({ failEvent: true });
    const onWarning = vi.fn();
    const narrator = createNarrator({ createAudio: () => audio, onWarning });
    narrator.play(step('s1', [{ locale: 'en', url: '/broken.mp3' }]), 'en', 'en');
    expect(onWarning).toHaveBeenCalledTimes(1);
    expect(onWarning.mock.calls[0]?.[0]).toContain('could not load');
  });

  it('mute is remembered across steps and silences the clip playing now', () => {
    const audio = fakeAudio();
    const narrator = createNarrator({ createAudio: () => audio });
    narrator.play(step('s1', [{ locale: 'en', url: '/en.mp3' }]), 'en', 'en');
    narrator.setMuted(true);
    expect(narrator.muted()).toBe(true);
    expect(audio.muted).toBe(true);
    expect(audio.pauses).toBe(1);
    narrator.play(step('s2', [{ locale: 'en', url: '/two.mp3' }]), 'en', 'en');
    expect(audio.plays).toBe(1);
    narrator.setMuted(false);
    expect(narrator.muted()).toBe(false);
  });

  it('a hidden tab pauses and the next resume plays the same clip', () => {
    const audio = fakeAudio();
    const narrator = createNarrator({ createAudio: () => audio });
    narrator.play(step('s1', [{ locale: 'en', url: '/en.mp3' }]), 'en', 'en');
    narrator.pause();
    expect(audio.pauses).toBe(1);
    narrator.resume();
    expect(audio.plays).toBe(2);
  });

  it('stops the clip and rewinds it when the tour ends', () => {
    const audio = fakeAudio();
    const narrator = createNarrator({ createAudio: () => audio });
    narrator.play(step('s1', [{ locale: 'en', url: '/en.mp3' }]), 'en', 'en');
    narrator.stop();
    expect(audio.pauses).toBe(1);
    expect(audio.currentTime).toBe(0);
  });

  it('does nothing for a step with no narration', () => {
    const audio = fakeAudio();
    const narrator = createNarrator({ createAudio: () => audio });
    narrator.play(step('s1'), 'en', 'en');
    expect(audio.plays).toBe(0);
  });
});
