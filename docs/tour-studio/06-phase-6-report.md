# Phase 6 — sandbox and recorded modes: progress

Branch `feat/tour-studio-phase-6`, PR #8. `main` untouched, nothing merged, nothing deployed.

## Done

### The SDK (`packages/tour-sdk`)

Framework-agnostic TypeScript, no React requirement. `DevProofTours.init({ key, apiBase, locale })`
returns a client with `ready()`, `list()`, `start(key)`, `on('complete'|'abandon')`, `flush()` and
`close()`.

- Typed refusals: `NO_KEY`, `FORBIDDEN`, `CONFIG`, `UNKNOWN_TOUR`. `ready()` rejects and nothing
  renders; the SDK never invents a tour.
- The SDK never blocks the host page: a renderer that throws, an unreachable events endpoint and a
  refused batch all end the tour instead of hanging it, and each failure is logged once.
- Events go out in batches of 20 or every 10 s, whichever comes first. A failed send drops the
  batch and is not retried.
- Script-tag bundle built with esbuild (`dist/tour.global.js`), 3,501 bytes raw and 1,845 bytes
  gzipped against the 200 KB budget. It is small because the player is not bundled into it yet.

### Publishable keys and the public API

- `tour_keys` (migration `0011_tour_keys.sql`): project, SHA-256 of the key, a display prefix, the
  allowed origins, mode, `revoked_at`, `last_used_at`. The key itself is never stored.
- `POST /api/v1/projects/:projectId/tour-keys` returns the secret once; `GET` lists keys without
  secrets or hashes; `DELETE .../:keyId` revokes.
- `GET /api/tour/config?key=…` and `POST /api/tour/events` are unauthenticated by design: a key plus
  the exact `Origin` it allows is the whole proof. A wrong origin, a missing origin, an unknown key
  and a revoked key are all 403 with a named code and no body data. CORS headers are echoed only for
  an allowed origin.
- The config answer reuses the same `playerConfig` the dashboard preview uses, so the embedded tour
  cannot drift from what the editor showed. `id` is the tour, not the version, because the SDK sends
  it back with every event.
- `tour_sessions` gained `client_session_id`, unique per version, so a retried batch lands on one
  session row. Analytics still hold no IP, no user agent and no cookie.

## Numbers

- `npx vitest run packages/tour-sdk` — 13 passed.
- `npx vitest run apps/api-server` — 15 files, 138 passed (10 of them new: origin refusal with no
  data, missing origin, the allowed origin with its CORS header, unknown key, revoked key, events
  refused from a bad origin with nothing stored, a completed session with its events, a second batch
  on the same session, events for an unpublished tour, and the key lifecycle create → use → revoke).
- `tsc --noEmit` clean for the SDK, the database package and the API server.
- Browser check `node apps/dashboard/scripts/tour-sdk-browser-check.mjs`: a page with no build step,
  the script tag, `start('onboarding')` from the console, the popover drawn, both steps walked and
  closed, and the events landing in the API as `START, STEP_VIEW, STEP_COMPLETE, STEP_VIEW,
  STEP_COMPLETE, COMPLETE` on one session, no page errors.

Two defects that run found and this branch fixes: the bundle did not carry Driver's stylesheet, so
the overlay had no z-index and covered the popover's own buttons (the stylesheet now travels inside
the bundle, 210,625 bytes raw and 68,147 gzipped against the 200 KB budget); and the SDK forwarded
the player's START and COMPLETE on top of its own, doubling every run in the analytics.

## Not done yet in phase 6

- **Sandbox mode** is still untouched (see below); the LIVE path is proven, and recorded mode now
  runs end to end behind `TOUR_SCAN`.
- **Sandbox mode** has a column and a value but no behaviour: nothing yet switches the SDK to the
  sandbox base URL, and neither the dashboard nor the portal shows the mode a tour will run in.
- ~~Recorded mode is untouched.~~ Done: rrweb capture in the scanner, the packed recording stored
  as `replay.json` by the local agent, a refusal when a password value survives, and the replay page
  with its permanent banner.
