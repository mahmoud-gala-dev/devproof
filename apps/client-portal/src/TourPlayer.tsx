import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Lang, PortalTourConfig } from './types';

const COPY = {
  en: { step: 'Step', of: 'of', next: 'Next', back: 'Back', finish: 'Finish', close: 'Close', done: 'You finished this tour.' },
  ar: { step: 'خطوة', of: 'من', next: 'التالي', back: 'السابق', finish: 'إنهاء', close: 'إغلاق', done: 'خلصت التور ده.' },
} as const;

/**
 * The tour runs full-page inside the portal, not as an iframe of the customer's
 * application: the client is reading a demonstration, and the page says so. Every
 * step view and the finish are reported to the portal, which is what the team's
 * analytics count.
 */
export function TourPlayer({ token, tour, lang, onClose }: { token: string; tour: PortalTourConfig; lang: Lang; onClose: () => void }): JSX.Element {
  const copy = COPY[lang];
  const [index, setIndex] = useState(0);
  const [finished, setFinished] = useState(false);
  const sessionId = useMemo(() => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `s-${Date.now()}`), []);
  const started = useRef(false);
  const step = tour.steps[index];

  const send = useCallback(
    async (events: Array<{ type: string; stepId: string | null; stepIndex: number }>) => {
      await fetch(`/api/portal/${token}/tour-sessions/events`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          events: events.map((event) => ({ ...event, at: Date.now() })),
        }),
      }).catch(() => undefined);
    },
    [sessionId, token],
  );

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      await fetch(`/api/portal/${token}/tours/${tour.tourId}/sessions`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ clientSessionId: sessionId, locale: lang, deviceClass: 'desktop' }),
      }).catch(() => undefined);
      await send([{ type: 'START', stepId: null, stepIndex: 0 }, { type: 'STEP_VIEW', stepId: step?.id ?? null, stepIndex: 0 }]);
    })();
  }, [lang, send, sessionId, step?.id, token, tour.tourId]);

  const go = async (next: number) => {
    if (next < 0) return;
    if (next >= tour.steps.length) {
      setFinished(true);
      await send([{ type: 'COMPLETE', stepId: null, stepIndex: tour.steps.length - 1 }]);
      return;
    }
    setIndex(next);
    await send([{ type: 'STEP_VIEW', stepId: tour.steps[next]?.id ?? null, stepIndex: next }]);
  };

  return (
    <div
      className="tour-overlay"
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      data-testid="portal-tour-player"
      style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(9, 12, 20, 0.96)', color: '#fff', display: 'flex', flexDirection: 'column' }}
    >
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 20px', borderBottom: '1px solid rgba(255,255,255,0.15)' }}>
        <div>
          <strong>{tour.name}</strong>
          <span style={{ marginInlineStart: 8, opacity: 0.7, fontSize: 12 }}>{tour.mode === 'RECORDED' ? (lang === 'ar' ? 'تسجيل' : 'Recording') : lang === 'ar' ? 'مباشر' : 'Live'}</span>
        </div>
        <button type="button" onClick={onClose} data-testid="portal-tour-close" style={{ background: 'transparent', color: '#fff', border: '1px solid rgba(255,255,255,0.3)', borderRadius: 6, padding: '4px 10px' }}>
          {copy.close}
        </button>
      </header>

      <main style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        {finished ? (
          <p style={{ fontSize: 20 }} data-testid="portal-tour-finished">
            {copy.done}
          </p>
        ) : (
          <div style={{ maxWidth: 560, textAlign: 'center' }}>
            <p style={{ opacity: 0.7, fontSize: 13, marginBottom: 8 }}>
              {copy.step} {index + 1} {copy.of} {tour.steps.length}
            </p>
            <h2 style={{ fontSize: 24, marginBottom: 12 }}>{step?.title[lang] ?? step?.title.en ?? ''}</h2>
            <p style={{ opacity: 0.85 }}>{step?.description?.[lang] ?? step?.description?.en ?? ''}</p>
          </div>
        )}
      </main>

      <footer style={{ display: 'flex', gap: 8, justifyContent: 'center', padding: 20, borderTop: '1px solid rgba(255,255,255,0.15)' }}>
        <button type="button" onClick={() => void go(index - 1)} disabled={index === 0} data-testid="portal-tour-back" style={{ padding: '8px 16px', borderRadius: 6 }}>
          {copy.back}
        </button>
        <button type="button" onClick={() => void go(index + 1)} data-testid="portal-tour-next" style={{ padding: '8px 16px', borderRadius: 6 }}>
          {index + 1 >= tour.steps.length ? copy.finish : copy.next}
        </button>
      </footer>
    </div>
  );
}
