import { useCallback, useEffect, useMemo, useState } from 'react';

type Lang = 'en' | 'ar';

interface Payload {
  portal: {
    id: string;
    title: string;
    companyName: string | null;
    accentColor: string;
    introduction: string | null;
    features: Array<{ title: string; description: string }>;
    deliveryNotes: string | null;
    contactEmail: string | null;
    contactPhone: string | null;
    locale: string;
    theme: string;
    logoUrl: string | null;
    publishedAt: string | null;
    expiresAt: string | null;
  };
  project: { name: string; summary: string | null; type: string; technologyTags: string[] };
  files: Array<{
    id: string;
    section: 'screenshots' | 'videos' | 'documentation' | 'reports';
    label: string;
    mimeType: string;
    byteSize: number;
    sha256: string;
    url: string;
  }>;
}

const COPY = {
  en: {
    introduction: 'Introduction',
    features: 'What was built',
    screenshots: 'Screenshots',
    videos: 'Demo videos',
    documentation: 'Documentation',
    reports: 'Approved QA reports',
    delivery: 'Delivery notes',
    contact: 'Contact',
    download: 'Download',
    passwordTitle: 'This portal is protected',
    passwordHint: 'Enter the password you were given to open the delivery.',
    passwordLabel: 'Password',
    open: 'Open portal',
    wrong: 'That password did not work.',
    locked: 'This link is no longer available',
    lockedHint: 'It may have expired or been revoked. Ask the team that sent it for a new link.',
    files: 'files',
    language: 'العربية',
  },
  ar: {
    introduction: 'مقدمة',
    features: 'ما تم تنفيذه',
    screenshots: 'لقطات الشاشة',
    videos: 'فيديوهات العرض',
    documentation: 'التوثيق',
    reports: 'تقارير الجودة المعتمدة',
    delivery: 'ملاحظات التسليم',
    contact: 'التواصل',
    download: 'تنزيل',
    passwordTitle: 'هذه البوابة محمية',
    passwordHint: 'أدخل كلمة المرور التي حصلت عليها لفتح التسليم.',
    passwordLabel: 'كلمة المرور',
    open: 'فتح البوابة',
    wrong: 'كلمة المرور غير صحيحة.',
    locked: 'هذا الرابط لم يعد متاحًا',
    lockedHint: 'قد يكون منتهي الصلاحية أو ملغيًا. اطلب رابطًا جديدًا من الفريق الذي أرسله.',
    files: 'ملفات',
    language: 'English',
  },
} as const;

