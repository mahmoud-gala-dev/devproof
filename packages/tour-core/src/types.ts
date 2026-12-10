import type { TourActionType, TourStepKind, TourTooltipPosition } from '@devproof/shared-types';

/** A selector plus the fallbacks the scanner found for it, in preference order. */
export interface TourSelector {
  primary: string;
  fallbacks: string[];
}

/** Translatable text, keyed by locale. A missing locale falls back to the tour default. */
export type TourText = Record<string, string>;

export interface TourExpectedAction {
  type: TourActionType;
  selector?: string | null;
}

/**
 * One step as the API accepts it. Positions are 1-based and must be contiguous;
 * branches are expressed by position so a client never has to know row ids.
 */
export interface TourStepInput {
  position: number;
  kind: TourStepKind;
  route: string;
  selector: TourSelector;
  targetLabel?: string | null;
  title: TourText;
  description: TourText;
  tooltipPosition?: TourTooltipPosition;
  spotlight?: Record<string, unknown>;
  durationMs?: number;
  expectedAction?: TourExpectedAction | Record<string, unknown>;
  completionCondition?: Record<string, unknown>;
  narrationScript?: TourText;
}

export interface TourBranchInput {
  fromPosition: number;
  toPosition: number;
  condition: Record<string, unknown>;
}

export interface TourDefinitionInput {
  steps: TourStepInput[];
  branches?: TourBranchInput[];
}

export interface TourIssue {
  code:
    | 'NO_STEPS'
    | 'POSITION_GAP'
    | 'POSITION_DUPLICATE'
    | 'BAD_ROUTE'
    | 'MISSING_TITLE'
    | 'MISSING_TARGET'
    | 'BAD_SELECTOR'
    | 'BAD_ACTION'
    | 'BAD_BRANCH';
  message: string;
  position?: number;
}

/** The step shape the player and the SDK consume. No database ids, no timestamps. */
export interface PlayerStep {
  id: string;
  position: number;
  kind: TourStepKind;
  route: string;
  selector: TourSelector;
  targetLabel: string | null;
  title: TourText;
  description: TourText;
  tooltipPosition: TourTooltipPosition;
  spotlight: Record<string, unknown>;
  durationMs: number;
  expectedAction: TourExpectedAction | null;
  /** Where the spoken version of this step is, per locale. Empty when there is none. */
  narration?: Array<{ locale: string; url: string }>;
}

export interface TourPlayerConfig {
  id: string;
  key: string;
  name: string;
  defaultLocale: string;
  steps: PlayerStep[];
}
