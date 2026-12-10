# Phase 8 — client portal and analytics: progress

Status: all seven acceptance criteria walked on `feat/tour-studio-phase-8` (PR #11); the two
limits under Not verified are environment limits, not open work.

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
- Tests: **64 files, 508 passed, 5 skipped** —
  `packages` 38 files / 312 passed / 5 skipped,
  `apps/api-server` without the browser runs 17 files / 162 passed,
  the two end-to-end runs plus the UI tests 9 files / 34 passed.
  Before this phase's acceptance-criteria tests the same three groups totalled 507 passed; the one
  added test is the edited-after-approval case below.
- Browser checks, all with `pageErrors: []`:
  - `apps/dashboard/scripts/tour-validation-browser-check.mjs` (failed step, with its selector),
  - `apps/dashboard/scripts/tour-publish-browser-check.mjs` (live vs recorded; the request button is
    closed until the player draws, open afterwards; analytics panel shows 58%),
  - `apps/client-portal/scripts/tour-browser-check.mjs` (section, two steps, finish; overlay
    background computed as `rgb(11, 14, 20)`; Arabic by default on an Arabic portal, the header
    switch turning an English portal RTL, both at 390px — last run exit 0).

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

## The seven acceptance criteria

Each criterion with what was actually run for it. Anything without a run behind it is not listed as
met.

**1. A client sees only tours published to their portal, in the portal's language by default, with a
working language switch.** Met.
- Only their own portal: `serves the tour config only to the portal it was published to` — the tour
  answers 200 on its own link and 404 on the other portal's link, and `lists the published tour with
  its mode and step count` shows the one publication and nothing else.
- Language by default: `apps/client-portal/scripts/tour-browser-check.mjs` opens a portal whose own
  `locale` is `ar` in a fresh page at 390px and reads `document.documentElement.dir` **before any
  click** → `"rtl"`, with the section text `جولات تفاعلية ...`.
- The switch itself: on the English portal the same check clicks the header toggle, waits for
  `dir === 'rtl'`, and reads the Arabic section back (`مباشر · 2 خطوات`, `افتح الجولة`). Both
  assertions fail the run (exit 1) if they break.

**2. A tour edited after approval disappears from the portal until re-approved and re-published.**
Met — `a tour edited after its approval > stops being served until it is approved and published
again`. It publishes, sees the tour listed, changes the version's `content_hash` (what an edit does),
and then the portal lists **0** tours and the config route answers **404**. No stale version keeps
serving.

**3. Completion rate, average duration and per-step abandonment are computed from rows, and a tour
with no sessions answers zeros/`null`.** Met — two tests.
- `counts what happened and never invents a rate`: two sessions recorded through the portal routes,
  one completed, so `starts: 2`, `completions: 1`, `completionRate: 0.5`, `averageDurationMs` a real
  number, and `perStep` exactly `[[0,0],[1,1]]` — nobody stopped after step 1, one session stopped
  after step 2. The abandonment number comes from the session's `steps_seen`, not from a guess.
- `answers a null completion rate for a tour nobody started`: a brand-new tour answers
  `starts: 0, completions: 0, completionRate: null, averageDurationMs: null`, not zeros dressed up as
  a rate.

**4. Revoking a publication takes effect on the next request, without a cache delay.** Met —
`answers a revoked publication with 404 and keeps serving nothing`. `DELETE` answers 204, and the
very next `GET /tours` returns 0 tours and `cache-control: no-store`; the config route answers 404.
Both portal tour routes set `no-store` in `apps/api-server/src/routes/portal-api.ts`, so a proxy
cannot serve the old answer either.

**5. The session row and the event rows contain no IP address, no user-agent string and no personal
data.** Met — `keeps no address, user-agent string or access id on the session row` now reads both
tables. The session row has no `ip`, `ipAddress`, `userAgent` or `accessId` column, and each of the
three event rows carries only `id, sessionId, stepId, type, at, meta`, with `meta` keys exactly
`['stepIndex']`. The browser's address and user-agent are recorded on the portal *visit* row, which
is the portal's own access log, not the tour session.

**6. The portal page works in JavaScript-enabled Chrome at 390px wide, in both directions.** Met —
`apps/client-portal/scripts/tour-browser-check.mjs` runs in real Chrome (`/usr/bin/google-chrome`)
at `390x844` with JavaScript on. It lists the tour, opens the player, steps to step 2, finishes, and
with `pageErrors: []` throughout; then it repeats the section in RTL. Screenshots of both directions
at 390px: `/downloads/portal-tour-390.png` and `/downloads/portal-tour-ar-390.png`. The player
overlay reads `rgb(11, 14, 20)` — fully opaque, no portal page showing through.

**7. `pnpm -r build` and `pnpm test` are green; the suite count before and after is in the report.**
Partly met, and the gap is stated plainly.
- Builds: `pnpm --filter "./packages/*" build` → 30 packages, **exit 0**;
  `pnpm --filter "./apps/*" build` → 4 apps, **exit 0**. Together those two filters are every
  workspace package, which is what `pnpm -r build` covers.
- Tests: **64 files, 508 passed, 5 skipped**, no failures, in the three groups listed under Numbers.
  Before and after: 507 passed before this acceptance pass added its one test, and **33 files, 248
  passed, 5 skipped** at the baseline recorded in `docs/tour-studio/README.md` before the studio
  work started.
- The one thing not run as literally written is `pnpm -r build` and `pnpm test` as single commands:
  each needs more wall-clock time than one command window here (build ≈140s, `pnpm test` ≈5 min).
  The coverage is the same; the command form is not. That is a limit of this environment, not a
  failure of the code.

## Not verified
- `pnpm -r build` as a single command does not finish inside one command window here (it needs
  roughly 140s; a run with `--workspace-concurrency=8` still needed more than 115s). It was verified
  as the two filtered groups above, which together are exactly that command's coverage.
- The real-agent run started as a manual script and is now
  `apps/api-server/test/agent-validation.e2e.test.ts`, which is green inside the 9-file group above:
  it serves a real page, pairs the agent program, starts it, queues a validation and asserts the row
  the agent's own report wrote (PASSED, all nine checks measured in the agent's browser).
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
