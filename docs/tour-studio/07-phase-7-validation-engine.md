# Phase 7 — Tour validation engine

Status: spec.

## Goal

Every tour is checked in a real browser before it can be published, and a tour that was not
checked is never shown as verified. This is the phase that decides whether the whole feature can
be trusted.

## Depends on

Phase 1 (model) and phase 2 (the scanner's browser plumbing and fences).

## Where it runs

Local agent, job type `TOUR_VALIDATE`. If no agent is paired and online, the API answers `409`
with the reason — the same behaviour `POST /projects/:id/test-runs` already has.

## The checks

Each check produces its own outcome (`PASSED` / `FAILED` / `SKIPPED` with a reason /
`BLOCKED`), stored in `tour_validations.checks` as an array. The overall status is `FAILED` if
any check failed, `BLOCKED` if the run could not execute, and `PASSED` only when every check
either passed or was explicitly skipped for a stated reason that the report lists.

1. **Target elements exist** — every step's selector resolves on its route.
2. **Selectors are stable** — a selector marked fragile by the scanner, or one that matches more
   than one element, fails with the count.
3. **Routes are accessible** — each route returns < 400 without a redirect to a login page.
4. **Expected interactions work** — for action steps, the declared interaction (click / type into
   a test field / navigation) can be performed in a disposable context.
5. **Navigation works** — the tour can move from step 1 to the last step in order, following the
   declared routes.
6. **Mobile layouts work** — the same run repeats at 390×844, and a tooltip that overflows the
   viewport fails.
7. **Tooltips remain visible** — the tooltip element is in the viewport and not covered by
   another element at its centre point.
8. **No sensitive data is exposed** — the DOM of each step contains no password field value, no
   token-shaped string and no email address outside the allow-list.
9. **No broken or outdated steps** — any step whose selector was generated against a different
   project version than the tour is pinned to is reported as outdated, not silently skipped.

## In scope

- `packages/tour-validator` (new): the checks as pure functions over an injected page handle, so
  each one is unit-testable without Chrome.
- The `TOUR_VALIDATE` handler in `apps/local-agent/src/handlers/tour-validate.ts`.
- A `tour_validations` row per run, with per-check detail and the agent id.
- UI: validation status per version, a check-by-check table with the failing selector and the
  screenshot of the failing step.
- Publish gate: `POST /tour-versions/:id/publish` refuses a version whose latest validation is
  not `PASSED`, or whose `content_hash` differs from the validated one (the same binding rule
  `verifyApproval()` already applies to artifacts).

## Out of scope

Visual-diff screenshot comparison, performance budgets, load testing.

## Tests

- Unit: each check against a fixture page that passes, and against one built to fail it.
- Unit: an outdated selector is reported as outdated, not as missing.
- Integration: publish a version whose validation is `BLOCKED` → `409`, nothing published.
- Integration: publish after a step edit (hash changed) → `409` until re-validated.
- E2E: a real Chrome run of a five-step tour against the fixture app, all nine checks recorded.

## Acceptance criteria

1. A tour with no validation run cannot be published; the API says which condition failed.
2. A tour validated at hash A and then edited to hash B cannot be published until re-validated.
3. Every check appears in the report with its own outcome; a `SKIPPED` check carries a reason and
   is visible in the UI, never counted as a pass.
4. A run with no Chrome is `BLOCKED`; the UI says "not verified", never "verified".
5. Editing one step invalidates the validation visibly, without a manual refresh.
6. The nine checks run in under 90 s for a 10-step tour against the fixture app.

## Risks

- A validation run touches a live application; on a production URL it could create data. The
  handler only performs interactions declared on the step, and the plan requires a sandbox URL
  for action steps on any project whose source is not localhost (decision D-5).
