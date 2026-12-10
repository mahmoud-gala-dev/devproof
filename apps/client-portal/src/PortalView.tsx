import type { Lang, PortalPayload, PortalTour } from './types';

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
    files: 'files',
    file: 'file',
    language: 'العربية',
    tours: 'Interactive tours',
    run: 'Open tour',
    steps: 'steps',
    recording: 'Recording',
    live: 'Live',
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
    files: 'ملفات',
    file: 'ملف',
    language: 'English',
    tours: 'جولات تفاعلية',
    run: 'افتح الجولة',
    steps: 'خطوات',
    recording: 'تسجيل',
    live: 'مباشر',
  },
} as const;

/**
 * Latin runs inside an Arabic page are isolated with <bdi dir="ltr">, so the
 * surrounding right-to-left paragraph never reorders them or pushes their
 * punctuation to the wrong edge.
 */
export function PortalView({
  payload,
  lang,
  onToggleLang,
  tours = [],
  onOpenTour = () => undefined,
}: {
  payload: PortalPayload;
  lang: Lang;
  onToggleLang: () => void;
  tours?: PortalTour[];
  onOpenTour?: (tour: PortalTour) => void;
}): JSX.Element {
  const copy = COPY[lang];
  const accent = payload.portal.accentColor;
  const sections = ['screenshots', 'videos', 'documentation', 'reports'] as const;
  return (
    <div className="portal-shell" dir={lang === 'ar' ? 'rtl' : 'ltr'} style={{ ['--accent' as string]: accent }}>
      <header className="hero">
        <div className="hero-inner">
          <div className="brand">
            {payload.portal.logoUrl ? <img src={payload.portal.logoUrl} alt="" className="logo" /> : null}
            <div>
              <p className="eyebrow">
                <bdi dir="ltr">{payload.portal.companyName ?? 'Delivery'}</bdi>
              </p>
              <h1>
                <bdi dir="ltr">{payload.portal.title}</bdi>
              </h1>
              <p className="muted">
                <bdi dir="ltr">{payload.project.name}</bdi> ·{' '}
                <bdi dir="ltr">{payload.project.type.replace(/_/g, ' ')}</bdi> ·{' '}
                <bdi dir="ltr">{payload.files.length}</bdi> {payload.files.length === 1 ? copy.file : copy.files}
              </p>
            </div>
          </div>
          <button type="button" className="ghost" onClick={onToggleLang}>
            {copy.language}
          </button>
        </div>
      </header>

      <main>
        {payload.portal.introduction ? (
          <section className="card">
            <h2>{copy.introduction}</h2>
            <p className="prose">
              <bdi dir="ltr">{payload.portal.introduction}</bdi>
            </p>
          </section>
        ) : null}

        {payload.portal.features.length > 0 ? (
          <section className="card">
            <h2>{copy.features}</h2>
            <div className="features">
              {payload.portal.features.map((feature) => (
                <article key={feature.title} className="feature">
                  <h3>
                    <bdi dir="ltr">{feature.title}</bdi>
                  </h3>
                  <p className="muted">
                    <bdi dir="ltr">{feature.description}</bdi>
                  </p>
                </article>
              ))}
            </div>
          </section>
        ) : null}

        {tours.length > 0 ? (
          <section className="card" data-testid="portal-tours">
            <h2>{copy.tours}</h2>
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 12 }}>
              {tours.map((tour) => (
                <li
                  key={tour.tourId}
                  data-testid={`portal-tour-${tour.tourId}`}
                  style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}
                >
                  <div>
                    <strong>
                      <bdi dir="ltr">{tour.name}</bdi>
                    </strong>
                    <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                      {tour.mode === 'RECORDED' ? copy.recording : copy.live} · {tour.stepCount} {copy.steps}
                    </p>
                  </div>
                  <button type="button" className="ghost" onClick={() => onOpenTour(tour)} data-testid={`portal-tour-open-${tour.tourId}`}>
                    {copy.run}
                  </button>
                </li>
              ))}
            </ul>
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
                      <figcaption>
                        <bdi dir="ltr">{file.label}</bdi>
                      </figcaption>
                    </figure>
                  ))}
                </div>
              ) : section === 'videos' ? (
                <div className="gallery">
                  {files.map((file) => (
                    <figure key={file.id}>
                      <video src={file.url} controls preload="metadata" />
                      <figcaption>
                        <bdi dir="ltr">{file.label}</bdi>
                      </figcaption>
                    </figure>
                  ))}
                </div>
              ) : (
                <ul className="files">
                  {files.map((file) => (
                    <li key={file.id}>
                      <bdi dir="ltr">{file.label}</bdi>
                      <span className="muted">
                        <bdi dir="ltr">{Math.round(file.byteSize / 1024)} KB</bdi>
                      </span>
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
            <p className="prose">
              <bdi dir="ltr">{payload.portal.deliveryNotes}</bdi>
            </p>
          </section>
        ) : null}

        {payload.portal.contactEmail || payload.portal.contactPhone ? (
          <section className="card">
            <h2>{copy.contact}</h2>
            <ul className="files">
              {payload.portal.contactEmail ? (
                <li>
                  <bdi dir="ltr">{payload.portal.contactEmail}</bdi>
                  <a href={`mailto:${payload.portal.contactEmail}`}>
                    <bdi dir="ltr">Email</bdi>
                  </a>
                </li>
              ) : null}
              {payload.portal.contactPhone ? (
                <li>
                  <bdi dir="ltr">{payload.portal.contactPhone}</bdi>
                  <a href={`tel:${payload.portal.contactPhone}`}>
                    <bdi dir="ltr">Call</bdi>
                  </a>
                </li>
              ) : null}
            </ul>
          </section>
        ) : null}
      </main>

      <footer>
        <p className="muted">
          <bdi dir="ltr">{payload.portal.companyName ?? ''}</bdi> ·{' '}
          <bdi dir="ltr">
            {payload.portal.publishedAt ? new Date(payload.portal.publishedAt).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB') : ''}
          </bdi>
        </p>
      </footer>
    </div>
  );
}
