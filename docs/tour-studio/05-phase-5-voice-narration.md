# Phase 5 — Voice narration

Status: spec.

## Goal

Optional spoken narration per step, in Arabic and English, with voice and speed choice, preview,
regeneration and mute. A tour without narration must be exactly as usable as one with it.

## Depends on

Phase 1 (steps and the player). Independent of the scanner.

## The gap this phase closes

`packages/ai` speaks only chat completions (`callOpenAiCompatible`, `callGemini` in
`packages/ai/src/providers.ts`). There is no speech adapter, no `AUDIO` artifact kind, and
`assertUploadAllowed` rejects `audio/*` — verified by running it, not by reading. All three are
fixed here.

## In scope

- `packages/ai/src/narration.ts`: `synthesizeSpeech(config, { text, voice, speed, format })`
  against an OpenAI-compatible `/audio/speech` endpoint, with the same outcome taxonomy as the
  chat adapters (`INVALID_KEY`, `RATE_LIMITED`, `TIMEOUT`, `NETWORK_FAILURE`, `PROVIDER_ERROR`,
  `NOT_CONFIGURED`) and the same secret redaction. Gemini's speech models are behind the same
  interface and can be added later without touching callers.
- `AUDIO` artifact kind + `audio/` in `ALLOWED_MIME_PREFIXES` + the `artifacts_kind_check`
  widening, all in the phase-1 migration family (a second migration if phase 1 has already
  shipped).
- `tour_narrations` rows keyed by `(tour_step_id, locale)` with `script_hash`, so editing the
  script marks the audio stale instead of silently keeping old speech.
- `TOUR_NARRATE` cloud job: takes a version, the locales, a voice and a speed; produces one
  artifact per step and locale; records `ai_usage` where the provider reports usage.
- Player: `<audio>` per step, mute control, speed control (0.75 / 1 / 1.25), automatic pause when
  the tab is hidden, and a hard rule that a failed audio load never blocks advancing a step.
- Editor: per-step script field per locale, "generate", "preview", "regenerate", and a stale
  marker when the script changed after generation.

## Out of scope

Voice cloning, per-sentence highlighting, translation.

## Tests

- Unit: `synthesizeSpeech` maps 401/429/timeout/5xx to the right outcome, and its error message
  carries no key.
- Unit: `script_hash` changes when the script changes, and is stable across whitespace-only edits
  (normalised before hashing).
- Integration: `TOUR_NARRATE` with no key → `BLOCKED`, no artifact, no usage row.
- Integration: with a fake transport returning bytes, an `AUDIO` artifact is stored, its mime is
  `audio/mpeg`, and `tour_narrations` points at it.
- E2E: a tour with narration plays audio in Chrome (asserted via the audio element's
  `currentTime > 0`), and the same tour with audio blocked by the browser still reaches the last
  step.

## Acceptance criteria

1. `assertUploadAllowed({ mimeType: 'audio/mpeg' })` no longer throws, and an `AUDIO` artifact is
   accepted end to end by `/api/agent/artifacts` and the store.
2. Arabic and English narration for the same step produce two rows and two artifacts, each
   playable in the browser.
3. Changing a step's script marks the existing narration stale in the UI and does not play the
   old audio as if it matched.
4. A tour with no narration configured plays to the end with no console error and no delay.
5. A failed audio request logs one warning and never blocks the next step.
6. Mute is remembered for the session; speed change applies to the current clip.
7. With no provider key, the narrate button is disabled and says why; nothing is charged.

## Risks

- Arabic TTS quality varies a lot by provider and voice. The plan does not promise a quality
  level; it promises that the user can preview and regenerate. Decision D-2 asks which provider
  to use.
- Cost: narration is billed per character. The UI shows the character count and the estimated
  cost before generating, per locale.
