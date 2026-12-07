import type { TestStatus } from '@devproof/shared-types';

export interface TestCaseResult {
  name: string;
  suite: string;
  status: TestStatus;
  durationMs: number | null;
  errorMessage: string | null;
  /** Set only when the case really executed; PASSED is impossible without it. */
  executed: boolean;
}

export interface TestRunResult {
  kind: 'UNIT' | 'INTEGRATION' | 'E2E' | 'RESPONSIVE';
  status: TestStatus;
  environment: string;
  browser: string | null;
  startedAt: Date;
  endedAt: Date;
  durationMs: number;
  results: TestCaseResult[];
  /** Why the suite could not run, when status is BLOCKED. */
  blockReason?: string | null;
  artifacts: Array<{ name: string; path: string; mimeType: string; kind: string }>;
}

export function summarize(results: TestCaseResult[]): Record<TestStatus, number> {
  const counts: Record<TestStatus, number> = { PASSED: 0, FAILED: 0, SKIPPED: 0, BLOCKED: 0, NOT_RUN: 0, INCONCLUSIVE: 0 };
  for (const result of results) counts[result.status] += 1;
  return counts;
}

/** A run is failed if anything failed, blocked if nothing ran at all. */
export function runStatusFrom(results: TestCaseResult[]): TestStatus {
  const counts = summarize(results);
  if (counts.FAILED > 0) return 'FAILED';
  if (counts.PASSED > 0) return 'PASSED';
  if (counts.BLOCKED > 0) return 'BLOCKED';
  if (counts.SKIPPED > 0) return 'SKIPPED';
  if (counts.INCONCLUSIVE > 0) return 'INCONCLUSIVE';
  return 'NOT_RUN';
}

export function blockedRun(input: {
  kind: TestRunResult['kind'];
  environment: string;
  browser?: string | null;
  reason: string;
  name?: string;
}): TestRunResult {
  const now = new Date();
  return {
    kind: input.kind,
    status: 'BLOCKED',
    environment: input.environment,
    browser: input.browser ?? null,
    startedAt: now,
    endedAt: now,
    durationMs: 0,
    blockReason: input.reason,
    results: [
      {
        name: input.name ?? `${input.kind.toLowerCase()} suite`,
        suite: input.kind,
        status: 'BLOCKED',
        durationMs: null,
        errorMessage: input.reason,
        executed: false,
      },
    ],
    artifacts: [],
  };
}

/**
 * The single rule that keeps a test honest: PASSED is only storable when the case
 * really executed inside a recorded job execution. Anything else degrades to
 * INCONCLUSIVE, so a blocked or unexecuted case can never be read as a pass.
 */
export function storableStatus(status: TestStatus, executed: boolean, executionId: string | null): TestStatus {
  if (status !== 'PASSED') return status;
  if (!executed || !executionId) return 'INCONCLUSIVE';
  return 'PASSED';
}