- ~~The dashboard has no screen for creating and revoking keys.~~ Done: the **Publish keys** card on the
  Tours page creates a key for one allowed origin, shows the secret once, lists keys by prefix with
  their state and last use, and revokes them. Verified in a real browser by
  `node apps/dashboard/scripts/tour-keys-browser-check.mjs`: empty state, secret shown once, the list
  shows the prefix only, revoke flips the row to Revoked, no page errors. Screenshot:
  `/downloads/tour-keys.png`. Three jsdom tests cover the same card, including that it refuses an
  origin without a scheme.

## Decisions taken while building this slice

**Where the sandbox base URL lives.** The spec leaves it open between a
`projects.sandbox_base_url` column and a `project_sources` row of kind `PUBLIC_WEBSITE`
labelled sandbox. This branch takes neither yet, on purpose: the SDK runs *inside* the
customer's page, so "sandbox" is not a URL the SDK navigates to, it is a promise about which
environment the recorded evidence came from. Writing the column now would fix a meaning
before the recorded mode exists to use it. The next slice decides it together with the
replay page, and this report is where the choice gets recorded.

**A key's mode is not the tour's mode.** `tour_keys.mode` exists because the schema needs
it, but the config answers with the *publication's* mode, which is what the spec requires:
the same version can be published live to one portal and recorded to another.

**A denial carries no CORS header.** A refused origin gets a 403 and no
`access-control-allow-origin`, so the browser blocks the body and the SDK only sees the
status it needs for a typed refusal. An allowed origin gets the exact echo, never `*`.

## Recorded mode

- `packages/tour-recorder`: the rrweb configuration a capture must use (`maskAllInputs`, a
  `maskTextSelector` for `[data-devproof-redact]`, and password inputs always blocked, whatever the
  project adds), the caps (25 MB, 20 minutes), `packReplay` / `unpackReplay`, and
  `findPasswordValue`, which refuses a recording whose password field still carries a value and
  names the field.
- `apps/dashboard/src/pages/Replay.tsx` at `/replay/:artifactId`: mounts `rrweb-player` over a
  stored recording and carries the permanent banner, "Recorded demonstration — a replay of a
  captured session, not the live application." An artifact that is not a recording is refused
  instead of drawing an empty player.

### Numbers

- `npx vitest run packages/tour-recorder` — 10 passed (the config, the caps, a round trip, a
  refusal naming the field, a fully masked password accepted, a field that only appears mid
  recording).
- `npx vitest run apps/dashboard` — 6 files, 28 passed (3 new for the replay page).
- Browser check `node apps/dashboard/scripts/replay-browser-check.mjs`: a real page with an email,
  a password and a text field is captured with the product's config (13 events), packed (3,047
  bytes), the typed password `hunter2-secret` is **not** in the recording and `findPasswordValue`
  returns null, and the replay page shows the banner with the player drawn. No page errors.
  Screenshot: `/downloads/tour-replay.png`.

### Not done in recorded mode

- ~~The capture is not wired into `TOUR_SCAN`.~~ Done, see "Wiring a recording into a scan job"
  below.
- The replay page is behind the dashboard session, not behind a portal link token. The spec asks
  for the token-gated portal route; that is a follow-up, and until then a recording is visible to
  anyone signed in to the workspace.
- No UI creates a recording, and nothing yet marks a publication as RECORDED end to end.

### Wiring a recording into a scan job

`TOUR_SCAN` takes `recordReplay` (default `false`, in `packages/agent-protocol`). When it is set,
`packages/tour-scanner` records each page with rrweb between the crawl and the next navigation, and
`apps/local-agent` stores the packed recording as `replay.json` beside `scan.json` and adds it to the
job artifacts.

Nothing is stored before the recording passes two checks:

- `findPasswordValue` scans the events for a password field's value. A hit refuses the job with
  `recordingRefused` naming the field, and no file is written.
- `packReplay` refuses an empty recording, one over 30 minutes, or one over the byte limit, and the
  job reports `BLOCKED` with the reason instead of storing a partial file.

`packages/tour-scanner/test/record.e2e.test.ts` drives a real Chrome page with an email field, a
password field and a `data-sensitive` block, and asserts the full snapshot is present while
`topsecret-value` and the sensitive block's text are absent.
