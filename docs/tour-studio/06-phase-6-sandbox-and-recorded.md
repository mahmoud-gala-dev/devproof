# Phase 6 — Sandbox and recorded demo modes

Status: spec.

## Goal

Three honest delivery modes: live (SDK inside the customer's app), sandbox (SDK against an
isolated environment), recorded (rrweb replay, clearly labelled as a recording).

## Depends on

Phase 2 (scanner can capture) and phase 5 (a recorded demo is much more useful with narration,
but the mode does not require it).

## In scope

- **SDK**: `packages/tour-sdk`, published shape in `00-INTEGRATION-PLAN.md` section 6. ESM build
  by `tsc`, script-tag bundle by `esbuild`; `window.DevProofTours` global; typed events; no React
  requirement.
- **Publishable keys**: `tour_keys` table (project, hashed key, display prefix, `allowed_origins`,
  `revoked_at`), `GET /api/tour/config` and `POST /api/tour/events` with an `Origin` check and
  CORS headers limited to the allowed origins. A key is public by design; the origin list is what
  limits it.
- **Sandbox**: a per-project `sandbox_base_url` column (or a `project_sources` row of kind
  `PUBLIC_WEBSITE` labelled sandbox — decided in the phase report), used by the SDK when the tour
  is opened in sandbox mode. The portal and the dashboard both show which mode a tour will run in.
- **Recorded demos**: `TOUR_SCAN` gains `recordReplay: true`, which records the crawl with rrweb,
  packs it, and stores it as an artifact (kind `OTHER`, mime `application/json`, capped at 25 MB
  and 20 minutes per C-12). A replay page served by DevProof (`/replay/:artifactId`, token-gated
  like the portal) mounts `rrweb-player`, runs the player on top of the replay inside the same
  origin, and carries a permanent banner: *"Recorded demonstration — a replay of a captured
  session, not the live application."*
- Redaction inside the recording: `rrweb`'s `maskAllInputs`, `maskTextSelector` for
  `[data-devproof-redact]`, and a block list for password inputs. A recording that contains an
  unredacted password field is refused at capture time, not at publish time.
- Mode is a property of the publication, not of the tour: the same version can be published live
  to one portal and recorded to another.

## Out of scope

Editing a recording, cutting a recording into scenes, generating a tour from a recording without
a scan.

## Tests

- Unit (SDK): `init()` without a key throws; `ready()` rejects on a 403 with a typed reason; the
  event batcher flushes at 20 events and at 10 s; a failed flush drops the batch and does not
  retry forever.
- Integration: `GET /api/tour/config` with a wrong `Origin` returns `403` and no body data;
  with the right origin returns only published tours.
- Integration: a revoked key returns `403` immediately, and a published tour does not leak.
- E2E (live): a fixture app with the SDK embedded, a tour started, three steps completed, events
  received by the API and stored as a `tour_session` with `completed = true`.
- E2E (recorded): replay page in Chrome, the recording renders, the player highlights elements,
  the banner text is present.

## Acceptance criteria

1. The script-tag bundle is under 200 KB gzipped and works on a page that has no build step.
2. A tour published as *recorded* shows the banner on every step and cannot be presented as live
   anywhere in the UI.
3. A live tour started from the SDK on an unlisted origin is refused by the API, and the SDK
   reports the refusal rather than failing silently.
4. The same tour version can be published in two different modes to two different portals without
   duplicating the tour.
5. A recording containing a password field value is refused with a reason naming the field, and
   nothing is stored.
6. Killing the network mid-tour: the tour continues, events are dropped, and the session is
   recorded as incomplete rather than completed.

## Risks

- rrweb recordings contain DOM structure, which can include customer data even after masking.
  Mitigation: the redaction list is applied at capture, the artifact obeys the same access rules
  as every other artifact, and the replay page is token-gated.
- Cross-origin iframes cannot be driven; the plan never attempts it.
