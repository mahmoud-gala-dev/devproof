# Phase 4 report: the AI tour generator

Branch `feat/tour-studio-phase-4`, stacked on phase 3. PR 5 is a draft. Nothing merged, `main` untouched.

## What was built

| Piece | Where |
| --- | --- |
| Six kind profiles (purpose, tone, step budget, depth) | `packages/tour-generator/src/kinds.ts` |
| Reduced scan: 60 pages, 40 elements per page, no HTML and no values | `packages/tour-generator/src/reduce.ts` |
| Prompt builder, JSON-only answer, selectors copied verbatim | `packages/tour-generator/src/prompt.ts` |
| Strict parser and the evidence filter (`DROPPED_SELECTOR`, `DROPPED_ROUTE`, `MISSING_TITLE`, `OVER_BUDGET`) | `packages/tour-generator/src/parse.ts` |
| Cost estimate that uses the same `priceFor()` table as the usage row | `packages/tour-generator/src/estimate.ts` |
| `generateTourDraft`, BLOCKED when there is no provider | `packages/tour-generator/src/generate.ts` |
| `GENERATE_TOUR` operation and its prompt framing | `packages/ai/src/types.ts`, `packages/ai/src/assistant.ts` |
| `TOUR_GENERATE` cloud job, payload schema | `packages/agent-protocol/src/registry.ts`, `packages/shared-types/src/index.ts` |
| `jobs_type_check` widened for `TOUR_GENERATE`, `jobs_status_check` widened for `BLOCKED` | `packages/database/migrations/0009_tour_generate_job.sql` |
| The job itself: scan evidence, generation, new DRAFT version, dropped steps in the result | `apps/api-server/src/workflows/tour-jobs.ts` |
| `BLOCKED` outcome carried by the cloud runner | `apps/api-server/src/workflows/cloud-jobs.ts` |
| `GET .../tours/generation-preview` and `POST .../tours/:tourId/generate` | `apps/api-server/src/routes/v1/tours.ts` |
| "Generate a draft" panel with the scan preview, the estimate and the run result | `apps/dashboard/src/components/tour/GenerateCard.tsx`, `apps/dashboard/src/pages/Tours.tsx` |
| Tests | `packages/tour-generator/test/*`, `apps/api-server/test/tour-generate.test.ts`, `apps/dashboard/test/generate-card.test.tsx` |

## Decisions worth naming

- **A blocked generation is `BLOCKED`, not `FAILED`.** `JOB_STATUSES` gained
  `BLOCKED` and the migration widens the check constraint. Nothing failed when
  there is no key; the job simply could not do its work, and the product's own
  rule is that an unrun thing is never reported as a success. No `ai_usage` row
  is written, so nothing is charged.
- **The generator writes a new version, always.** It calls
  `TourService.createVersion` and then replaces the steps of the new DRAFT. A
  version in `PUBLISHED` or `APPROVED` is never touched; the test publishes a
  version, generates, and asserts the published row is unchanged and a new draft
  exists beside it.
- **The filter is the safety net, not the prompt.** The prompt asks for exact
  selectors, but the parser re-checks every one against the reduced scan and drops
  the rest with a reason. A weak model produces fewer steps, never wrong ones.
- **Arabic is never machine-translated.** Steps that come back without `ar` keep
  English and are listed in `missingArabic`; the panel says so per run.
- **The estimate cannot drift from the bill.** Both sides call `priceFor()`; the
  estimate feeds it estimated tokens, the usage row feeds it the provider's real
  counts. A model with no published price shows "pricing unavailable", never a
  guessed number.

## Tests

```
npx vitest run packages   →  30 files, 226 passed, 5 skipped (231)
npx vitest run apps       →  16 files, 138 passed (138)
pnpm -r build             →  all packages and apps built
```

Phase 3 was 41 files, 334 passed, 5 skipped (339). Now 46 files, 364 passed, 5
skipped (369).

- `packages/tour-generator/test/prompt.test.ts` (8): the prompt carries no raw
  HTML, no `hunter2` password value, no `someone@example.com`; the selectors are
  present verbatim inside the JSON; the system message demands JSON only and both
  locales; the budget of the chosen kind appears; the reduction drops values,
  forms and HTML and caps at 60 pages / 40 elements with `trimmed: true`.
- `packages/tour-generator/test/parse.test.ts` (7): an invented selector is
  dropped with `DROPPED_SELECTOR` and the real step survives; non-JSON throws
  `INVALID_JSON`; JSON without `steps` throws `NO_STEPS`; a route the scan never
  visited is `DROPPED_ROUTE`; a missing default-locale title is `MISSING_TITLE`;
  `missingArabic` lists exactly the steps without Arabic; an EXECUTIVE answer of 9
  steps keeps 5 and reports 4 `OVER_BUDGET`.
- `packages/tour-generator/test/estimate.test.ts` (3): the estimate equals
  `costUsd()` for the same tokens, an unknown model reports `costUsd: null`, and
  the basis names `priceFor(provider, model)`.
- `apps/api-server/test/tour-generate.test.ts` (7): the preview refuses to price
  anything while AI is off and never contains the form value; generation with no
  provider is `BLOCKED` / `NOT_CONFIGURED` with zero `ai_usage` rows and one
  version still; after a key is saved the preview prices with `priceFor()`; a
  fake transport produces version 2 in `DRAFT` with one step, the invented step in
  `dropped`, and an `ai_usage` row of 100/50 tokens priced at 0.000045; a
  `PUBLISHED` version 2 is untouched while version 3 is drafted; a non-JSON answer
  is `BLOCKED` / `INVALID_JSON`.
- `apps/dashboard/test/generate-card.test.tsx` (5, jsdom): the panel shows the
  scan, the model and `$0.000484` before the button is usable; it disables the
  button and says why when AI is off; it reports dropped steps and steps without
  Arabic; a blocked run shows `BLOCKED` with no dropped list; the framing select
  reports the pick.

## What was not verified

- **No real provider was called.** Every test uses a fake transport. The prompt
  was never sent to OpenAI or Gemini from this branch, so the real answer quality,
  the real token counts and the real cost of a generation are unmeasured.
- The generator was not run against a real `scan.json` from the local scanner; the
  fixture follows the scanner's `ScanResult` shape, and the API test stores it
  through the real artifact store.
- **The dashboard panel was not opened in a browser.** It is covered by jsdom
  component tests and the dashboard bundle builds; no screenshot of it exists.
- The preview endpoint returns the whole reduced page list capped only by the
  generator's own caps; a very large scan makes a large response (it is not
  paginated).
- `provider` can be chosen in the payload, but the panel does not expose a picker;
  it uses whichever provider is active.

## Earlier phases: still unfinished, now stated plainly

These were listed in the phase 3 report and are **deferred**, not done:

- The element picker inside the preview iframe (same-origin) is not built.
- Drag reordering is not driven by a real pointer in any test.
- The editor page has never been opened in a browser.
- Screenshot and audio attachment per step are not in the branch.
- The editor's own strings are English literals, not in the i18n dictionaries.
- "Create draft from this version" is not wired in the version history panel.
- The scanner's `probeInteractions` click loop is not wired to the job payload.
- The dashboard shows no scan state on the tour list. This phase narrows that gap:
  the generate panel shows the scan the generator would use (status, base URL,
  pages, elements, trimmed), but the tour list itself still does not.
