import { useEffect, useRef, useState } from 'react';
import { pickLocale, type TourPlayerConfig } from '@devproof/tour-core/player';
import { createTourController, type PlayerEvent, type PlayerState, type TourController } from './controller.js';
import { createDriverHost } from './driver-host.js';
import 'driver.js/dist/driver.css';

export interface TourPlayerProps {
  tour: TourPlayerConfig;
  locale?: string;
  autoStart?: boolean;
  interactionTimeoutMs?: number;
  onEvent?: (event: PlayerEvent) => void;
  onFinish?: (summary: { completed: boolean; stepsSeen: number }) => void;
  className?: string;
}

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
  className,
}: TourPlayerProps): JSX.Element {
  const [state, setState] = useState<PlayerState>({ status: 'idle', index: -1, total: tour.steps.length, awaitingAction: false });
  const [announcement, setAnnouncement] = useState('');
  const controllerRef = useRef<TourController | null>(null);
  const seenRef = useRef(0);

  useEffect(() => {
    const activeLocale = locale ?? tour.defaultLocale;
    const host = createDriverHost({
      locale: activeLocale,
      defaultLocale: tour.defaultLocale,
      onNext: () => void controllerRef.current?.next(),
      onPrevious: () => void controllerRef.current?.previous(),
      onSkip: () => void controllerRef.current?.skip(),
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
        }
        if (event.type === 'INTERACTION_FAILED') {
          setAnnouncement(activeLocale === 'ar' ? 'لم نلاحظ الخطوة المتوقعة بعد.' : 'We did not see the expected step yet.');
        }
        if (event.type === 'COMPLETE') onFinish?.({ completed: true, stepsSeen: seenRef.current });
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

    if (autoStart) void controller.start();

    return () => {
      document.removeEventListener('keydown', onKeyDown);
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
    </div>
  );
}
