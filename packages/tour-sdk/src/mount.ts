import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TourPlayer } from '@devproof/tour-player';
import type { TourConfig, TourRenderHost } from './types.js';

/**
 * The default renderer: the same player the dashboard preview uses, mounted into a
 * container the SDK owns and removes when the tour ends. A host that has its own
 * player passes `render` instead and this is never called.
 */
export function mountTourPlayer(tour: TourConfig, host: TourRenderHost): () => void {
  const container = document.createElement('div');
  container.setAttribute('data-devproof-tour', tour.key);
  document.body.appendChild(container);

  let root: Root | null = createRoot(container);
  let finished = false;

  function remove(): void {
    root?.unmount();
    root = null;
    container.remove();
  }

  root.render(
    createElement(TourPlayer, {
      tour: {
        id: tour.id,
        key: tour.key,
        name: tour.name,
        defaultLocale: tour.defaultLocale,
        steps: tour.steps,
      },
      onEvent: (event: { type: string; stepIndex: number; stepId: string | null }) => {
        host.onEvent({ type: event.type, stepIndex: event.stepIndex, stepId: event.stepId });
      },
      onFinish: (summary: { completed: boolean; stepsSeen: number }) => {
        if (finished) return;
        finished = true;
        host.done({ completed: summary.completed, stepsSeen: summary.stepsSeen });
        remove();
      },
    }),
  );

  return remove;
}
