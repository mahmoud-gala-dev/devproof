# Phase 8 — client portal and analytics: progress

Status: slices landed on `feat/tour-studio-phase-8` (PR #11); the phase is not finished.

## Done

### Approval-bound publishing

`POST /tour-versions/:versionId/submit` is what asks for the `PUBLISH_TOUR` approval the spec
requires. The request is bound to the version's `content_hash`, so editing the tour after the
approval voids it exactly as it does for artifacts. `publishGate()` still refuses first: not
validated, not `PASSED`, or `PASSED` against other content.

A **recorded** publication carries its own flag. The submit route sets
`requestedChanges.recording = true` only when the request itself was made with mode `RECORDED`, and
`publish()` refuses a `RECORDED` publication whose approval does not carry it
(`RECORDING_NOT_APPROVED`, 409). Approving a live tour is not approving a recording.

The job type `TOUR_VALIDATE` was in `JOB_TYPES` but never in the `jobs` table's check constraint, so
queueing a validation died as a 500. Migration `0013_jobs_tour_validate_type.sql` adds it.

### Recording the run from the agent's own report

`POST /api/agent/jobs/:jobId/result` now writes the `tour_validations` row from the result the agent
already sends (version, hash, status, checks, reason, timestamps). Completing the job and becoming
publishable are the same event; a failure to record is logged instead of losing the agent's report.

### Portal API (`apps/api-server/src/routes/portal-api.ts`)

Four routes behind the same gate as portal files (`resolveToken` + `decideAccess` +
`portal_visits`):

- `GET /:token/tours` — publications that are not revoked **and** whose approval still covers the
  version's current hash. A tour edited after approval stops being listed.
- `GET /:token/tours/:tourId/config` — the steps the player runs.
- `POST /:token/tours/:tourId/sessions` — starts a session row.
- `POST /:token/tour-sessions/events` — appends events, capped at 500 per session
  (`MAX_EVENTS_PER_SESSION`). A session belonging to another portal is not found.

The session row holds no IP, no user-agent string, no cookie and no access id.

### Analytics

`GET /api/v1/tours/:id/analytics` counts starts, completions, average duration, failed interactions
and per-step abandonment from `tour_sessions` / `tour_events`. A tour with no sessions answers
`starts: 0, completionRate: null`, never a zero rate.

### Dashboard

- **Publish card** (`TourPublishCard`): portal + mode, request approval, publish, "published to" list
  with revoke. Choosing `RECORDED` draws the version's recording with the rrweb player **before** the
  request button opens, and says what the masking does and does not hide.
- **Analytics panel** (`TourAnalyticsCard`): the numbers above, with an explicit empty state.
- The validation row no longer prints the step number and the selector twice.

### Client portal

`apps/client-portal` lists the tours published to it (mode, step count) above the file sections, and
opening one runs it full-page inside the portal with back / next / finish, reporting `START`,
`STEP_VIEW` and `COMPLETE`. The overlay is opaque: the portal page does not show through it.

## Numbers

- `pnpm --filter "./packages/*" build`: 30 packages, exit 0.
- `pnpm --filter "./apps/*" build`: 4 apps, exit 0.
- Tests: **64 files, 507 passed, 5 skipped** —
  `packages` 38 files / 312 passed / 5 skipped,
  `apps/api-server` without the browser runs 17 files / 161 passed,
  the two end-to-end runs plus the UI tests 9 files / 34 passed.
- Browser checks, all with `pageErrors: []`:
  - `apps/dashboard/scripts/tour-validation-browser-check.mjs` (failed step, with its selector),
  - `apps/dashboard/scripts/tour-publish-browser-check.mjs` (live vs recorded; the request button is
    closed until the player draws, open afterwards; analytics panel shows 58%),
  - `apps/client-portal/scripts/tour-browser-check.mjs` (section, two steps, finish; overlay
    background computed as `rgb(11, 14, 20)`).

## End to end, for real

`apps/api-server/test/portal-tour.e2e.test.ts` boots the API on a real port over a real database,
serves the built portal page, and forwards `/api/portal` to the server. Chrome opens the link at
390px, runs the tour to the finish, and the analytics route then answers **one start, one
completion, rate 1**: the numbers come from the run, not from a stub.

`MAX_EVENTS_PER_SESSION` is covered: 500 events land across ten batches and the 501st is refused
with a 400.

## The real agent program

`apps/api-server/test/agent-validation.e2e.test.ts` serves a real page, pairs the agent binary with a
code, starts it as a process, queues a validation, and asserts the row is written from the agent's
own report — with status **PASSED**, all nine checks measured in the agent's browser.

Running it found two bugs that no unit test could have:

1. A step with no action stored `{}`, which the agent's strict payload schema rejected
   (`steps.0.expectedAction.type Required`), so every validation of such a tour came back BLOCKED.
   `validationPayload()` now sends `null` unless the step carries an action with a type.
2. The viewports never reached the agent: it reads the stored payload as-is, so the schema's
   defaults for `viewport` and `mobile` did not apply, and `mobile-layout` and `tooltips-visible`
   came back BLOCKED with `viewportSize: expected object, got undefined` on every run. The payload
   now carries both.

## Not verified
- `pnpm -r build` as a single command does not finish inside one command window here (it needs
  roughly 140s; a run with `--workspace-concurrency=8` still needed more than 115s). It was verified
  as the two filtered groups above, which together are exactly that command's coverage.
- The real-agent run (`apps/api-server/test/agent-validation.manual.ts`) is written but not green yet:
  it pairs the agent program, starts it, queues a validation and waits for the row. It needs more
  wall-clock time than one command window, and it has not been observed passing.
- The portal page was checked at 390px and at desktop width in Chrome; no other browser was used.

## What the recording masking does and does not hide

Verified: password values and the flagged element are hidden. Everything else the page showed —
visible text, images, other field values — is in the recording as it was, so a recording of a page
holding customer data is still sensitive. Publishing one to a client needs the explicit
`RECORDED` approval described above, and the publish card says this next to the preview.

## Open decisions

- Whether a recording preview must be *watched* (not merely drawn) before publishing is a policy
  question; today the requirement is that it is drawn.
- Per-step abandonment counts sessions whose `stepsSeen` stopped at that step; a session that never
  reported an event is counted at step 1. Worth revisiting with real traffic.
