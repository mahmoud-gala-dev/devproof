import { pickLocale, type PlayerStep } from '@devproof/tour-core/player';

/** The slice of an audio element the narrator uses, so a test can supply its own. */
export interface AudioLike {
  src: string;
  currentTime: number;
  muted: boolean;
  playbackRate: number;
  play(): Promise<void> | void;
  pause(): void;
  addEventListener?(type: 'error', listener: () => void): void;
}

export interface NarratorOptions {
  createAudio: () => AudioLike;
  /** Called once per clip that cannot play, so a missing file is not silent. */
  onWarning?: (message: string) => void;
}

export interface Narrator {
  /** Start the clip for this step. Never throws and never blocks advancing. */
  play(step: PlayerStep | null, locale?: string, defaultLocale?: string): void;
  pause(): void;
  resume(): void;
  stop(): void;
  setMuted(muted: boolean): void;
  muted(): boolean;
  setSpeed(speed: number): void;
  speed(): number;
}

/**
 * Narration is a layer on top of the tour, never a condition of it: a clip that
 * cannot load produces one warning and the tour moves on exactly as if the step
 * had no audio. Mute lasts for the session; speed applies to the clip playing now.
 */
export function createNarrator(options: NarratorOptions): Narrator {
  let audio: AudioLike | null = null;
  let muted = false;
  let speed = 1;
  const warned = new Set<string>();

  function warn(message: string): void {
    if (warned.has(message)) return;
    warned.add(message);
    options.onWarning?.(message);
  }

  function urlFor(step: PlayerStep | null, locale?: string, defaultLocale?: string): string | null {
    if (!step?.narration || step.narration.length === 0) return null;
    const map = Object.fromEntries(step.narration.map((clip) => [clip.locale, clip.url]));
    const chosen = pickLocale(map, locale ?? '', defaultLocale ?? Object.keys(map)[0] ?? '');
    return chosen.length > 0 ? chosen : null;
  }

  return {
    play(step, locale, defaultLocale) {
      if (muted) return;
      const url = urlFor(step, locale, defaultLocale);
      if (!url) return;
      try {
        audio = audio ?? options.createAudio();
        audio.src = url;
        audio.muted = muted;
        audio.playbackRate = speed;
        audio.addEventListener?.('error', () => warn(`Narration could not load: ${url}`));
        const started = audio.play();
        if (started && typeof (started as Promise<void>).catch === 'function') {
          void (started as Promise<void>).catch((error: unknown) =>
            warn(`Narration could not play: ${error instanceof Error ? error.message : String(error)}`),
          );
        }
      } catch (error) {
        warn(`Narration could not start: ${error instanceof Error ? error.message : String(error)}`);
      }
    },
    pause() {
      audio?.pause();
    },
    resume() {
      if (muted || !audio) return;
      void Promise.resolve(audio.play()).catch(() => undefined);
    },
    stop() {
      audio?.pause();
      if (audio) audio.currentTime = 0;
    },
    setMuted(next) {
      muted = next;
      if (audio) {
        audio.muted = next;
        if (next) audio.pause();
      }
    },
    muted: () => muted,
    setSpeed(next) {
      speed = next;
      if (audio) audio.playbackRate = next;
    },
    speed: () => speed,
  };
}
