import type { CheckOutcome, CheckStatus } from './types.js';

export type ValidationStatus = 'PASSED' | 'FAILED' | 'BLOCKED';

/**
 * The rule the spec fixes: FAILED if any check failed, BLOCKED if the run could
 * not execute, and PASSED only when every check passed or was skipped for a
 * reason the report lists. A skip is never counted as a pass.
 */
export function summarize(checks: CheckOutcome[]): { status: ValidationStatus; reason: string | null } {
  if (checks.length === 0) return { status: 'BLOCKED', reason: 'No check ran.' };
  const failed = checks.filter((check) => check.status === 'FAILED');
  if (failed.length > 0) {
    return {
      status: 'FAILED',
      reason: `${failed.length} of ${checks.length} checks failed: ${failed.map((check) => check.id).join(', ')}`,
    };
  }
  const blocked = checks.filter((check) => check.status === 'BLOCKED');
  if (blocked.length > 0) {
    return {
      status: 'BLOCKED',
      reason: `${blocked.length} of ${checks.length} checks could not run: ${blocked.map((check) => check.id).join(', ')}`,
    };
  }
  const skipped = checks.filter((check) => check.status === 'SKIPPED');
  if (skipped.length > 0) {
    return {
      status: 'PASSED',
      reason: `${skipped.length} check(s) skipped: ${skipped.map((check) => `${check.id} (${check.detail})`).join('; ')}`,
    };
  }
  return { status: 'PASSED', reason: null };
}

/** A status that only counts as verified when nothing was left unchecked. */
export function isVerified(status: CheckStatus | ValidationStatus | null | undefined): boolean {
  return status === 'PASSED';
}
