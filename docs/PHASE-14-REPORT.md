# Phase 14 - Advanced job orchestration and the delivery workflow

Date: 2026-12-07

## BUILT

- `packages/workflows`: the `PROJECT_DELIVERY` definition (ten ordered steps), a pure planner (`planWorkflow`) and a resumable runner (`WorkflowService.create / list / view / run / retry`). The planner refuses to call a delivery complete while a required step is open, and refuses to run a step before its dependencies are completed.
- The ten steps: verify project version, verify test results, collect screenshots, collect video recordings, generate documentation, generate report, prepare client presentation, request human approval, publish approved content, generate delivery URL.
- `apps/api-server/src/workflows/delivery-handlers.ts`: every step wired to real data - project versions, the latest test run and its counts, stored artifacts by kind, the documentation generator, the report builder, the approvals service, and the portal service.
- `apps/api-server/src/workflows/cloud-jobs.ts`: server-executed job types that run in process and never reach a local agent.
- API: `POST /api/v1/projects/:id/workflows`, `GET /api/v1/projects/:id/workflows`, `GET /api/v1/workflows/:id`, `POST /api/v1/workflows/:id/run`, `POST /api/v1/workflows/:id/steps/:key/retry`.
- Job engine: six new types (`DOCUMENTATION_GENERATION`, `REPORT_GENERATION`, `AI_ANALYSIS`, `ARTIFACT_SYNC`, `PORTAL_PUBLICATION`, `NOTIFICATION_DELIVERY`) with strict payload schemas in the agent-protocol registry, `executionEnvironment` on enqueue, and a claim query that only ever returns `LOCAL` jobs to agents.
- Dashboard: `/workflows` page (run list, ten step rows with status, detail, error and per-step retry), sidebar entry, English and Arabic labels.
- Migrations: `0005_large_paibok.sql` (workflows + workflow_steps columns, additive only) and `0006_cloud_job_types.sql` (the job type check constraint widened).

## RAN

```
npx tsc -p packages/workflows/tsconfig.json        -> clean
npx tsc -p apps/api-server/tsconfig.json --noEmit  -> clean
npx tsc -p apps/dashboard/tsconfig.json --noEmit   -> clean
npx vitest run                                     -> 28 files, 219 tests passed
```

Live run in the app (API on :4000, dashboard on :5173, local agent completing the evidence jobs):

```
login=200
project=f1fbbdee-4a05-44d9-85fe-78d8aa1dd902
version=409                      (v1.0.0 already recorded from an earlier phase)
analysis=201 unit=201 screenshot=201 video=201
tests: UNIT PASSED {'PASSED': 12, 'FAILED': 0, ...}
artifacts: {'VIDEO': 2, 'SCREENSHOT': 10, 'REPORT': 1}

status: WAITING_APPROVAL | deliveryComplete: False
  1 verify_project_version -> COMPLETED | version v1.0.0 recorded (1 total)
  2 verify_test_results -> COMPLETED | latest UNIT run: 12 passed, 0 failed
  3 collect_screenshots -> COMPLETED | 10 screenshot artifact(s) collected
  4 collect_video_recordings -> COMPLETED | 2 video artifact(s) collected
  5 generate_documentation -> COMPLETED | TECHNICAL:UPDATED FUNCTIONAL:UPDATED DEVELOPER:UPDATED CLIENT:UPDATED
  6 generate_report -> COMPLETED | report generated (4831 bytes), readiness NOT_READY
  7 prepare_client_presentation -> COMPLETED | 14 client-visible artifact(s): REPORT 2, VIDEO 2, SCREENSHOT 10; not present: DOCUMENT
  8 request_human_approval -> WAITING | approval 0e12090b requested for 14 artifact hash(es)
  9 publish_approved_content -> PENDING
 10 generate_delivery_url -> PENDING

approve=200
status: COMPLETED | deliveryComplete: True
  8 request_human_approval -> COMPLETED | approval 0e12090b covers all 14 artifact hash(es)
  9 publish_approved_content -> COMPLETED | 14 artifact(s) published to portal 0eb825d6
 10 generate_delivery_url -> COMPLETED | delivery url /p/yy90CmyvHF3TvjUjKhw-EiYnpGs9D4Tw expires 2027-01-06
```

Screenshots: `docs/screenshots/workflows-waiting.png` (steps 1-7 completed, step 8 waiting, 9-10 pending, "delivery not complete") and `docs/screenshots/workflows-complete.png` (10/10 completed, "delivery complete", the published portal id and the delivery URL).

## PROVEN

- A delivery run walks all ten steps against real stored evidence and stops at the human approval gate; `deliveryComplete` stays false while a required step is open (screenshot + API output).
- Approval binds to content hashes. A screenshot added after approval makes the publish step FAIL with `NOT_APPROVED`, and the run reports `status: FAILED, deliveryComplete: false`; removing the uncovered artifact lets the same step resume to COMPLETED (`apps/api-server/test/workflows.test.ts`).
- A failed step blocks every dependent step with the reason `blocked by <step>`, and retrying the failed step resumes the run from there rather than restarting it (package test + API test).
- The workflow is invisible to another organization (404).
- Server-executed job types run in process: `NOTIFICATION_DELIVERY` writes an inbox row, `ARTIFACT_SYNC` records one sync entry per artifact (`result.synced: 1`, row state `SYNCED`), `AI_ANALYSIS` with no provider FAILS with "not configured" and the job is recorded FAILED, and a QUEUED `CLOUD` job is never handed to a paired agent (claim returns nothing, the job stays QUEUED with 0 attempts) - `apps/api-server/test/cloud-jobs.test.ts`.

## NOT DONE

- No scheduler: a run advances when someone calls `POST /workflows/:id/run` or retries a step. There is no background tick that resumes waiting runs on its own.
- Steps run in the request; a slow step (report generation, publication) holds that request open. There is no queue between the workflow and its steps.
- `ARTIFACT_SYNC` records sync state for stored artifacts; it does not push bytes anywhere, because no remote object store is configured here.
- The delivery URL appears in the step detail only; the dashboard has no copy button or link.
- Workflows can be created and run per project, but the dashboard offers no approval action - approving still happens in the Approval Center.

## ARTIFACTS

- `packages/workflows/**`, `apps/api-server/src/workflows/**`, `apps/api-server/src/routes/v1/workflows.ts`, `apps/api-server/test/workflows.test.ts`, `apps/api-server/test/cloud-jobs.test.ts`, `apps/dashboard/src/pages/Workflows.tsx`, `packages/database/migrations/0005_large_paibok.sql`, `packages/database/migrations/0006_cloud_job_types.sql`.
- Screenshots in `docs/screenshots/workflows-waiting.png` and `docs/screenshots/workflows-complete.png`.
