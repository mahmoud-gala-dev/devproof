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

## Client side: the player speaks

Added after the server side, on the same branch.

- `packages/tour-player/src/narration.ts` — a narrator over an `AudioLike` slice of an audio element, so it is testable without a browser. Mute lasts the session, speed applies to the clip playing now, and every failure path (throwing `play()`, rejected `play()`, an `error` event on the element) resolves to one warning and nothing else. The tour never waits for audio.
- `packages/tour-player/src/TourPlayer.tsx` — a real `<audio data-dp-audio>` element in the page (not a detached `new Audio()`), a control bar with mute and 0.75 / 1 / 1.25, and `visibilitychange` pausing the voice when the tab is hidden and resuming it on return.
- `packages/tour-core/src/types.ts` — `PlayerStep.narration?: Array<{ locale, url }>`.
- `packages/tour-manager/src/service.ts` — `playerConfig` attaches the artifact URL for each narration whose script hash still matches. Stale audio is never offered to the player, so a changed script cannot be read out in an old voice.

### Tests

- `packages/tour-player/test/narration.test.ts` — 8 unit tests: locale pick, default-locale fallback, a rejected `play()` warns once and does not throw, an `error` event warns once, mute survives to the next step, hidden tab pauses and resume plays again, stop rewinds, a step with no audio does nothing.
- `packages/tour-player/test/player.e2e.test.ts` — 2 new cases in real Chrome against a served 1-second WAV: the clip reaches `currentTime > 0` and is not paused, the bar and all three speed buttons are on screen at a clickable size; and with a clip the server does not have, the warning appears while the tour still walks to `3 / 3` and fires `COMPLETE`.

`npx vitest run packages/tour-player` — 3 files, 28 passed.

### Not done, stated plainly

- **The narration bar's buttons cannot be clicked while the tour is running.** Playwright's hit test reports Driver's overlay path intercepting the pointer even with the bar portalled to `body` at `z-index: 2147483000` against Driver's `1000000000`. The controls render at a real size and are visible; the click path is a defect, not a passing case. The browser test asserts size and presence and says so in a comment. Fix: render the controls inside the Driver popover footer instead of a floating bar.
- **The editor has no narration UI yet** — per-step script per locale, generate / preview / regenerate, and the stale badge. The API and the stale computation exist; the screen does not.

## Client side, second pass: the controls work, and the editor speaks

- **The narration bar's dead buttons are fixed.** The controls now render inside the Driver popover (the host creates a `data-dp-narration-slot` row above the footer and the player portals React into it), so Driver's overlay is no longer in front of them. The browser case now clicks them for real: speed 1.25 reaches `playbackRate`, mute sets `muted` and pauses, unmuting plays again.
- **The editor has a narration screen.** `StepInspector` gained a script field per locale (`narrationScript[locale]`), and a new `NarrationPanel` shows the state for the step and locale being edited: Recorded / Out of date / Not recorded / No script, with Play and Generate (or Generate again). Generation is refused while the draft has unsaved edits, because the audio is made from the saved script, and the panel says so. A server with no speech key answers `BLOCKED`, and the panel repeats that instead of claiming audio was queued.
- `playerConfig` now points narration at the artifact route the API actually serves, `/api/v1/artifacts/:id/file`.

### Numbers

- `npx vitest run apps/dashboard` — 4 files, 22 passed (6 of them new: five on the panel's states and gating, one on the per-locale script field).
- `npx vitest run packages/tour-manager apps/api-server` — 14 files, 128 passed.
- `npx vitest run packages/tour-player` — 3 files, 28 passed, including the two real-Chrome narration cases.
- `apps/dashboard` production build: clean.
- Browser harness `apps/dashboard/scripts/tour-editor-browser-check.mjs` against the built dashboard: drag reorder still changes the order, and the narration panel reports `state: ready`, the saved script in the field, `generateDisabled: true` with the dirty hint while the draft is unsaved, Play enabled, no page errors. Screenshot: `/downloads/tour-narration-editor.png`.

### Still open

- **Published tours have no public audio URL.** The API has no public tour route yet, so the player is fed the authenticated artifact URL; that works in the dashboard preview and will not work for an end user on their own site. It needs the public delivery route that phases 6-7 own, and this report does not claim it works.
