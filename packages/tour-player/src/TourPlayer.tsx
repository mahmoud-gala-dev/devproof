import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { pickLocale, type TourPlayerConfig } from '@devproof/tour-core/player';
import { createTourController, type PlayerEvent, type PlayerState, type TourController } from './controller.js';
import { createDriverHost } from './driver-host.js';
import { createNarrator, type AudioLike, type Narrator } from './narration.js';
import 'driver.js/dist/driver.css';

export interface TourPlayerProps {
  tour: TourPlayerConfig;
  locale?: string;
  autoStart?: boolean;
  interactionTimeoutMs?: number;
  onEvent?: (event: PlayerEvent) => void;
  onFinish?: (summary: { completed: boolean; stepsSeen: number }) => void;
  /** Narration controls; hidden when the tour has no audio at all. */
  showNarrationControls?: boolean;
  className?: string;
}

const speeds = [0.75, 1, 1.25];

const hidden: Record<string, string | number> = {
  position: 'absolute',
  width: 1,
  height: 1,
  margin: -1,
  padding: 0,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
};

const narrationButton: CSSProperties = {
  minWidth: 34,
  minHeight: 28,
  padding: '3px 9px',
  border: '1px solid #d1d5db',
  borderRadius: 6,
  background: '#ffffff',
  color: '#111827',
  fontSize: 12,
  lineHeight: '18px',
  cursor: 'pointer',
};

/**
 * The React face of the player. It owns the keyboard, the screen-reader
 * announcement and the progress readout; the tooltip itself is Driver.js's, and
 * the decisions are the controller's.
 */
export function TourPlayer({
  tour,
  locale,
  autoStart = true,
  interactionTimeoutMs,
  onEvent,
  onFinish,
  showNarrationControls = true,
  className,
}: TourPlayerProps): JSX.Element {
  const [state, setState] = useState<PlayerState>({ status: 'idle', index: -1, total: tour.steps.length, awaitingAction: false });
  const [announcement, setAnnouncement] = useState('');
  const controllerRef = useRef<TourController | null>(null);
  const seenRef = useRef(0);
  const narratorRef = useRef<Narrator | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [audioWarning, setAudioWarning] = useState('');
  const [narrationSlot, setNarrationSlot] = useState<HTMLElement | null>(null);
  const hasNarration = tour.steps.some((step) => (step.narration?.length ?? 0) > 0);

  useEffect(() => {
    const activeLocale = locale ?? tour.defaultLocale;
    const narrator = createNarrator({
      // A real element in the page, not a detached one: it can be inspected, and the
      // browser's own media pipeline (visibility, autoplay policy) applies to it.
      createAudio: () => audioRef.current as unknown as AudioLike,
      onWarning: (message) => setAudioWarning(message),
    });
    narratorRef.current = narrator;
    const host = createDriverHost({
      locale: activeLocale,
      defaultLocale: tour.defaultLocale,
      onNext: () => void controllerRef.current?.next(),
      onPrevious: () => void controllerRef.current?.previous(),
      onSkip: () => void controllerRef.current?.skip(),
      onNarrationSlot: (node) => setNarrationSlot(node),
    });

    const controller = createTourController(tour, {
      host,
      locale: activeLocale,
      ...(interactionTimeoutMs ? { interactionTimeoutMs } : {}),
      onEvent: (event: PlayerEvent) => {
        if (event.type === 'STEP_VIEW') {
          seenRef.current += 1;
          const step = controller.current();
          const title = step ? pickLocale(step.title, activeLocale, tour.defaultLocale) : '';
          setAnnouncement(`${step?.position ?? 1}. ${title}`);
          // Audio is a layer, not a gate: a clip that fails leaves the tour moving.
          narrator.play(step, activeLocale, tour.defaultLocale);
        }
        if (event.type === 'INTERACTION_FAILED') {
          setAnnouncement(activeLocale === 'ar' ? 'لم نلاحظ الخطوة المتوقعة بعد.' : 'We did not see the expected step yet.');
        }
        if (event.type === 'COMPLETE') {
          narrator.stop();
          onFinish?.({ completed: true, stepsSeen: seenRef.current });
        }
        if (event.type === 'SKIP') narrator.stop();
        onEvent?.(event);
      },
    });

    controllerRef.current = controller;
    const unsubscribe = controller.subscribe(setState);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        void controller.stop();
        return;
      }
      if (event.key === 'ArrowRight' || event.key === 'Enter') {
        void controller.next();
        return;
      }
      if (event.key === 'ArrowLeft') void controller.previous();
    };
    document.addEventListener('keydown', onKeyDown);

    // A hidden tab pauses the voice, and coming back resumes it where it stopped.
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') narrator.pause();
      else narrator.resume();
    };
    document.addEventListener('visibilitychange', onVisibility);

    if (autoStart) void controller.start();

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('visibilitychange', onVisibility);
      narrator.stop();
      narratorRef.current = null;
      setNarrationSlot(null);
      unsubscribe();
      void controller.stop();
      controllerRef.current = null;
    };
    // The tour identity and the language are what the player is rebuilt for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tour.id, locale]);

  return (
    <div className={className} dir={locale === 'ar' ? 'rtl' : 'ltr'} data-dp-player="" data-dp-status={state.status}>
      <div aria-live="polite" aria-atomic="true" style={hidden} data-dp-live="">
        {announcement}
      </div>
      <div style={hidden} data-dp-progress="">
        {state.index + 1} / {state.total}
      </div>
      <audio ref={audioRef} data-dp-audio="" preload="auto" style={hidden} />
      {showNarrationControls && hasNarration && narrationSlot
        ? createPortal(
            <>
              <button
                type="button"
                style={narrationButton}
                aria-pressed={muted}
                data-dp-narration-mute=""
                onClick={() => {
                  const next = !narratorRef.current?.muted();
                  narratorRef.current?.setMuted(next);
                  setMuted(next);
                  if (!next) narratorRef.current?.play(controllerRef.current?.current() ?? null, locale ?? tour.defaultLocale, tour.defaultLocale);
                }}
              >
                {muted ? '🔇' : '🔊'}
              </button>
              {speeds.map((value) => (
                <button
                  key={value}
                  type="button"
                  style={{ ...narrationButton, fontWeight: speed === value ? 700 : 400 }}
                  aria-pressed={speed === value}
                  data-dp-narration-speed={value}
                  onClick={() => {
                    narratorRef.current?.setSpeed(value);
                    setSpeed(value);
                  }}
                >
                  {value}×
                </button>
              ))}
              {audioWarning ? (
                <span style={{ ...narrationButton, border: 0, cursor: 'default', opacity: 0.75 }} data-dp-narration-warning="">
                  {audioWarning}
                </span>
              ) : null}
            </>,
            narrationSlot,
          )
        : null}
    </div>
  );
}
