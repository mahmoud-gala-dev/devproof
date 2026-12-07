import { and, desc, eq } from 'drizzle-orm';
import type { Database } from '@devproof/database';
import { jobExecutions, testResults, testRuns, testSuites } from '@devproof/database';
import type { TestStatus } from '@devproof/shared-types';
import { storableStatus, summarize, type TestRunResult } from './types.js';

export interface TestRunView {
  id: string;
  projectId: string;
  kind: string;
  status: string;
  counts: Record<TestStatus, number>;
  durationMs: number | null;
  environment: string | null;
  browser: string | null;
  startedAt: string | null;
  endedAt: string | null;
  results: Array<{ id: string; name: string; suite: string | null; status: string; durationMs: number | null; errorMessage: string | null }>;
}

export class TestRunService {
  constructor(private readonly db: Database) {}

  /**
   * Persist a run. A PASSED case is only written with an execution id, because the
   * database check constraint refuses PASSED without one.
   */
  async save(input: {
    organizationId: string;
    projectId: string;
    jobId?: string | null;
    agentId?: string | null;
    attempt?: number;
    run: TestRunResult;
  }): Promise<TestRunView> {
    const counts = summarize(input.run.results);

    const runId = await this.db.transaction(async (tx) => {
      let executionId: string | null = null;
      if (input.jobId) {
        const [existing] = await tx
          .select()
          .from(jobExecutions)
          .where(and(eq(jobExecutions.jobId, input.jobId), eq(jobExecutions.attempt, input.attempt ?? 1)))
          .limit(1);
        if (existing) {
          executionId = existing.id;
        } else {
          const [created] = await tx
            .insert(jobExecutions)
            .values({
              jobId: input.jobId,
              attempt: input.attempt ?? 1,
              agentId: input.agentId ?? null,
              status: input.run.status === 'FAILED' ? 'FAILED' : 'COMPLETED',
              startedAt: input.run.startedAt,
              endedAt: input.run.endedAt,
              exitCode: input.run.status === 'FAILED' ? 1 : input.run.status === 'PASSED' ? 0 : null,
              errorCode: input.run.blockReason ? 'BLOCKED' : null,
              errorMessage: input.run.blockReason ?? null,
            })
            .returning();
          executionId = created?.id ?? null;
        }
      }

      const [run] = await tx
        .insert(testRuns)
        .values({
          organizationId: input.organizationId,
          projectId: input.projectId,
          jobId: input.jobId ?? null,
          kind: input.run.kind,
          status: input.run.status,
          totalTests: input.run.results.length,
          passed: counts.PASSED,
          failed: counts.FAILED,
          skipped: counts.SKIPPED,
          blocked: counts.BLOCKED,
          notRun: counts.NOT_RUN,
          inconclusive: counts.INCONCLUSIVE,
          durationMs: Math.round(input.run.durationMs),
          environment: input.run.environment,
          browser: input.run.browser,
          startedAt: input.run.startedAt,
          endedAt: input.run.endedAt,
        })
        .returning();
      if (!run) throw new Error('failed to persist test run');

      const suiteIds = new Map<string, string>();
      for (const suiteName of new Set(input.run.results.map((result) => result.suite))) {
        const [suite] = await tx.insert(testSuites).values({ runId: run.id, name: suiteName }).returning();
        if (suite) suiteIds.set(suiteName, suite.id);
      }

      for (const result of input.run.results) {
        const stored = storableStatus(result.status, result.executed, executionId);
        await tx.insert(testResults).values({
          runId: run.id,
          suiteId: suiteIds.get(result.suite) ?? null,
          executionId: stored === 'PASSED' ? executionId : null,
          name: result.name,
          status: stored,
          durationMs: result.durationMs === null ? null : Math.round(result.durationMs),
          errorMessage: result.errorMessage,
        });
      }

      return run.id;
    });

    // Read the saved run back outside the transaction: the pool may hold a single
    // connection, and querying from inside would wait on the transaction forever.
    return this.toView(runId, input.projectId);
  }

  async list(organizationId: string, projectId: string, limit = 20): Promise<TestRunView[]> {
    const rows = await this.db
      .select()
      .from(testRuns)
      .where(and(eq(testRuns.organizationId, organizationId), eq(testRuns.projectId, projectId)))
      .orderBy(desc(testRuns.createdAt))
      .limit(limit);
    return Promise.all(rows.map((row) => this.toView(row.id, projectId)));
  }

  private async toView(runId: string, projectId: string): Promise<TestRunView> {
    const [run] = await this.db.select().from(testRuns).where(eq(testRuns.id, runId)).limit(1);
    if (!run) throw new Error('test run not found');
    const rows = await this.db.select().from(testResults).where(eq(testResults.runId, runId));
    const suites = await this.db.select().from(testSuites).where(eq(testSuites.runId, runId));
    const suiteNames = new Map(suites.map((suite) => [suite.id, suite.name]));
    return {
      id: run.id,
      projectId,
      kind: run.kind,
      status: run.status,
      counts: {
        PASSED: run.passed,
        FAILED: run.failed,
        SKIPPED: run.skipped,
        BLOCKED: run.blocked,
        NOT_RUN: run.notRun,
        INCONCLUSIVE: run.inconclusive,
      },
      durationMs: run.durationMs,
      environment: run.environment,
      browser: run.browser,
      startedAt: run.startedAt ? run.startedAt.toISOString() : null,
      endedAt: run.endedAt ? run.endedAt.toISOString() : null,
      results: rows.map((row) => ({
        id: row.id,
        name: row.name,
        suite: row.suiteId ? (suiteNames.get(row.suiteId) ?? null) : null,
        status: row.status,
        durationMs: row.durationMs,
        errorMessage: row.errorMessage,
      })),
    };
  }
}
