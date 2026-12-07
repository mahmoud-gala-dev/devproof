import { resolveAuthorizedPath } from '@devproof/agent-protocol';
import { runBrowserChecks, runVitest, type TestRunResult } from '@devproof/qa-engine';
import type { ClaimedJob, JobResult } from '@devproof/agent-protocol';
import type { JobType } from '@devproof/shared-types';
import type { ExecutionContext, JobHandler } from '../executor.js';

const KIND_BY_TYPE: Record<string, TestRunResult['kind']> = {
  UNIT_TEST: 'UNIT',
  INTEGRATION_TEST: 'INTEGRATION',
  E2E_TEST: 'E2E',
  RESPONSIVE_TEST: 'RESPONSIVE',
};

/**
 * Test handlers. Unit and integration tests run the project's own Vitest; E2E and
 * responsive runs drive a real Chrome through playwright-core. Every path ends in
 * a recorded status: a run that could not execute is BLOCKED and never COMPLETED.
 */
function handlerFor(type: JobType): JobHandler {
  return {
    type,
    async run(job: ClaimedJob, context: ExecutionContext): Promise<JobResult> {
      const kind = KIND_BY_TYPE[type]!;
      const payload = job.payload as {
        folderPath?: string;
        baseUrl?: string;
        routes?: string[];
        viewports?: number[];
        testPath?: string;
        timeoutSeconds?: number;
        auth?: { loginPath?: string; email: string; password: string; emailSelector?: string; passwordSelector?: string; submitSelector?: string } | null;
      };

      let run: TestRunResult;
      if (kind === 'E2E' || kind === 'RESPONSIVE') {
        if (!payload.baseUrl) {
          return {
            outcome: 'BLOCKED',
            summary: `${type} needs a baseUrl for the running app`,
            errorCode: 'INVALID_PAYLOAD',
            errorMessage: 'baseUrl is required',
            result: {},
          };
        }
        run = await runBrowserChecks({
          baseUrl: payload.baseUrl,
          routes: payload.routes ?? ['/'],
          viewports: kind === 'RESPONSIVE' ? (payload.viewports ?? [320, 375, 768, 1024, 1440]) : [1440],
          kind,
          screenshotDir: `/tmp/devproof-artifacts/${job.projectId}/${kind.toLowerCase()}-${Date.now()}`,
          timeoutMs: payload.timeoutSeconds ? payload.timeoutSeconds * 1000 : undefined,
          auth: payload.auth ?? null,
        });
      } else {
        if (!payload.folderPath) {
          return {
            outcome: 'BLOCKED',
            summary: `${type} needs a folderPath`,
            errorCode: 'INVALID_PAYLOAD',
            errorMessage: 'folderPath is required',
            result: {},
          };
        }
        let authorized;
        try {
          authorized = await resolveAuthorizedPath(context.authorizedRoots, payload.folderPath);
        } catch (error) {
          return {
            outcome: 'BLOCKED',
            summary: `folder is not authorized on this agent: ${error instanceof Error ? error.message : String(error)}`,
            errorCode: 'PATH_NOT_AUTHORIZED',
            errorMessage: error instanceof Error ? error.message : String(error),
            result: {},
          };
        }
        context.log(`running ${kind} tests in ${authorized.absolute} with the project's own Vitest`);
        run = await runVitest({
          cwd: authorized.absolute,
          kind,
          testPath: payload.testPath,
          timeoutMs: payload.timeoutSeconds ? payload.timeoutSeconds * 1000 : undefined,
        });
      }

      const counts = run.results.reduce<Record<string, number>>((acc, result) => {
        acc[result.status] = (acc[result.status] ?? 0) + 1;
        return acc;
      }, {});
      const summary = `${kind}: ${run.status} - ${run.results.length} case(s) ${JSON.stringify(counts)}`;

      if (run.status === 'BLOCKED') {
        return {
          outcome: 'BLOCKED',
          summary: `${summary} (${run.blockReason ?? 'could not execute'})`,
          errorCode: 'TEST_BLOCKED',
          errorMessage: run.blockReason ?? 'test run could not execute',
          durationMs: Math.round(run.durationMs),
          result: { projectId: job.projectId, testRun: run },
        };
      }

      return {
        outcome: run.status === 'PASSED' ? 'COMPLETED' : 'FAILED',
        summary,
        errorCode: run.status === 'PASSED' ? undefined : 'TESTS_FAILED',
        errorMessage: run.status === 'PASSED' ? undefined : `${counts.FAILED ?? 0} failing case(s)`,
        durationMs: Math.round(run.durationMs),
        result: { projectId: job.projectId, testRun: run },
      };
    },
  };
}

export const testHandlers: JobHandler[] = (['UNIT_TEST', 'INTEGRATION_TEST', 'E2E_TEST', 'RESPONSIVE_TEST'] as JobType[]).map(handlerFor);
