import { describe, expect, it } from 'vitest';
import { assessReadiness } from '../src/build.js';
import type { ReportMetrics } from '../src/types.js';

const run = (kind: string, status: string, startedAt: string): ReportMetrics['testRuns'][number] => ({
  kind,
  status,
  counts: { PASSED: status === 'PASSED' ? 5 : 0, FAILED: status === 'FAILED' ? 2 : 0 },
  durationMs: 1200,
  environment: 'local agent',
  startedAt,
});

const metrics = (testRuns: ReportMetrics['testRuns'], failingCases: ReportMetrics['failingCases'] = []): ReportMetrics => ({
  filesAnalysed: 12,
  directories: 3,
  technologies: ['React'],
  routes: 4,
  testRuns,
  failingCases,
  screenshots: [],
  videos: [],
  findings: [],
  performance: { slowestTestMs: null, slowestTestName: null, totalRunMs: null },
});

describe('delivery readiness reads the current state, not the history', () => {
  it('is READY when the newest run of a kind passed, even if an older run of that kind failed', () => {
    const readiness = assessReadiness(
      metrics([run('UNIT_TEST', 'PASSED', '2026-12-06T10:00:00.000Z'), run('UNIT_TEST', 'FAILED', '2026-12-01T10:00:00.000Z')]),
    );
    expect(readiness.status).toBe('READY');
    expect(readiness.reasons.join(' ')).toContain('superseded');
  });

  it('is NOT_READY when the newest run of a kind failed, even if an older run of that kind passed', () => {
    const readiness = assessReadiness(
      metrics([run('E2E_TEST', 'FAILED', '2026-12-06T10:00:00.000Z'), run('E2E_TEST', 'PASSED', '2026-12-01T10:00:00.000Z')]),
    );
    expect(readiness.status).toBe('NOT_READY');
    expect(readiness.reasons.join(' ')).toContain('E2E_TEST');
  });

  it('is UNKNOWN with no runs at all, and never invents a result', () => {
    expect(assessReadiness(metrics([])).status).toBe('UNKNOWN');
  });
});
