# Phase 1 report: the tour model and the player

Branch `feat/tour-studio-phase-1`. Nothing merged; `main` is untouched at `7c615eb`.

This phase builds the part of the Tour Studio that needs no key and no decision:
the data model, the version binding, the service and API, the dashboard screen,
and the Driver.js player. TTS, the scanner and analytics are out of scope and
were not started.

## What was built

| Piece | Where | Notes |
| --- | --- | --- |
| Tour model | `packages/database/src/schema.ts`, migration `0007_tour_studio.sql` | 10 tables: tours, tour_versions, tour_steps, tour_branches, tour_scan_runs, tour_validations, tour_publications, tour_sessions, tour_events, tour_narrations |
| Shared vocabulary | `packages/shared-types` | tour kinds, statuses, step kinds, locales, event types; `AUDIO` artifact kind; `PUBLISH_TOUR` approval operation |
| Rules and hashing | `packages/tour-core` | `validateTour`, canonical JSON, `contentHash`, `pickLocale` |
| Service | `packages/tour-manager` | create, list, get, update, new draft, replace steps, player config |
| API | `apps/api-server/src/routes/v1/tours.ts` | 8 routes under `/api/v1` |
| Permissions | `packages/authentication`, `packages/approvals` | `tours:read/write/publish`; publishing a tour is a MANDATORY approval |
| Player | `packages/tour-player` | Driver.js host, framework-free controller, React wrapper |
| Dashboard | `apps/dashboard/src/pages/Tours.tsx` | list, create, step editor, en + ar strings |

## The version binding

Every tour version points at a `project_versions` row, which is `NOT NULL`.
Creating a tour on a project that has no version answers `409` with a message
that says what to do, and writes nothing. A tour cannot float free of a build.

## Non-destructive migration

`0007_tour_studio.sql` is additive: 10 `CREATE TABLE`, their foreign keys, and
two check constraints widened in place:

```
ALTER TABLE "approvals" DROP CONSTRAINT "approvals_operation_check";
ALTER TABLE "artifacts" DROP CONSTRAINT "artifacts_kind_check";
...
ADD CONSTRAINT "approvals_operation_check" CHECK (... , 'PUBLISH_TOUR')
ADD CONSTRAINT "artifacts_kind_check" CHECK (... , 'AUDIO', ...)
```

Both new lists are supersets of the old ones, so no existing row can fail.

### A defect found in the migration chain

`pnpm db:generate` refused to run before this branch:

```
Error: [migrations/meta/0005_snapshot.json, migrations/meta/0006_snapshot.json]
are pointing to a parent snapshot: ... which is a collision.
```

`0006_snapshot.json` had been copied from `0005` (same `id`, same `prevId`) and
never recorded the job-type widening that `0006_cloud_job_types.sql` applies, so
no migration could be generated after it. The fix is metadata only: `0006` gets
its own id, its parent is `0005`, and its `jobs_type_check` matches the SQL that
was already applied. No applied SQL changed.

## Test results

`pnpm -r build` then the suite, split because the whole run is longer than one
command may take:

```
npx vitest run packages   →  24 files, 177 passed, 5 skipped (182)
npx vitest run apps       →  13 files, 116 passed (116)
```

Before this branch: 33 files, 248 passed, 5 skipped (253). After: 37 files, 293
passed, 5 skipped (298).

The new tests:

- `packages/tour-core/test/tour-core.test.ts` (16) — validation rules, canonical
  hashing stability, locale fallback.
- `packages/tour-player/test/controller.test.ts` (12) — start, next, previous,
  skip, restart, pause, resume, stop, action-step waiting, timeout, unsupported.
- `apps/api-server/test/tours.test.ts` (11) — the version binding, stale-hash
  conflict, invalid tour naming its step, draft-only editing, new draft copies
  steps, other-organization 404, reviewer read but not write, player config.
- `packages/tour-player/test/player.e2e.test.ts` (6) — a real Chrome through
  `playwright-core`, the built player on a fixture page: first step renders,
  three steps advance to completion with `STEP_VIEW` ×3 and `COMPLETE`, Previous
  goes back, the live region carries the step, Escape closes, Arabic mirrors the
  progress counter reads `1 / 3` with an LTR direction, and the Arabic popover
  starts from the right while the English one starts from the left. Skipped with
  a reason when no browser is installed.

## Two bugs the browser test caught

Both would have shipped invisible:

1. Navigation buttons had no size. `showButtons: []` makes Driver.js hide its own
   footer, and the player's buttons were appended into that hidden footer. Every
   click timed out against a zero-size element. The footer is now shown explicitly.
2. In Arabic the counter read `3 / 1`: the bidi algorithm reorders "1 / 3" inside
   an RTL paragraph. The counter is now an isolated LTR run, and the popover
   itself is aligned to the right in Arabic, which Driver.js does not do on its
   own.
3. The player's entry pulled `node:crypto` into a browser bundle, because it
   imported the whole `@devproof/tour-core` index and that index exports the
   hashing module. `@devproof/tour-core/player` is now a browser-safe entry with
   the types and the locale helper only.

The controller also gained one fix: after an action step's wait timed out, the
next press waited the full timeout again instead of moving on. A client could be
trapped on a step the host cannot observe.

## What was not verified

- No real product page was toured. The player was proven on a fixture page.
- The dashboard screen was built and typechecked and the production bundle
  builds; it was not opened in a browser and its step editor was not exercised
  by hand.
- Nothing was run against Postgres; tests use the in-memory PGlite database.
- TTS, the scanner and analytics are not started, as instructed.
- The five open decisions in `10-open-decisions.md` are still open; none of them
  blocks this phase.
