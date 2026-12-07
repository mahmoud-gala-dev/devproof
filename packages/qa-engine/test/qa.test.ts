import { describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createDatabase, runMigrations } from '@devproof/database';
import { blockedRun, runStatusFrom, storableStatus, summarize, type TestCaseResult } from '@devproof/qa-engine';
import type { TestStatus } from '@devproof/shared-types';

const ALL_STATUSES: TestStatus[] = ['PASSED', 'FAILED', 'SKIPPED', 'BLOCKED', 'NOT_RUN', 'INCONCLUSIVE'];

const caseOf = (status: TestStatus, executed = true): TestCaseResult => ({
  name: 'case',
  suite: 'UNIT',
  status,
  durationMs: executed ? 5 : null,
  errorMessage: null,
  executed,
});

describe('test run status', () => {
  it('counts every status', () => {
    const counts = summarize([caseOf('PASSED'), caseOf('PASSED'), caseOf('FAILED'), caseOf('BLOCKED')]);
    expect(counts).toEqual({ PASSED: 2, FAILED: 1, SKIPPED: 0, BLOCKED: 1, NOT_RUN: 0, INCONCLUSIVE: 0 });
  });

  it('reports a run where nothing ran as BLOCKED, never PASSED', () => {
    const run = blockedRun({ kind: 'E2E', environment: 'test', reason: 'no browser on this machine' });
    expect(run.status).toBe('BLOCKED');
    expect(run.blockReason).toBe('no browser on this machine');
    expect(run.results).toHaveLength(1);
    for (const result of run.results) {
      expect(result.status).toBe('BLOCKED');
      expect(result.executed).toBe(false);
      expect(storableStatus(result.status, result.executed, null)).not.toBe('PASSED');
    }
  });

  it('a failed case outranks a blocked case in the run status', () => {
    expect(runStatusFrom([caseOf('FAILED'), caseOf('BLOCKED', false)])).toBe('FAILED');
    expect(runStatusFrom([caseOf('BLOCKED', false)])).toBe('BLOCKED');
    expect(runStatusFrom([])).toBe('NOT_RUN');
  });

  it('proves BLOCKED can never become PASSED for any combination of inputs', () => {
    for (const status of ALL_STATUSES) {
      for (const executed of [true, false]) {
        for (const executionId of [null, 'execution-1']) {
          const stored = storableStatus(status, executed, executionId);
          if (stored === 'PASSED') {
            expect(status).toBe('PASSED');
            expect(executed).toBe(true);
            expect(executionId).not.toBeNull();
          }
        }
      }
    }
    // BLOCKED stays BLOCKED even if something wrongly claims it executed.
    expect(storableStatus('BLOCKED', true, 'execution-1')).toBe('BLOCKED');
    expect(storableStatus('PASSED', false, 'execution-1')).toBe('INCONCLUSIVE');
    expect(storableStatus('PASSED', true, null)).toBe('INCONCLUSIVE');
  });
});

describe('database guard', () => {
  it('refuses a PASSED test_results row without an execution id', async () => {
    const handle = await createDatabase({ url: 'pglite://memory', memory: true });
    await runMigrations(handle);
    try {
      const result = await handle.db.execute(sql`
        select count(*)::int as n from pg_constraint where conname = 'test_results_passed_requires_execution'
      `);
      const rows = (result as unknown as { rows: Array<{ n: number }> }).rows;
      expect(rows[0]?.n).toBe(1);
    } finally {
      await handle.close();
    }
  });
});
