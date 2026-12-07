/** Everything the synchronization engine can decide for one selected item. */
export const SYNC_ACTIONS = ['UPLOAD', 'DOWNLOAD', 'SKIP_DUPLICATE', 'UNCHANGED', 'CONFLICT'] as const;
export type SyncAction = (typeof SYNC_ACTIONS)[number];

export const SYNC_STATES = ['PENDING', 'IN_PROGRESS', 'SYNCED', 'FAILED', 'CONFLICT'] as const;
export type SyncState = (typeof SYNC_STATES)[number];

export const SYNC_DIRECTIONS = ['UP', 'DOWN'] as const;
export type SyncDirection = (typeof SYNC_DIRECTIONS)[number];

export const CONFLICT_RESOLUTIONS = ['KEEP_LOCAL', 'KEEP_CLOUD', 'KEEP_BOTH'] as const;
export type ConflictResolution = (typeof CONFLICT_RESOLUTIONS)[number];

/**
 * One artifact the user or the agent explicitly selected for synchronization.
 * There is no folder walk anywhere in this engine: an item exists because it was
 * named, and it is identified by content hash, not by a path.
 */
export interface LocalManifestEntry {
  /** Stable identifier minted locally; survives renames and re-clones. */
  externalKey: string;
  kind: string;
  sha256: string;
  byteSize: number;
  /** Content version of the local copy. */
  version: number;
  updatedAt: string;
}

/** The cloud's current state for one stored artifact. */
export interface CloudArtifactState {
  id: string;
  externalKey: string | null;
  sha256: string;
  byteSize: number;
  version: number;
  updatedAt: string;
}

export interface PlanConflict {
  localHash: string;
  cloudHash: string;
  localVersion: number;
  cloudVersion: number;
}

export interface SyncPlanItem {
  externalKey: string;
  action: SyncAction;
  reason: string;
  artifactId?: string;
  conflict?: PlanConflict;
}

export interface SyncPlan {
  items: SyncPlanItem[];
  counts: Record<SyncAction, number>;
}

export type JobSyncVerdict = 'AGREE' | 'CLOUD_AHEAD' | 'LOCAL_AHEAD' | 'UNKNOWN_JOB' | 'TERMINAL_CONFLICT';

export interface JobReconciliationItem {
  jobId: string;
  verdict: JobSyncVerdict;
  localState: string;
  cloudState: string | null;
  action: 'NONE' | 'APPLY_CLOUD_STATE' | 'REPORT_LOCAL_STATE' | 'NEEDS_REVIEW';
  reason: string;
}