function tokenFromPath(): string {
  const match = window.location.pathname.match(/\/p\/([^/?#]+)/);
  return match ? match[1]! : '';
}

export function PortalApp(): JSX.Element {
  const token = useMemo(tokenFromPath, []);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'password' | 'locked'>('loading');
  const [branding, setBranding] = useState<{ title: string; companyName: string | null; accentColor: string } | null>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [lang, setLang] = useState<Lang>('en');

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
    const body = (await response.json()) as Payload;
    setPayload(body);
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
      setError(COPY[lang].wrong);
      return;
    }
    setPassword('');
    await load();
  };

  const copy = COPY[lang];
  const accent = payload?.portal.accentColor ?? branding?.accentColor ?? '#0ea5e9';

  if (status === 'loading') {
    return (
      <div className="portal-shell" style={{ ['--accent' as string]: accent }}>
        <div className="card center">
          <p className="muted">Loading…</p>
        </div>
      </div>
    );
  }

  if (status === 'password') {
    return (
      <div className="portal-shell" style={{ ['--accent' as string]: accent }}>
        <div className="card narrow">
          <h1>{branding?.companyName ?? branding?.title ?? 'Project delivery'}</h1>
          <h2>{COPY[lang].passwordTitle}</h2>
          <p className="muted">{COPY[lang].passwordHint}</p>
          <form onSubmit={unlock} className="stack">
            <label htmlFor="portal-password">{COPY[lang].passwordLabel}</label>
            <input
              id="portal-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
            />
            {error ? <p className="error">{error}</p> : null}
            <button type="submit">{COPY[lang].open}</button>
          </form>
        </div>
      </div>
    );
  }

  if (status === 'locked' || !payload) {
    return (
      <div className="portal-shell">
        <div className="card narrow">
          <h1>{copy.locked}</h1>
          <p className="muted">{copy.lockedHint}</p>
        </div>
      </div>
    );
  }

  const sections = ['screenshots', 'videos', 'documentation', 'reports'] as const;

  return (
    <div className="portal-shell" style={{ ['--accent' as string]: accent }}>
      <header className="hero">
        <div className="hero-inner">
          <div className="brand">
            {payload.portal.logoUrl ? <img src={payload.portal.logoUrl} alt="" className="logo" /> : null}
            <div>
              <p className="eyebrow">{payload.portal.companyName ?? 'Delivery'}</p>
              <h1>{payload.portal.title}</h1>
              <p className="muted">
                {payload.project.name} · {payload.project.type.replace(/_/g, ' ')} · {payload.files.length}{' '}
                {payload.files.length === 1 ? (lang === 'ar' ? 'ملف' : 'file') : copy.files}
              </p>
            </div>
          </div>
          <button type="button" className="ghost" onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}>
            {copy.language}
          </button>
        </div>
      </header>

      <main>
        {payload.portal.introduction ? (
          <section className="card">
            <h2>{copy.introduction}</h2>
            <p className="prose">{payload.portal.introduction}</p>
          </section>
        ) : null}

        {payload.portal.features.length > 0 ? (
          <section className="card">
            <h2>{copy.features}</h2>
            <div className="features">
              {payload.portal.features.map((feature) => (
                <article key={feature.title} className="feature">
                  <h3>{feature.title}</h3>
                  <p className="muted">{feature.description}</p>
                </article>
              ))}
            </div>
          </section>
        ) : null}

        {sections.map((section) => {
          const files = payload.files.filter((file) => file.section === section);
          if (files.length === 0) return null;
          return (
            <section className="card" key={section}>
              <h2>{copy[section]}</h2>
              {section === 'screenshots' ? (
                <div className="gallery">
                  {files.map((file) => (
                    <figure key={file.id}>
                      <img src={file.url} alt={file.label} loading="lazy" />
                      <figcaption>{file.label}</figcaption>
                    </figure>
                  ))}
                </div>
              ) : section === 'videos' ? (
                <div className="gallery">
                  {files.map((file) => (
                    <figure key={file.id}>
                      <video src={file.url} controls preload="metadata" />
                      <figcaption>{file.label}</figcaption>
                    </figure>
                  ))}
                </div>
              ) : (
                <ul className="files">
                  {files.map((file) => (
                    <li key={file.id}>
                      <span>{file.label}</span>
                      <span className="muted">{Math.round(file.byteSize / 1024)} KB</span>
                      <a href={file.url} download>
                        {copy.download}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}

        {payload.portal.deliveryNotes ? (
          <section className="card">
            <h2>{copy.delivery}</h2>
            <p className="prose">{payload.portal.deliveryNotes}</p>
          </section>
        ) : null}

        {payload.portal.contactEmail || payload.portal.contactPhone ? (
          <section className="card">
            <h2>{copy.contact}</h2>
            <ul className="files">
              {payload.portal.contactEmail ? (
                <li>
                  <span>{payload.portal.contactEmail}</span>
                  <a href={`mailto:${payload.portal.contactEmail}`}>Email</a>
                </li>
              ) : null}
              {payload.portal.contactPhone ? (
                <li>
                  <span>{payload.portal.contactPhone}</span>
                  <a href={`tel:${payload.portal.contactPhone}`}>Call</a>
                </li>
              ) : null}
            </ul>
          </section>
        ) : null}
      </main>

      <footer>
        <p className="muted">
          {payload.portal.companyName ?? ''} ·{' '}
          {payload.portal.publishedAt ? new Date(payload.portal.publishedAt).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB') : ''}
        </p>
      </footer>
    </div>
  );
}
