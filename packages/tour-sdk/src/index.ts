import { createClient, type TourClient } from './client.js';
import type { InitOptions } from './types.js';

export { TourSdkError } from './errors.js';
export { createBatcher } from './batcher.js';
export { mountTourPlayer } from './mount.js';
export { createClient } from './client.js';
export type { TourClient, Listener } from './client.js';
export type { InitOptions, StartSummary, TourConfig, TourSdkEvent, TourSummary, TourRenderHost } from './types.js';

export const DevProofTours = {
  init(options: InitOptions): TourClient {
    return createClient(options);
  },
};

/**
 * The script-tag surface: `window.DevProofTours.init({...})`, and nothing else is
 * added to the page. The bundle sets this once; importing the module does not.
 */
export function installGlobal(target: Window & typeof globalThis): TourClient | null {
  const script = target.document?.currentScript as HTMLScriptElement | null;
  const key = script?.dataset?.devproofKey ?? (target as unknown as { DEVPROOF_TOUR_KEY?: string }).DEVPROOF_TOUR_KEY;
  if (!key) return null;
  const client = DevProofTours.init({
    key,
    apiBase: script?.dataset?.devproofBase ?? new URL(script?.src ?? target.location.href).origin,
    ...(script?.dataset?.devproofLocale ? { locale: script.dataset.devproofLocale } : {}),
  });
  (target as unknown as { DevProofTours: TourClient }).DevProofTours = client;
  return client;
}
