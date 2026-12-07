import { createRoot } from 'react-dom/client';
import { TourPlayer } from '../../src/index';

declare global {
  interface Window {
    __dpEvents?: string[];
  }
}

const events: string[] = [];
window.__dpEvents = events;

const tour = {
  id: 'fixture-tour',
  key: 'fixture-tour',
  name: 'Fixture tour',
  defaultLocale: 'en',
  steps: [
    {
      id: 'step-1',
      position: 1,
      kind: 'EXPLAIN',
      route: '/',
      selector: { primary: '#hero', fallbacks: [] },
      targetLabel: 'Hero',
      title: { en: 'Welcome' },
      description: { en: 'This is the home page' },
      tooltipPosition: 'bottom',
      spotlight: {},
      durationMs: 0,
      expectedAction: null,
    },
    {
      id: 'step-2',
      position: 2,
      kind: 'EXPLAIN',
      route: '/',
      selector: { primary: '#nav', fallbacks: [] },
      targetLabel: 'Navigation',
      title: { en: 'Open the menu' },
      description: { en: 'Everything starts here' },
      tooltipPosition: 'bottom',
      spotlight: {},
      durationMs: 0,
      expectedAction: null,
    },
    {
      id: 'step-3',
      position: 3,
      kind: 'EXPLAIN',
      route: '/',
      selector: { primary: '#cta', fallbacks: [] },
      targetLabel: 'Primary action',
      title: { en: 'Start the work' },
      description: { en: 'One click, then the tour is done' },
      tooltipPosition: 'bottom',
      spotlight: {},
      durationMs: 0,
      expectedAction: null,
    },
  ],
};

const params = new URLSearchParams(window.location.search);
const locale = params.get('locale') ?? undefined;
// ?audio=ok points every step at a real clip; ?audio=missing points at a file the
// server does not have, so the tour has to keep working without a voice.
const audio = params.get('audio');
if (audio) {
  const url = audio === 'missing' ? '/does-not-exist.wav' : '/narration.wav';
  for (const step of tour.steps) {
    (step as { narration?: Array<{ locale: string; url: string }> }).narration = [
      { locale: 'en', url },
      { locale: 'ar', url },
    ];
  }
}

createRoot(document.getElementById('root')!).render(
  <TourPlayer
    tour={tour as never}
    locale={locale}
    onEvent={(event) => events.push(event.type)}
    onFinish={() => events.push('FINISHED')}
  />,
);
