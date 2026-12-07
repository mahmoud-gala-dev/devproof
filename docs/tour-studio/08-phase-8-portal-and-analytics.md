# Phase 8 — Client Portal integration and analytics

Status: spec.

## Goal

A client opens their portal, picks a tour, chooses Arabic or English, runs it with narration,
and the team sees real numbers about what happened — with no personal data collected.

## Depends on

Phase 1 (model), phase 7 (only validated versions may be published), phases 5 and 6 for narration
and modes.

## In scope

- **Publishing**: `POST /tour-versions/:id/submit` creates an approval of operation
  `PUBLISH_TOUR` (policy `MANDATORY` / `HIGH`, added in `packages/approvals/src/policy.ts`) bound
  to the version's `content_hash`. `POST /tour-versions/:id/publish` calls `verifyApproval()`,
  then writes `tour_publications`. A changed hash voids the approval exactly as it does for
  artifacts today.
- **Portal API** (`apps/api-server/src/routes/portal-api.ts`): `GET /:token/tours`,
  `GET /:token/tours/:tourId/config`, `POST /:token/tours/:tourId/sessions`,
  `POST /:token/tour-sessions/:id/events`. All of them reuse `decideAccess()` and record a
  `portal_visits` row with the same outcome vocabulary as every other portal route.
- **Portal UI** (`apps/client-portal`): an "Interactive Tours" section above the file sections,
  listing each published tour with its mode badge, language toggle, duration and step count; a
  player mount that runs full-page inside the portal (not an iframe of the customer app); pause,
  resume, repeat a step, restart, mute, and a completion screen.
- **Analytics**: `GET /api/v1/tours/:id/analytics` returns tour starts, completions, completion
  rate, average duration, per-step abandonment, failed interactions and the most viewed tours —
  each computed with SQL over `tour_sessions` and `tour_events`, with the query shown in the
  report so the number can be traced. Empty means zero sessions, never an estimate.
- **Dashboard**: a small analytics panel on the tour page, and a per-version "published to"
  list with revoke.

## Out of scope

A/B testing of tours, funnels across tours, exporting analytics.

## Tests

- Unit: completion rate is `completed / started` and is `null`, not `0`, when there are no
  sessions.
- Integration: publishing without an approval → `409`; publishing an unvalidated version →
  `409`; publishing after approval but with a changed hash → `409`.
- Integration: a revoked publication makes the portal return `404` for that tour while other
  tours stay available.
- Integration: events for a session that belongs to another portal are rejected.
- E2E: open a portal in Chrome, run a published tour to completion, and read the analytics
  endpoint to find exactly one start and one completion.
- Privacy test: the stored session row contains no IP, no user-agent string, no cookie value —
  asserted by reading the row.

## Acceptance criteria

1. A client sees only tours published to their portal, in the portal's language by default, with
   a working language switch.
2. A tour that was edited after approval disappears from the portal until re-approved and
   re-published — no stale version keeps serving.
3. Completion rate, average duration and per-step abandonment are computed from rows, and the
   analytics endpoint returns zeros/`null` for a tour with no sessions rather than invented
   numbers.
4. Revoking a publication takes effect on the next request, without a cache delay.
5. The session row and the event rows contain no IP address, no user-agent string and no
   personal data.
6. The portal page works with JavaScript-enabled Chrome at 390 px wide, in both directions.
7. `pnpm -r build` and `pnpm test` are green; the suite count before and after is in the report.

## Risks

- The portal is a separate origin from the API; the tour config route must be reachable from the
  portal's origin and must not widen CORS for `/api/v1`.
- Analytics volume: events are batched and indexed by `(tour_version_id, at)`; a cap per session
  (500 events) prevents a runaway client from filling the table.
