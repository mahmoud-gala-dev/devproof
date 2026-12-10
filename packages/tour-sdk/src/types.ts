export interface TourSummary {
  id: string;
  key: string;
  name: string;
  defaultLocale: string;
  mode: 'LIVE' | 'SANDBOX' | 'RECORDED';
  stepCount: number;
}

import type { PlayerStep } from '@devproof/tour-core/player';

/** The player's own step type: the SDK draws the same tour the editor saved. */
export type TourStepView = PlayerStep;

export interface TourConfig extends TourSummary {
  steps: TourStepView[];
}

export interface ConfigResponse {
  tours: TourConfig[];
}

export interface TourSdkEvent {
  type: string;
  tourId: string;
  tourKey: string;
  stepIndex: number;
  stepId: string | null;
  at: number;
  sessionId: string;
}

export interface StartSummary {
  tourId: string;
  completed: boolean;
  stepsSeen: number;
  sessionId: string;
}

export interface InitOptions {
  key: string;
  apiBase: string;
  locale?: string;
  theme?: { accent?: string };
  /** Injected in tests; defaults to the platform fetch. */
  fetch?: typeof fetch;
  now?: () => number;
  sessionId?: () => string;
  /** Where the tour is drawn. The SDK owns the contract, not the drawing. */
  render?: (tour: TourConfig, host: TourRenderHost) => Promise<void> | void;
}

export interface TourRenderHost {
  onEvent: (event: { type: string; stepIndex: number; stepId: string | null }) => void;
  done: (outcome: { completed: boolean; stepsSeen: number }) => void;
}
