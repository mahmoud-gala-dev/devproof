# Phase 05 - QA Engine

Real test execution, real browser checks, and a status model where a test that
could not run is recorded BLOCKED and can never be read as a pass.

## What was built

| Piece | File |
| --- | --- |
| Status model, `summarize`, `runStatusFrom`, `blockedRun`, `storableStatus` | `packages/qa-engine/src/types.ts` |
| Vitest runner (runs the project's own Vitest, parses its JSON report) | `packages/qa-engine/src/vitest-runner.ts` |
| Browser runner (playwright-core + local Chrome, console errors, failed requests, overflow, screenshots) | `packages/qa-engine/src/browser-runner.ts` |
| Persistence into `test_runs`, `test_suites`, `test_results` (+ `job_executions`) | `packages/qa-engine/src/service.ts` |
| Agent handlers for `UNIT_TEST`, `INTEGRATION_TEST`, `E2E_TEST`, `RESPONSIVE_TEST` | `apps/local-agent/src/handlers/tests.ts` |
| API `GET /projects/:id/tests`, `GET /projects/:id/tests/:runId` | `apps/api-server/src/routes/v1/tests.ts` |
| Strict per-type test payloads (no shell command field exists) | `packages/agent-protocol/src/registry.ts` |

## The BLOCKED rule

`storableStatus(status, executed, executionId)` is the only path to a stored
status. PASSED survives only when the case executed inside a recorded
`job_executions` row; otherwise it degrades to INCONCLUSIVE. The database backs
this up: `test_results_passed_requires_execution` refuses a PASSED row without
an execution id.

A unit test proves the rule over every combination of status, executed flag and
execution id (`packages/qa-engine/test/qa.test.ts`):

```
pnpm vitest run packages/qa-engine
 ✓ packages/qa-engine/test/qa.test.ts (5 tests) 2438ms
   ✓ database guard > refuses a PASSED test_results row without an execution id 2430ms
 Test Files  1 passed (1)
      Tests  5 passed (5)
```

## Real runs, through the agent

Command: API on :4000, agent paired as `demo-workstation`, folder
`/downloads/devproof` authorized, jobs enqueued over HTTP, agent `start --once`.

### UNIT_TEST - the project's own Vitest

```
claimed UNIT_TEST (2453b717-343f-41ac-ae20-5e751e1e832e)
  running UNIT tests in /downloads/devproof with the project's own Vitest
reported COMPLETED: UNIT: PASSED - 12 case(s) {"PASSED":12}
UNIT PASSED {'PASSED': 12, 'FAILED': 0, 'SKIPPED': 0, 'BLOCKED': 0, 'NOT_RUN': 0, 'INCONCLUSIVE': 0} 963 ms local-vitest
    password hashing verifies a correct password and rejects a wrong one PASSED 121 ms
    password hashing produces a different hash for the same password (unique salt) PASSED 139 ms
    tokens creates pairing codes from an unambiguous alphabet PASSED 0 ms
```

### RESPONSIVE_TEST - real Chrome, five viewports

```
claimed RESPONSIVE_TEST (f4d5c3e5-2cf4-422e-8830-201e0f6637db)
reported FAILED: RESPONSIVE: FAILED - 5 case(s) {"FAILED":5}
RESPONSIVE FAILED {'PASSED': 0, 'FAILED': 5, ...} 12605 ms local-browser:http://127.0.0.1:5173 chrome
    / @ 320px FAILED 2061 ms 2 console error(s): Failed to load resource: 404 | Failed to load resource: 401
    / @ 375px FAILED 1706 ms 1 console error(s): ... 401 (Unauthorized); 1 failed request
    / @ 768px FAILED 1950 ms 1 console error(s): ... 401 (Unauthorized); 1 failed request
    / @ 1024px FAILED 1653 ms ... 401
    / @ 1440px FAILED 1824 ms ... 401
```

The runner worked; the app under test failed the check. The dashboard was opened
by a fresh browser with no session, so its API calls return 401, and at 320px one
asset 404s. That is a real finding, recorded as FAILED, not smoothed over. Five
screenshots were written for the run
(`/tmp/devproof-artifacts/<project>/responsive-*/root-{320,375,768,1024,1440}.png`).

### UNIT_TEST with no Vitest in the project - BLOCKED

```
claimed UNIT_TEST (4e1f6511-f4a3-4a39-9001-72afc039eeb1)
  running UNIT tests in /downloads/empty-proj with the project's own Vitest
reported BLOCKED: UNIT: BLOCKED - 1 case(s) {"BLOCKED":1} (Vitest is not installed in this project (no node_modules/vitest))
UNIT BLOCKED {'PASSED': 0, 'BLOCKED': 1, ...} 0 ms local-vitest
    unit suite BLOCKED None ms Vitest is not installed in this project (no node_modules/vitest)
```

The job itself is reported BLOCKED, so the queue never shows it as completed.

## Two bugs the real runs found

1. `durationMs` from Vitest is fractional (`2.74`) and the column is integer -
   the report endpoint 500'd until durations were rounded.
2. The save read the run back inside its own transaction, which deadlocked on a
   single-connection pool. Reads now happen after the commit.

Both were only visible because the runs were real.

## Not done in this phase

- The dashboard has no Testing view yet; runs are readable over the API
  (`GET /projects/:id/tests`) but not rendered in the UI.
- `SCREENSHOT_CAPTURE` and `VIDEO_RECORDING` belong to Phase 06.
