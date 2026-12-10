import type {
  TourKind,
  TourStatus,
  TourStepKind,
  TourTooltipPosition,
  TourValidationStatus,
  TourVersionStatus,
} from '@devproof/shared-types';
import type { TourSelector, TourText } from '@devproof/tour-core';

export interface TourStepView {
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
  expectedAction: Record<string, unknown>;
  completionCondition: Record<string, unknown>;
  narrationScript: TourText;
  screenshotArtifactId: string | null;
  narrationArtifactId: string | null;
}

export interface TourBranchView {
  id: string;
  fromStepId: string;
  toStepId: string;
  condition: Record<string, unknown>;
}

export interface TourVersionView {
  id: string;
  tourId: string;
  projectVersionId: string;
  projectVersionLabel: string | null;
  versionNumber: number;
  status: TourVersionStatus;
  contentHash: string;
  notes: string | null;
  createdAt: Date;
  lastValidation: { status: TourValidationStatus; at: Date | null } | null;
}

export interface TourListItem {
  id: string;
  key: string;
  name: string;
  kind: TourKind;
  status: TourStatus;
  defaultLocale: string;
  projectId: string;
  versionId: string | null;
  versionNumber: number | null;
  versionStatus: TourVersionStatus | null;
  contentHash: string | null;
  stepCount: number;
  lastValidationStatus: TourValidationStatus | null;
  updatedAt: Date;
  createdAt: Date;
}

export interface TourDetail {
  tour: {
    id: string;
    key: string;
    name: string;
    kind: TourKind;
    status: TourStatus;
    defaultLocale: string;
    projectId: string;
    projectVersionId: string;
    createdAt: Date;
    updatedAt: Date;
  };
  version: TourVersionView;
  steps: TourStepView[];
  branches: TourBranchView[];
}

/** One narration row as the editor and the player read it, with its staleness. */
export interface TourNarrationView {
  stepId: string;
  position: number;
  locale: string;
  scriptHash: string;
  storedHash: string | null;
  /** True when the audio was generated from a different script than the one on the step. */
  stale: boolean;
  artifactId: string | null;
  provider: string | null;
  voice: string | null;
  speed: number | null;
  createdAt: Date | null;
}

export interface RecordNarrationInput {
  stepId: string;
  locale: string;
  provider: string;
  voice: string;
  speed: number;
  scriptHash: string;
  artifactId: string;
}

/** One recorded scan of a project, as the dashboard reads it. */
export interface TourScanRunView {
  id: string;
  projectId: string;
  projectVersionId: string | null;
  baseUrl: string;
  status: 'QUEUED' | 'RUNNING' | 'PASSED' | 'FAILED' | 'BLOCKED';
  pageCount: number;
  elementCount: number;
  reason: string | null;
  artifactId: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
}

/** Why a version may not be published. `code` is what the API answers with. */
export interface PublishRefusal {
  ok: false;
  code:
    | 'NOT_VALIDATED'
    | 'NOT_PASSED'
    | 'NOT_BOUND'
    | 'HASH_CHANGED'
    | 'PORTAL_NOT_FOUND'
    | 'APPROVAL_NOT_FOUND'
    | 'NOT_APPROVED'
    | 'APPROVAL_EXPIRED'
    | 'APPROVAL_HASH_MISMATCH'
    | 'RECORDING_NOT_APPROVED';
  message: string;
}

export type PublishGate = { ok: true; validationId: string } | PublishRefusal;
