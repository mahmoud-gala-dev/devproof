# Phase 5 report: voice narration (server side)

Branch `feat/tour-studio-phase-5`, stacked on phase 4. PR 6 is a draft. Nothing merged.

## Decision taken without asking

D-2 asked which provider speaks. Taken as: the existing OpenAI key, an
OpenAI-compatible `/audio/speech` endpoint, model `tts-1`, voice `alloy` by
default, per-locale voice overridable in the job payload. It is the key the user
already has, so nothing new to configure; Gemini speech is behind the same
interface and can be added later without touching callers.

## What was built

| Piece | Where |
| --- | --- |
| `synthesizeSpeech`: bytes, mime, characters, and the same outcome vocabulary as the chat adapters, with the key redacted from every message | `packages/ai/src/narration.ts` |
| `AiService.speech`, so a caller never touches the decrypted key | `packages/ai/src/service.ts` |
| `audio/` accepted by the artifact store (it was rejected before) | `packages/storage/src/types.ts` |
| `narrationScriptHash` and `isNarrationStale`, normalised so a newline does not invalidate paid audio | `packages/tour-core/src/narration.ts` |
| Narration list with a computed stale flag, and a record call that replaces the audio, not the script | `TourService.narrations` / `recordNarration` |
| Replacing steps carries narration across by position and locale, and drops it when the script changed | `TourService.replaceSteps` |
| `TOUR_NARRATE` cloud job: reads the scripts from the steps, one artifact and one row per step and locale, skips clips already current, stops and reports `BLOCKED` on a key or quota failure | `apps/api-server/src/workflows/narration-jobs.ts` |
| `GET /api/v1/tour-versions/:versionId/narrations`, `POST /api/v1/projects/:projectId/tours/:tourId/narrate` | `apps/api-server/src/routes/v1/tours.ts` |
| `TOUR_NARRATE` job type and its payload schema, migration 0010 | `packages/shared-types`, `packages/agent-protocol`, `packages/database/migrations/0010_tour_narrate_job.sql` |

No `ai_usage` row is written for speech: it is billed by characters, and a
zero-token row would be a false record of what was spent. The characters are
reported in the job result instead.

## Tests

```
npx vitest run packages   →  32 files, 241 passed, 5 skipped (246)
npx vitest run apps       →  18 files, 148 passed (148)
pnpm -r build             →  all packages and apps built
```

Phase 4 was 47 files / 374 passed / 5 skipped. Now 50 files / 389 passed / 5 skipped.

- `packages/ai/test/narration.test.ts` (7): bytes, mime and characters come back;
  voice, speed and format are sent as given; 401 → `INVALID_KEY` with the key
  absent from the message; 429 → `RATE_LIMITED`; 500 → `PROVIDER_ERROR`; an
  AbortError → `TIMEOUT`; no key or a non-OpenAI provider → `NOT_CONFIGURED`; an
  empty script and an empty body are refused rather than stored as silence.
- `packages/tour-core/test/narration.test.ts` (3): the hash is stable across
  whitespace-only edits, changes on a word change, and staleness follows it.
- `apps/api-server/test/tour-narrate.test.ts` (5): no key → `BLOCKED`
  `NOT_CONFIGURED` with zero artifacts, zero rows and zero usage rows; with a fake
  transport, 3 clips → 3 `AUDIO` artifacts with `audio/mpeg` and 3 rows marked
  ready; a second run produces nothing and skips 3, so nothing is paid twice;
  editing one script marks that locale stale while the other locale stays current;
  a rejected key is `BLOCKED` `INVALID_KEY`, not a partial success.

## Not done in this phase yet

- The player has no `<audio>` yet: mute, speed, tab-hidden pause and the rule that
  a failed audio load never blocks a step are still to build in
  `packages/tour-player`.
- The editor has no narration field, no generate/preview/regenerate buttons and no
  stale marker in the UI, even though the API and the stale computation exist.
- The browser test that a tour with narration actually plays audio
  (`currentTime > 0`) and that a blocked-audio tour still reaches the last step is
  not written.
- Arabic voice quality is unmeasured: no real provider call was made.
