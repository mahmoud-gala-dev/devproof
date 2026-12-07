# Phase 4 — AI tour generator

Status: spec.

## Goal

Draft a tour from real evidence. Every step the generator writes must point at an element that
exists in `scan.json`, or the step is dropped and reported — the model never gets to invent a
feature.

## Depends on

Phase 2 (scan evidence), phase 1 (model). Uses `packages/ai` as it stands: `AiService`,
`AI_OPERATIONS`, encrypted provider keys, usage and cost.

## In scope

- `packages/tour-generator` (new): prompt construction from a *reduced* scan (titles, routes,
  accessible names, roles — no raw HTML, no screenshots, no redacted values), response parsing
  into `tour_steps`, and a post-filter that drops any step whose `selector` is absent from the
  scan and records the drop with a reason.
- Six tour kinds with their own framing: executive, admin, employee training, customer,
  technical, sales — different step budgets, different tone, different depth. The prompt says
  what each kind is for; the code does not pretend one prompt fits all.
- Bilingual output: the model is asked for `en` and `ar` in one pass; if Arabic is missing, the
  step keeps English and the UI says so — no machine translation is invented.
- `TOUR_GENERATE` as a cloud job (`cloud: true`), executed in `apps/api-server/src/workflows/tour-jobs.ts`,
  recording `ai_usage` with the real token counts returned by the provider.
- A new `AI_OPERATIONS` value `GENERATE_TOUR` and its price mapping in `packages/ai/src/pricing.ts`.
- UI: "Generate a draft" on a version, with the kind picker, the locale picker, a preview of what
  will be sent (the reduced scan), and the cost estimate from `priceFor()` before spending.

## Out of scope

Narration (phase 5), validation (phase 7). The generator cannot overwrite an existing version:
it always writes into a new draft version.

## Tests

- Unit: prompt contains no raw HTML and no value from a password field; a step whose selector is
  missing is dropped with a reason; a response that is not valid JSON fails cleanly.
- Unit: with a mocked provider returning a step for an element that does not exist, the result
  contains zero such steps and one `DROPPED_SELECTOR` record.
- Integration: `TOUR_GENERATE` with no configured provider → job `BLOCKED` with
  `NOT_CONFIGURED`, no `ai_usage` row, no charge.
- Integration: with a fake transport returning a valid draft, `ai_usage` records the provider's
  own token counts, and the tour version is created in `DRAFT`.

## Acceptance criteria

1. Generating from a scan of the fixture app produces only steps whose selectors exist in that
   scan; the test asserts every selector against the scan JSON.
2. A generation request with no provider configured is `BLOCKED` and writes no usage row.
3. The cost shown before generation equals `priceFor()` for the chosen model and the estimated
   token count; the recorded cost after generation uses the provider's real usage.
4. Arabic output is either present per step or explicitly absent; no step contains a
   half-translated mix that the UI presents as complete.
5. Generation never mutates a `PUBLISHED` or `APPROVED` version.
6. The prompt payload sent to the provider contains no form values, no emails and no tokens —
   asserted by a test on the recorded request body.

## Risks

- Cost: a large scan could produce a large prompt. Mitigation: the reduced scan is capped
  (60 pages, 40 elements per page) and the estimate is shown first.
- Model quality varies by provider; the post-filter makes a weak model produce fewer steps, not
  wrong ones.
