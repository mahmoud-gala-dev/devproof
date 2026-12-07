import type { JobReconciliationItem } from './types.js';

export interface LocalJobState {
  jobId: string;
  state: string;
  updatedAt: string;
}

export interface CloudJobState {
  jobId: string;
  status: string;
  updatedAt: string;
}

const TERMINAL = new Set(['COMPLETED', 'FAILED', 'CANCELLED', 'SUCCEEDED', 'PASSED', 'BLOCKED']);

const isTerminal = (state: string): boolean => TERMINAL.has(state.toUpperCase());

/**
 * Reconcile the agent's local job states with the cloud's.
 *
 * The cloud owns job state: an agent never writes a local state over a newer cloud
 * one. When the local side believes it finished a job the cloud has not recorded,
 * the local state is reported up instead of being trusted, and when both sides are
 * terminal but disagree the pair needs a human. Nothing is invented for a job the
 * cloud has never seen.
 */
export function reconcileJobs(local: LocalJobState[], cloud: CloudJobState[]): { items: JobReconciliationItem[]; counts: Record<string, number> } {
  const cloudById = new Map(cloud.map((job) => [job.jobId, job]));
  const items: JobReconciliationItem[] = local.map((entry) => {
    const remote = cloudById.get(entry.jobId);
    if (!remote) {
      return {
        jobId: entry.jobId,
        verdict: 'UNKNOWN_JOB',
        localState: entry.state,
        cloudState: null,
        action: 'NEEDS_REVIEW',
        reason: 'the cloud has no record of this job, so the local state is not applied anywhere',
      };
    }
    if (remote.status.toUpperCase() === entry.state.toUpperCase()) {
      return { jobId: entry.jobId, verdict: 'AGREE', localState: entry.state, cloudState: remote.status, action: 'NONE', reason: 'both sides hold the same state' };
    }
    const localTerminal = isTerminal(entry.state);
    const cloudTerminal = isTerminal(remote.status);
    if (cloudTerminal && !localTerminal) {
      return {
        jobId: entry.jobId,
        verdict: 'CLOUD_AHEAD',
        localState: entry.state,
        cloudState: remote.status,
        action: 'APPLY_CLOUD_STATE',
        reason: `the cloud finished this job as ${remote.status}; the local copy adopts it`,
      };
    }
    if (localTerminal && !cloudTerminal) {
      return {
        jobId: entry.jobId,
        verdict: 'LOCAL_AHEAD',
        localState: entry.state,
        cloudState: remote.status,
        action: 'REPORT_LOCAL_STATE',
        reason: `the local copy reports ${entry.state} while the cloud still shows ${remote.status}; the report is queued, not assumed`,
      };
    }
    if (localTerminal && cloudTerminal) {
      return {
        jobId: entry.jobId,
        verdict: 'TERMINAL_CONFLICT',
        localState: entry.state,
        cloudState: remote.status,
        action: 'NEEDS_REVIEW',
        reason: `both sides finished this job with different results (${entry.state} vs ${remote.status})`,
      };
    }
    return {
      jobId: entry.jobId,
      verdict: 'CLOUD_AHEAD',
      localState: entry.state,
      cloudState: remote.status,
      action: 'APPLY_CLOUD_STATE',
      reason: 'the cloud holds the authoritative in-flight state',
    };
  });

  const counts: Record<string, number> = {};
  for (const item of items) counts[item.verdict] = (counts[item.verdict] ?? 0) + 1;
  return { items, counts };
}
