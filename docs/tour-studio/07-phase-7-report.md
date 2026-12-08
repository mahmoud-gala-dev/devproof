# Phase 7 — tour validation engine: progress

Status: two slices landed on `feat/tour-studio-phase-7`; the phase is not finished.

## Done

### The checks (`packages/tour-validator`)

The nine checks the spec lists, each a function over a narrow `ValidationPage` handle, so every one
is unit-testable without Chrome:

1. `targets-exist` — each step's selector resolves on its own route.
2. `selectors-stable` — a selector matching more than one element fails with the count; one the
   scanner marked fragile fails too.
3. `routes-accessible` — each route answers below 400 without landing on a login page.
4. `interactions-work` — each declared click / input / navigation runs in the disposable context.
5. `navigation-order` — the walk from the first step to the last, in order.
6. `mobile-layout` — the same walk at 390x844, where a tooltip that overflows fails.
7. `tooltips-visible` — the tooltip is inside the viewport and nothing covers its centre point.
8. `no-sensitive-data` — no password value, no token-shaped string, no address outside the
   allow-list. A finding names the kind and the route, never the value.
9. `no-outdated-steps` — a step generated for another project version is reported as outdated.

`summarize()` applies the spec's rule: FAILED if any check failed, BLOCKED if any could not run,
PASSED only when every check passed or was skipped with a reason the summary carries. A check that
throws is recorded as BLOCKED with its error instead of disappearing from the report.

`selectors-stable` and `no-outdated-steps` return SKIPPED, not PASSED, when the steps carry no
provenance to judge: a tour whose steps were not generated from a scan cannot be called stable by
default.

### The run (`TOUR_VALIDATE`)

The job payload carries the steps it must check (`packages/agent-protocol`), so the agent never
fetches a tour the server did not hand it, and the API can bind the result to the content hash that
was checked. The Playwright page handle lives in `packages/tour-scanner/src/validation-page.ts`,
beside the scanner's own browser plumbing; the handler in
`apps/local-agent/src/handlers/tour-validate.ts` opens it, runs the nine checks and returns the full
check list with the summary.

The only thing the handle can write to the application under test is a step's own declared action,
and an input step types a disposable `validation@example.test`.

## Numbers

- `npx vitest run packages/tour-validator` — 28 passed.
- `npx vitest run packages/tour-scanner/test/validate.e2e.test.ts` — 3 passed in 11.8 s against the
  same five-route fixture the scanner uses, in real Chrome: seven checks PASSED, the two tooltip
  checks BLOCKED, a `.card` selector failing with "matches 2 elements", and the `/login` page
  failing `no-sensitive-data` with the password value absent from the detail.
- `pnpm -r build` — exit 0. `npx vitest run packages/tour-validator packages/tour-scanner packages/agent-protocol` — 6 files, 77 passed.

## Not done yet

- **The player is not mounted in a validation run**, so checks 6 and 7 report BLOCKED and a run can
  never come back PASSED. Mounting the player on the page is the next slice, and until it lands the
  publish gate cannot accept anything.
- No `tour_validations` row is written yet: the API route that enqueues `TOUR_VALIDATE`, answers 409
  when no agent is online, and stores the per-check array is not built.
- No UI: no validation status per version, no check table, no screenshot of the failing step.
- No publish gate on `content_hash`.
- No screenshot is captured for a failing step.
- The 90 s budget for a 10-step tour has not been measured.

## Decisions taken while building this slice

- **BLOCKED over a fake pass.** A tooltip check that cannot see a tooltip says so; a run without the
  player is BLOCKED overall. This is the difference between "not verified" and "verified", which the
  spec's acceptance criterion 4 turns on.
- **Provenance over assumption.** Fragility and staleness are judged only from what the step
  records. Missing provenance is SKIPPED with its reason, which the summary carries into the report.

## Added after this slice

The owner added four rules for recordings and publishing on 2 Dec (see
`09-security-and-privacy.md`, "Recordings: internal by default"): internal by default, a dead
portal link returns nothing, a full preview before publish, and a report that says what redaction
does and does not cover. None of them is implemented yet; they land with the phase 8 portal work,
and the phase 7 publish gate must not open a recording to a client before they do.
