import { useCallback, useEffect, useMemo, useState } from 'react';
import { PortalView } from './PortalView';
import { TourPlayer } from './TourPlayer';
import type { Lang, PortalPayload, PortalTour, PortalTourConfig } from './types';

const GATE = {
  en: {
    passwordTitle: 'This portal is protected',
    passwordHint: 'Enter the password you were given to open the delivery.',
    passwordLabel: 'Password',
    open: 'Open portal',
    wrong: 'That password did not work.',
    locked: 'This link is no longer available',
    lockedHint: 'It may have expired or been revoked. Ask the team that sent it for a new link.',
  },
  ar: {
    passwordTitle: 'هذه البوابة محمية',
    passwordHint: 'أدخل كلمة المرور التي حصلت عليها لفتح التسليم.',
    passwordLabel: 'كلمة المرور',
    open: 'فتح البوابة',
    wrong: 'كلمة المرور غير صحيحة.',
    locked: 'هذا الرابط لم يعد متاحًا',
    lockedHint: 'قد يكون منتهي الصلاحية أو ملغيًا. اطلب رابطًا جديدًا من الفريق الذي أرسله.',
  },
} as const;

function tokenFromPath(): string {
  const match = window.location.pathname.match(/\/p\/([^/?#]+)/);
  return match ? match[1]! : '';
}

export function PortalApp(): JSX.Element {
  const token = useMemo(tokenFromPath, []);
  const [payload, setPayload] = useState<PortalPayload | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'password' | 'locked'>('loading');
  const [branding, setBranding] = useState<{ title: string; companyName: string | null; accentColor: string } | null>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [lang, setLang] = useState<Lang>('en');
  const [tours, setTours] = useState<PortalTour[]>([]);
  const [activeTour, setActiveTour] = useState<PortalTourConfig | null>(null);

  const load = useCallback(async () => {
    if (!token) {
      setStatus('locked');
      return;
    }
    const response = await fetch(`/api/portal/${token}`, { credentials: 'same-origin' });
    if (response.status === 401) {
      const body = (await response.json()) as { branding?: { title: string; companyName: string | null; accentColor: string } };
      setBranding(body.branding ?? null);
      setStatus('password');
      return;
    }
    if (!response.ok) {
      setStatus('locked');
      return;
    }
    const body = (await response.json()) as PortalPayload;
    setPayload(body);
    const listed = await fetch(`/api/portal/${token}/tours`, { credentials: 'same-origin' });
    if (listed.ok) {
      const toursBody = (await listed.json()) as { tours?: PortalTour[] };
      setTours(toursBody.tours ?? []);
    }
    setLang(body.portal.locale === 'ar' ? 'ar' : 'en');
    setStatus('ready');
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  const unlock = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    const response = await fetch(`/api/portal/${token}/unlock`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    if (!response.ok) {
      setError(GATE[lang].wrong);
      return;
    }
    setPassword('');
    await load();
  };

  const accent = payload?.portal.accentColor ?? branding?.accentColor ?? '#0ea5e9';

  if (status === 'loading') {
    return (
      <div className="portal-shell" dir={lang === 'ar' ? 'rtl' : 'ltr'} style={{ ['--accent' as string]: accent }}>
        <div className="card center">
          <p className="muted">Loading…</p>
        </div>
      </div>
    );
  }

  if (status === 'password') {
    return (
      <div className="portal-shell" dir={lang === 'ar' ? 'rtl' : 'ltr'} style={{ ['--accent' as string]: accent }}>
        <div className="card narrow">
          <h1>
            <bdi dir="ltr">{branding?.companyName ?? branding?.title ?? 'Project delivery'}</bdi>
          </h1>
          <h2>{GATE[lang].passwordTitle}</h2>
          <p className="muted">{GATE[lang].passwordHint}</p>
          <form onSubmit={unlock} className="stack">
            <label htmlFor="portal-password">{GATE[lang].passwordLabel}</label>
            <input
              id="portal-password"
              type="password"
              dir="ltr"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
            />
            {error ? <p className="error">{error}</p> : null}
            <button type="submit">{GATE[lang].open}</button>
          </form>
        </div>
      </div>
    );
  }

  if (status === 'locked' || !payload) {
    return (
      <div className="portal-shell" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
        <div className="card narrow">
          <h1>{GATE[lang].locked}</h1>
          <p className="muted">{GATE[lang].lockedHint}</p>
        </div>
      </div>
    );
  }

  const openTour = async (tour: PortalTour) => {
    const response = await fetch(`/api/portal/${token}/tours/${tour.tourId}/config`, { credentials: 'same-origin' });
    if (!response.ok) return;
    setActiveTour((await response.json()) as PortalTourConfig);
  };

  return (
    <>
      <PortalView
        payload={payload}
        lang={lang}
        onToggleLang={() => setLang(lang === 'en' ? 'ar' : 'en')}
        tours={tours}
        onOpenTour={(tour) => void openTour(tour)}
      />
      {activeTour ? <TourPlayer token={token} tour={activeTour} lang={lang} onClose={() => setActiveTour(null)} /> : null}
    </>
  );
}
