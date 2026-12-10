# Phase 1 — Tour model, migration, and the Driver.js player

Status: spec. Implementation starts only after this document is agreed.

## Goal

A tour exists as data, survives a migration on an existing database, and plays in a browser
from a JSON config with no server round trip per step. A person can create a tour by hand —
no AI, no scanner — and watch it run.

## Depends on

Nothing. This phase is the floor every other phase stands on.

## In scope

- Ten `tour_*` tables in `packages/database/src/schema.ts` and migration `0007_tour_studio.sql`.
- New enums in `packages/shared-types/src/index.ts`; `AUDIO` artifact kind; `PUBLISH_TOUR`
  approval operation; `tours:read` / `tours:write` / `tours:publish` capabilities in
  `packages/authentication/src/rbac.ts` (OWNER/ADMIN all, DEVELOPER read+write, REVIEWER read,
  CLIENT read).
- `packages/tour-core`: the canonical tour JSON shape, `contentHash()`, and the pure validation
  rules (a step must have a route and either a selector or an explicit full-page step).
- `packages/tour-player`: React wrapper over Driver.js with the behaviour listed in
  `00-INTEGRATION-PLAN.md` section 7, minus narration.
- `apps/api-server/src/routes/v1/tours.ts`: create, read, list, patch, new version, replace steps
  (with `expectedContentHash` precondition).
- `apps/dashboard/src/pages/Tours.tsx`: list per project, create, status, step count, last
  validation. Nav entry in `components/layout/Sidebar.tsx`, strings in `lib/i18n.tsx` for `en`
  and `ar`.
- A `driver.js` dependency in `packages/tour-player` only — not in the dashboard or the portal.

## Out of scope

Scanning, AI generation, narration, recorded demos, validation, portal publication, analytics.

## Tests

- Unit (`packages/tour-core/test`): canonical hashing is stable across key order; a step without
  a target is rejected; a step with an unknown kind is rejected; locale fallback picks the default.
- Unit (`packages/tour-player/test`): the controller advances, pauses, resumes, restarts and
  reports an abandon; keyboard handlers; RTL direction produces `dir="rtl"` on the tooltip.
- Integration (`apps/api-server/test/tours.test.ts`): create → version → steps → read back; the
  stale-hash precondition returns `409`; a user from another organization gets `404`, not `403`;
  a `REVIEWER` cannot write; a `CLIENT` role cannot reach `/api/v1` at all.
- Migration: `pnpm db:migrate` against a `./data/pg` created at `0006`, then again (idempotent).
- E2E (`apps/api-server/test/tour-player.e2e.test.ts`): serve a fixture HTML page, play a
  three-step tour in Chrome via `playwright-core`, assert the spotlight lands on the right
  element at each step and that the final event fires. Skipped-with-reason when no Chrome is
  found, exactly like `qa-engine`'s browser cases.

## Acceptance criteria

1. `pnpm -r build` and `pnpm test` are green; the suite count is reported before and after.
2. `pnpm db:migrate` on a database created at `0006` succeeds, and `tour_*` tables appear; no
   existing row in any pre-existing table changes (checked by counting rows before and after).
3. `GET /api/v1/projects/:id/tours` returns an empty list for a fresh project and `404` for a
   project in another organization.
4. Creating a tour on a project with no `project_versions` row is refused with a message naming
   that reason, and nothing is written.
5. Two people editing the same version: the second `PUT .../steps` with a stale
   `expectedContentHash` returns `409` and does not overwrite.
6. A three-step tour played in Chrome reaches step 3, and the player's `complete` event fires
   once; the E2E test asserts it from the DOM, not from a mocked callback.
7. The player works with `dir="rtl"`, and the tooltip's arrow and controls are mirrored.
8. Keyboard-only: Tab reaches Next, Escape closes the tour, arrows move between steps.
9. With the network offline after the config is loaded, a tour still plays to the end.
10. No new dependency is added to `apps/dashboard` or `apps/client-portal` in this phase.

## Risks

- Driver.js's DOM manipulation can fight React's reconciliation on the dashboard preview page.
  Mitigation: the player renders into a portal node it owns and never into a React-managed
  subtree.
- `expectedContentHash` is a new concurrency pattern in this codebase; it is unit-tested before
  the editor (phase 3) depends on it.

## Definition of done

The suite is green, the migration is applied to a copy of the existing database, a hand-made
tour plays in Chrome, and `docs/tour-studio/01-phase-1-report.md` records the commands and their
real output.
