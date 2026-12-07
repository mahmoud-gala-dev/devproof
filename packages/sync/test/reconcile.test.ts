import { describe, expect, it } from 'vitest';
import { reconcileJobs } from '../src/index.js';

const at = '2026-01-01T00:00:00.000Z';

describe('reconcileJobs', () => {
  it('agrees when both sides hold the same state', () => {
    const result = reconcileJobs([{ jobId: 'j1', state: 'RUNNING', updatedAt: at }], [{ jobId: 'j1', status: 'RUNNING', updatedAt: at }]);
    expect(result.items[0]!.verdict).toBe('AGREE');
    expect(result.items[0]!.action).toBe('NONE');
  });

  it('applies the cloud state when the cloud finished a job the local copy still thinks is running', () => {
    const result = reconcileJobs([{ jobId: 'j1', state: 'RUNNING', updatedAt: at }], [{ jobId: 'j1', status: 'COMPLETED', updatedAt: at }]);
    expect(result.items[0]!.verdict).toBe('CLOUD_AHEAD');
    expect(result.items[0]!.action).toBe('APPLY_CLOUD_STATE');
  });

  it('queues a local terminal state as a report instead of trusting it', () => {
    const result = reconcileJobs([{ jobId: 'j1', state: 'COMPLETED', updatedAt: at }], [{ jobId: 'j1', status: 'RUNNING', updatedAt: at }]);
    expect(result.items[0]!.verdict).toBe('LOCAL_AHEAD');
    expect(result.items[0]!.action).toBe('REPORT_LOCAL_STATE');
  });

  it('needs a person when both sides finished with different results', () => {
    const result = reconcileJobs([{ jobId: 'j1', state: 'COMPLETED', updatedAt: at }], [{ jobId: 'j1', status: 'FAILED', updatedAt: at }]);
    expect(result.items[0]!.verdict).toBe('TERMINAL_CONFLICT');
    expect(result.items[0]!.action).toBe('NEEDS_REVIEW');
  });

  it('invents nothing for a job the cloud has never seen', () => {
    const result = reconcileJobs([{ jobId: 'j9', state: 'COMPLETED', updatedAt: at }], []);
    expect(result.items[0]!.verdict).toBe('UNKNOWN_JOB');
    expect(result.items[0]!.cloudState).toBeNull();
  });
});
