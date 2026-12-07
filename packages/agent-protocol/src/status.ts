import type { TestStatus } from '@devproof/shared-types';

/**
 * A test outcome may only move out of BLOCKED, NOT_RUN or INCONCLUSIVE by
 * actually executing: a later run produces its own row, it does not rewrite the
 * earlier one. Terminal outcomes are immutable.
 */
export const IMMUTABLE_TEST_STATUSES: readonly TestStatus[] = ['PASSED', 'FAILED', 'SKIPPED', 'BLOCKED'];

export function canTransition(from: TestStatus, to: TestStatus): boolean {
  if (from === to) return false;
  if (IMMUTABLE_TEST_STATUSES.includes(from)) return false;
  // PASSED is never reached by changing a record: it is produced only by an
  // execution that writes a new result with an execution id, exit code 0 and a duration.
  if (to === 'PASSED') return false;
  return to !== 'NOT_RUN';
}

/** Guard used by every writer: refuse to upgrade an unexecuted result to a pass. */
export function assertNotPromotingUnexecuted(from: TestStatus, to: TestStatus): void {
  if (to === 'PASSED' && (from === 'BLOCKED' || from === 'NOT_RUN' || from === 'INCONCLUSIVE')) {
    throw new Error(`refusing to promote ${from} to PASSED: an unexecuted test can never pass`);
  }
}
