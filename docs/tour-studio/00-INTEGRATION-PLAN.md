# Tour Studio — integration plan

Status: **phase 0 — plan only.** No feature code, no migration, no dependency added.
This document is the contract for the eight phases that follow; each phase has its own
spec under this folder with numbered acceptance criteria.

Repository: `mahmoud-gala-dev/devproof`, base commit `7c615eb`.

---

## 0. What is verified, and what is not

Everything below was checked on this machine on 7 December 2026 against `7c615eb`.
Nothing in this document is written from memory of the repository.

| Claim | How it was verified |
| --- | --- |
| The suite is green at `7c615eb` | `pnpm install --frozen-lockfile --ignore-scripts` (418 packages, 3.7 s), `pnpm -r build` (73 s), `pnpm test` → **33 files, 248 passed, 5 skipped, 253 total**, 72.6 s |
| The build must run before the tests | `pnpm test` on a clean install failed 11 files with `Failed to resolve entry for package "@devproof/agent-control"` — workspace packages are consumed through `dist/` |
| A real browser runs here | `playwright-core@1.49.1` + `/usr/bin/google-chrome` (157.0.8103.78): launched headless, 390×844 viewport, read a heading and an `aria-label`, captured a 4,935-byte PNG |
| The npm registry is reachable | `driver.js` 1.14.0 (MIT, no dependencies), `rrweb` 2.3.1, `rrweb-player` 2.3.1, `@dnd-kit/core` 6.3.1, `@playwright/test` 1.65.2 |
| The artifact store refuses audio today | Ran `assertUploadAllowed` from `packages/storage/dist`: `audio/mpeg` → *"Content type audio/mpeg is not accepted"*, `audio/webm` → rejected, `application/json` → accepted |
| There is no linter | No `.eslintrc*`, `eslint.config.*` or prettier config anywhere in the repo; "lint" in this project means `pnpm -r build`'s `tsc` |

**Not verified, and not claimed:**

- **No deployed DevProof instance exists to test against.** The repository ships a git bundle, a Codespace devcontainer and `docs/DEPLOYMENT.md`, but no live URL. Every check in this plan is local: PGlite, `localhost`, a fixture app.
- **No text-to-speech key is configured, and no TTS adapter exists.** Narration quality in Arabic cannot be judged until a provider key is supplied (see decision D-2).
- **No client application embeds a DevProof SDK yet.** "Live tour" mode will be proven against a fixture app served locally, not against one of the user's real projects.
- **Windows behaviour of the local agent** (the user's own machine is Windows) was not exercised here.
- **Browser automation inside the API server process** was not exercised; see C-1 — the plan deliberately does not put it there.

---

## 1. The platform as it stands

DevProof is a pnpm workspace: `apps/*` and `packages/*` (`pnpm-workspace.yaml`). Node ≥ 20.11,
TypeScript 5.7, one `vitest` config at the root. It runs on one machine: PGlite (real Postgres
in WASM) in `./data`, a filesystem artifact store, and a Postgres-table queue; Redis and S3 are
swappable behind the same interfaces.

| Concern | Where it lives | What the Tour Studio reuses |
| --- | --- | --- |
| HTTP API | `apps/api-server` (Fastify 5, Zod, Swagger at `/docs`); routes registered in `apps/api-server/src/routes/v1/index.ts` | Same router, same error envelope, same Zod schemas for body validation |
| Client-facing API | `apps/api-server/src/routes/portal-api.ts` — token-only, no session, no capability, mounted outside `/api/v1` | The pattern for the tour config + event endpoints |
| Machine-facing API | `apps/api-server/src/routes/agent-api.ts` — pairing, job claim, artifact upload | The path by which scan output and validation results arrive |
| Auth | Session cookie; `requireAuth()` / `requireCapability()` in `apps/api-server/src/plugins/auth.ts` | Every new dashboard route |
| Capabilities | `packages/authentication/src/rbac.ts` — 11 capabilities, role → capability map | New `tours:*` capabilities in the same matrix |
| Tenancy | `organization_id` on every table in `packages/database/src/schema.ts`; queries always filter by it | Every new table and every new query |
| Project versions | `projectVersions` (`schema.ts:208`) — label, notes, commit SHA, content hash, `isCurrent` | The version a tour is pinned to |
| Artifacts | `artifacts` (`schema.ts:523`) — kind, mime, byte size, SHA-256, storage key, unique per `(project, sha256)`; `packages/storage` `ArtifactStore` (`local-fs` \| `s3`) | Screenshots, narration audio, rrweb snapshots, scan JSON |
| Approvals | `packages/approvals` — `verifyApproval()` binds an approval to exact content hashes and an expiry; `OPERATION_POLICIES` sets permission levels; tables `approvals` / `approvalEvents` | Publishing a tour version |
| Client Portal | `packages/portal` (`policy.ts` allow-list + `decideAccess`, `service.ts` publish-and-snapshot), `apps/client-portal` (separate Vite app, token in the path) | The Interactive Tours section |
| AI | `packages/ai` — OpenAI-compatible and Gemini chat adapters, outcome taxonomy, encrypted keys, usage + cost, secret redaction | Tour generation and (new) narration |
| Browser automation | `packages/demo-studio` (`browser.ts`, `screenshot.ts`, `video.ts`) and `packages/qa-engine` (`browser-runner.ts`); both run **inside the local agent**, and `findBrowser()` looks at `CHROME_PATH`, then `/usr/bin/google-chrome`, `/usr/bin/chromium`, `/usr/bin/chromium-browser` | The scanner and the validator |
| Jobs | `JOB_TYPES` in `packages/shared-types/src/index.ts`; payload contracts, `readOnly`/`destructive`/`cloud` flags in `packages/agent-protocol/src/registry.ts`; `decideExecution()` blocks anything without a handler, a valid payload or an approval | Two agent job types, two server job types |
| Dashboard | `apps/dashboard` — React 18, react-router, TanStack Query; pages in `src/pages`, nav in `src/components/layout/Sidebar.tsx`, bilingual dictionary in `src/lib/i18n.tsx` | The Tour Studio screens |
| Tests | 33 files under `packages/*/test` and `apps/*/test`, aliased in `vitest.config.ts` | Unit, integration and E2E in the same runner |

Two platform rules matter more than any file: **nothing is reported as done that was not
observed** (a job that cannot run is `BLOCKED`, never `PASSED` — see `qa-engine/src/types.ts`),
and **the dashboard never invents data** (`docs/architecture/ARCHITECTURE.md`, principle 2).
The Tour Studio is built to those two rules, which is why the validation engine is a hard gate
rather than a badge.

---

## 2. Integration points, file by file

Each point is a place the work lands. Paths are exact.

| # | Integration point | File(s) | Change |
| --- | --- | --- | --- |
| IP-1 | Schema | `packages/database/src/schema.ts` | Ten new `tour_*` tables (section 4), all additive |
| IP-2 | Migration | `packages/database/migrations/0007_tour_studio.sql` + `meta/_journal.json`, generated by `pnpm db:generate` (`drizzle.config.ts`) | `CREATE TABLE`, `ADD COLUMN`, `ADD CONSTRAINT` only |
| IP-3 | Enums | `packages/shared-types/src/index.ts` | `TOUR_KINDS`, `TOUR_STATUSES`, `TOUR_STEP_KINDS`, `TOUR_VALIDATION_STATUSES`, `TOUR_EVENT_TYPES`, `AUDIO` artifact kind, `PUBLISH_TOUR` approval operation, four new `JOB_TYPES` |
| IP-4 | Job contracts | `packages/agent-protocol/src/registry.ts` | `TOUR_SCAN` and `TOUR_VALIDATE` (agent), `TOUR_GENERATE` and `TOUR_NARRATE` (`cloud: true`) |
| IP-5 | Agent execution | `apps/local-agent/src/handlers/tour-scan.ts`, `tour-validate.ts`, `apps/local-agent/src/index.ts` | Register the two handlers |
| IP-6 | Server execution | `apps/api-server/src/workflows/tour-jobs.ts` (new, next to `cloud-jobs.ts`) | Run `TOUR_GENERATE` / `TOUR_NARRATE` in process |
| IP-7 | API | `apps/api-server/src/routes/v1/tours.ts`, `apps/api-server/src/routes/tour-sdk-api.ts` (new), `routes/v1/index.ts`, `apps/api-server/src/app.ts` | Register `/api/v1/tours*` and `/api/tour/*` |
| IP-8 | Portal API | `apps/api-server/src/routes/portal-api.ts` | Three token-scoped tour routes |
| IP-9 | Portal rules | `packages/portal/src/policy.ts`, `packages/portal/src/service.ts` | A `tours` section in the client payload, gated by `tour_publications`, never by loosening `CLIENT_VISIBLE_KINDS` |
| IP-10 | Portal UI | `apps/client-portal/src/PortalView.tsx`, `PortalApp.tsx`, `types.ts` | An Interactive Tours section + player mount |
| IP-11 | Dashboard | `apps/dashboard/src/pages/Tours.tsx`, `TourEditor.tsx`, `apps/dashboard/src/App.tsx`, `components/layout/Sidebar.tsx`, `lib/i18n.tsx` | Two routes, one nav entry, dictionary keys in `en` and `ar` |
| IP-12 | Storage policy | `packages/storage/src/types.ts` | `audio/` added to `ALLOWED_MIME_PREFIXES`; a separate cap for audio and for rrweb snapshots |
| IP-13 | Agent upload | `apps/api-server/src/routes/agent-api.ts` (`uploadSchema`, line 79) | `AUDIO` added to the kind enum |
| IP-14 | AI | `packages/ai/src/narration.ts` (new), `types.ts`, `service.ts`, `index.ts` | A speech adapter behind the existing provider config, with its own outcome codes |
| IP-15 | Approvals | `packages/approvals/src/policy.ts` | `PUBLISH_TOUR` → `MANDATORY` / `HIGH` |
| IP-16 | New packages | `packages/tour-core` (model, canonical hashing, validation rules), `packages/tour-player` (React + Driver.js), `packages/tour-sdk` (embeddable bundle) | Three packages, each with `package.json`, `tsconfig.json`, `src/`, `test/` |
| IP-17 | Tests | `vitest.config.ts` (aliases), `packages/tour-*/test/*`, `apps/api-server/test/tours.test.ts`, `apps/client-portal/test/portal-tours.test.tsx` | Unit, integration, E2E |
| IP-18 | Docs | `docs/tour-studio/*` | This plan and the eight phase specs |

---

## 3. Where the specification and the code disagree

Twelve real collisions. Each one is a decision already made below, with the reason; the ones
that need the user's word are repeated in `10-OPEN-DECISIONS.md`.

**C-1 — "Use Playwright" vs. where Playwright is allowed to run.**
In this platform the API server never drives a browser: `playwright-core` appears only in
`packages/demo-studio`, `packages/qa-engine` and `packages/documentation`, and all three are
consumed by `apps/local-agent` (`apps/local-agent/src/handlers/*`). The API has no browser
binary and no `CHROME_PATH`. A scanner or validator that runs server-side would be a new,
unproven execution model in a product whose whole claim is "proof of what actually ran".
*Resolution:* scanning and validation are **local-agent jobs** (`TOUR_SCAN`, `TOUR_VALIDATE`).
The server stores and serves results and never claims a tour was validated when no agent ran.
Consequence to accept: with no paired agent, a tour cannot be validated or scanned — the UI
must say exactly that, and the tour stays `UNVALIDATED`.

**C-2 — "Voice narration" vs. an artifact store that refuses audio.**
`ALLOWED_MIME_PREFIXES` in `packages/storage/src/types.ts` allows `image/`, `video/`, `text/`,
PDF, JSON and ZIP. `audio/*` is rejected — verified by execution, not by reading. `ARTIFACT_KINDS`
(`packages/shared-types/src/index.ts:92`) has no `AUDIO`, and the agent upload schema
(`apps/api-server/src/routes/agent-api.ts`) enumerates the same six kinds.
*Resolution:* add `AUDIO` to both lists and to the `artifacts_kind_check` constraint in the new
migration; add `audio/` to the prefix list; cap audio at 10 MB per clip (speech for one step).

**C-3 — "Publish through the existing Client Portal" vs. what the portal can show.**
The portal serves *artifacts* in four sections (`packages/portal/src/policy.ts`:
`SCREENSHOT`, `VIDEO`, `DOCUMENT`, `REPORT`) and snapshots each approved file at publication
(`packages/portal/src/service.ts`, `publish()`).
*Resolution:* tours are **not** artifacts and are not smuggled in as one. A new
`tour_publications` row points at a tour version and the approval that cleared it; the portal
payload gains a `tours` array; `CLIENT_VISIBLE_KINDS` is left untouched, because widening it
would let any `OTHER` file reach a client.

**C-4 — "Run guided tours inside the actual application" vs. the browser's origin rules.**
DevProof cannot inject a script into an arbitrary customer origin, and the spec itself forbids
bypassing cross-origin restrictions.
*Resolution:* three modes with three different trust stories, each labelled in the UI:
*live* (the client's developers embed `@devproof/tour-sdk`; the tour config is fetched from
`/api/tour/config` with a publishable key and an `Origin` allow-list), *sandbox* (the same SDK
pointed at a recorded sandbox base URL stored per project), *recorded* (rrweb snapshot replayed
in a page DevProof hosts, carrying a permanent "recorded demonstration, not the live
application" banner).

**C-5 — "Every tour tied to a project version" vs. versions being optional.**
`artifacts.versionId` is nullable (`schema.ts:533`); `projectVersions` exists but a project can
have none.
*Resolution:* `tour_versions.project_version_id` is `NOT NULL`. Creating a tour on a project
with no version is refused with a message that says so and offers to create version `v1`. This
is a real behaviour change for the user's workflow — decision D-4.

**C-6 — "Support Arabic and English" vs. how copy is stored today.**
The dashboard has a typed `en`/`ar` dictionary (`apps/dashboard/src/lib/i18n.tsx`); the portal
has two inline `COPY` objects (`apps/client-portal/src/PortalView.tsx`). Tour content is
user-authored, so it cannot live in either.
*Resolution:* every translatable tour field is `jsonb` keyed by locale
(`{"en": …, "ar": …}`) with one `default_locale` per tour. A step may be Arabic-only; the player
falls back to the default locale and shows the fallback rather than an empty tooltip. New portal
and dashboard strings still go through the existing dictionaries.

**C-7 — "Visual editor with drag-and-drop" vs. no drag-and-drop library.**
The dashboard depends on Radix primitives only.
*Resolution:* add `@dnd-kit/core` + `@dnd-kit/sortable` (MIT, React 18 peer — checked on the
registry). Nothing else in the stack changes.

**C-8 — "Driver.js" vs. a React app and a replay iframe.**
Driver.js is a vanilla library that walks the live DOM; it cannot reach inside a cross-origin
iframe.
*Resolution:* `packages/tour-player` wraps Driver.js in React and owns all behaviour the spec
asks for (progress, keyboard, RTL, narration, action-driven waits). Recorded demos are replayed
inside a **same-origin** page that DevProof serves, so Driver.js can drive it; we do not try to
drive a third-party frame.

**C-9 — "Real E2E tests" vs. one test runner.**
The repo has no `@playwright/test`; browser checks are written as vitest cases that drive
`playwright-core` (`packages/qa-engine/src/browser-runner.ts`).
*Resolution:* keep one runner. E2E cases are vitest files that start the API on PGlite, serve a
fixture app, and drive the player in Chrome via `playwright-core`. Adding a second runner would
mean two ways to be green.

**C-10 — "Scan authorized local or deployed applications" vs. what authorizes a URL.**
Folder scans are already fenced by `agent_folders` (`schema.ts:278`) and `authorizedRoots`
(`apps/local-agent/src/executor.ts`). URLs have no such fence.
*Resolution:* a URL may be scanned only if it is recorded as a `project_sources` row of kind
`PUBLIC_WEBSITE` for that project, and the resolved address must not be loopback, link-local or
RFC-1918 — except when the project source is explicitly a localhost URL and the scan runs on
the paired agent (the developer's own machine). Private-range refusal happens on the agent, at
connect time, not only in the UI.

**C-11 — "Privacy-conscious analytics" vs. what the portal already records.**
`portal_visits` stores IP and user-agent (`schema.ts:839`). Tour analytics must not repeat that.
*Resolution:* `tour_sessions` and `tour_events` store no IP, no user-agent string, no cookie and
no portal access id; they store a random per-session id, a coarse device class
(`desktop`/`tablet`/`mobile`), locale, and step outcomes. Changing `portal_visits` is out of
scope and left as it is (decision D-6 if the user wants it aligned).

**C-12 — rrweb snapshots vs. artifact size limits.**
Agent uploads are capped at 40 MB per body (`agent-api.ts`, `bodyLimit`), the store at 100 MB
(`DEFAULT_MAX_BYTES`). A DOM recording of a real app can exceed that.
*Resolution:* recordings are packed (`rrweb`'s packer), capped at 25 MB and 20 minutes per
recording, and a recording that exceeds either is truncated with a visible marker rather than
silently shortened.

---

## 4. Data model

Ten tables, all new, all prefixed `tour_`, all carrying `organization_id` (except the two
event tables, which reach the organization through their session). One migration,
`0007_tour_studio.sql`, generated by drizzle-kit from `schema.ts`.

| Table | Purpose | Key columns |
| --- | --- | --- |
| `tours` | The product object | `organization_id`, `project_id`, `key` (slug, unique per project), `name`, `kind`, `status`, `default_locale`, `latest_version_id` |
| `tour_versions` | An immutable snapshot of the tour | `tour_id`, `project_version_id` (NOT NULL), `version_number`, `status` (`DRAFT`/`VALIDATED`/`APPROVED`/`PUBLISHED`/`SUPERSEDED`), `content_hash` (SHA-256 of the canonical step JSON), `created_by` |
| `tour_steps` | One step of one version | `tour_version_id`, `position`, `kind` (`EXPLAIN`/`ACTION`), `route`, `selector` (jsonb: `primary` + `fallbacks[]`), `target_label`, `title`/`description` (jsonb by locale), `tooltip_position`, `spotlight` (jsonb), `duration_ms`, `expected_action` (jsonb), `completion_condition` (jsonb), `narration_script` (jsonb), `narration_artifact_id`, `screenshot_artifact_id` |
| `tour_branches` | Branching scenarios | `tour_version_id`, `from_step_id`, `condition` (jsonb), `to_step_id` |
| `tour_scan_runs` | Evidence a generator is allowed to use | `project_id`, `project_version_id`, `job_id`, `base_url`, `status`, `page_count`, `element_count`, `result_artifact_id` |
| `tour_validations` | One validation attempt | `tour_version_id`, `job_id`, `agent_id`, `status` (`PASSED`/`FAILED`/`BLOCKED`), `checks` (jsonb, one entry per check with its own outcome), `reason`, `started_at`, `finished_at` |
| `tour_publications` | What the portal may serve | `tour_version_id`, `portal_id`, `approval_id`, `published_at`, `revoked_at` |
| `tour_sessions` | One client-side run | `tour_version_id`, `portal_id` (nullable), `locale`, `device_class`, `started_at`, `ended_at`, `completed`, `steps_seen` |
| `tour_events` | What happened, step by step | `session_id`, `step_id`, `type` (`START`/`STEP_VIEW`/`STEP_COMPLETE`/`STEP_ABANDON`/`INTERACTION_FAILED`/`SKIP`/`COMPLETE`), `at`, `meta` (jsonb, no PII) |
| `tour_narrations` | Generated audio per step and locale | `tour_step_id`, `locale`, `provider`, `voice`, `speed`, `script_hash`, `artifact_id`, `status` |

**Non-destructive, provably:** the migration contains `CREATE TABLE`, `CREATE INDEX`,
`ADD COLUMN` and `ADD CONSTRAINT` only. The single constraint touched is
`approvals_operation_check`, which must accept the new `PUBLISH_TOUR` value; it is dropped and
re-added with the full value list in the same statement pair, which changes no row. Existing
tables keep their data: `artifacts_kind_check` is widened the same way. No column is dropped,
no type is narrowed, no row is rewritten. `pnpm db:migrate` on an existing `./data/pg` is part
of phase 1's acceptance criteria, along with a rollback note.

---

## 5. API surface

**Dashboard (session + capability), under `/api/v1`:**

| Method & path | Capability | Purpose |
| --- | --- | --- |
| `GET /projects/:projectId/tours` | `tours:read` | List tours with version, status, last validation |
| `POST /projects/:projectId/tours` | `tours:write` | Create a tour pinned to a project version |
| `GET /tours/:id` | `tours:read` | Tour + latest version + steps + branches |
| `PATCH /tours/:id` | `tours:write` | Rename, re-kind, archive |
| `POST /tours/:id/versions` | `tours:write` | New draft from the latest version (copy-on-write) |
| `PUT /tour-versions/:id/steps` | `tours:write` | Replace steps and branches; body carries `expectedContentHash`, so a stale editor cannot overwrite |
| `POST /tour-versions/:id/scan` | `tours:write` | Queue `TOUR_SCAN` |
| `POST /tour-versions/:id/generate` | `tours:write` | Queue `TOUR_GENERATE` (needs a scan and an AI provider) |
| `POST /tour-versions/:id/narrate` | `tours:write` | Queue `TOUR_NARRATE` |
| `POST /tour-versions/:id/validate` | `tours:write` | Queue `TOUR_VALIDATE` |
| `POST /tour-versions/:id/submit` | `tours:write` | Create a `PUBLISH_TOUR` approval bound to `content_hash` |
| `POST /tour-versions/:id/publish` | `tours:publish` | Verify approval, write `tour_publications` |
| `GET /tours/:id/analytics` | `tours:read` | Counts from `tour_sessions`/`tour_events`, never estimated |
| `GET /projects/:projectId/tour-scans` | `tours:read` | Scan history with page/element counts |

**Client portal (token only, no session), under `/api/portal`:**

| Method & path | Purpose |
| --- | --- |
| `GET /:token/tours` | Published tours for this portal, with locale and step counts |
| `GET /:token/tours/:tourId/config` | The player config for one published version |
| `POST /:token/tours/:tourId/sessions` / `POST /:token/tour-sessions/:id/events` | Start a session, send a batched event list (rate-limited, no IP stored) |

**Embeddable SDK (publishable key + Origin allow-list), under `/api/tour`:**

| Method & path | Purpose |
| --- | --- |
| `GET /config?key=…` | Published tours for the key's project, CORS-limited to its allowed origins |
| `POST /events` | Batched session events from a live tour |

A publishable key is public by definition, so it is stored as a hash plus a display prefix in a
`tour_keys` table (added to IP-1's list if phase 6 needs it), bound to a project, an
`allowed_origins` array and a revoked flag.

---

## 6. The SDK

`packages/tour-sdk` — framework-agnostic TypeScript, no React requirement.

```ts
import { DevProofTours } from '@devproof/tour-sdk';

const tours = DevProofTours.init({
  key: 'pk_live_…',            // publishable project key
  apiBase: 'https://devproof.example.com',
  locale: 'ar',                // 'en' | 'ar'
  theme: { accent: '#0ea5e9' },
});

await tours.ready();                      // config fetched and validated
tours.list();                             // TourSummary[]
tours.start('onboarding');                // resolves when the tour ends
tours.on('complete', (summary) => {});
tours.on('abandon', ({ stepIndex }) => {});
```

Script-tag integration for apps that do not build with npm:

```html
<script src="https://devproof.example.com/sdk/tour.js" data-devproof-key="pk_live_…"></script>
<script>window.DevProofTours.start('onboarding');</script>
```

Build: the package compiles with `tsc` for ESM and with `esbuild --bundle --format=iife` for the
script-tag file (esbuild is already in `onlyBuiltDependencies` in `pnpm-workspace.yaml`).

Contract rules:

- The SDK never invents a tour: if `GET /config` fails, `ready()` rejects with a typed reason and
  nothing renders.
- The SDK never blocks the host app: all failures are caught, logged once, and the page continues.
- The SDK sends events in batches of 20 or every 10 s, whichever comes first, and drops them
  silently on network failure rather than retrying forever.
- The SDK records no form values, no text input, no cookies.

---

## 7. The player

`packages/tour-player` exports `<TourPlayer config step onEvent />` and a headless
`createTourController()` for the SDK.

Required behaviour, all of it testable in a browser without the server: highlight, background
dim, animated transitions, tooltip, progress bar, keyboard navigation (arrows, Escape, Enter),
previous/next, skip, restart, automatic scroll into view, multi-page navigation (route change
with state kept in `sessionStorage`), mobile responsiveness, RTL and LTR layouts, accessible
focus handling and `aria-live` announcements, narration with mute and speed, pause and resume.
Explanation-only steps advance on Next; action-driven steps wait for the expected interaction
(click, input, navigation) with a timeout that offers "I did this / skip", and a failed
interaction is reported, not swallowed.

---

## 8. Jobs and execution

| Job | Runs on | Payload | Never |
| --- | --- | --- | --- |
| `TOUR_SCAN` | local agent | `projectId`, `projectVersionId`, `baseUrl` or `folderPath`, `maxPages`, `maxDepth`, `auth?`, `captureScreenshots`, `recordReplay` | Submits a form, clicks a destructive control, enters a real transaction — the scanner is limited to GET navigation and reading the DOM |
| `TOUR_VALIDATE` | local agent | `tourVersionId`, `baseUrl`, `viewports`, `timeoutSeconds` | Marks a tour verified without a completed run |
| `TOUR_GENERATE` | API (cloud) | `tourVersionId`, `scanRunId`, `kind`, `locales` | Invents a step whose selector is absent from the scan evidence |
| `TOUR_NARRATE` | API (cloud) | `tourVersionId`, `locales`, `voice`, `speed` | Charges a provider when no key is configured |

`decideExecution()` in `packages/agent-protocol/src/registry.ts` already returns `BLOCKED` for an
unknown type, a missing handler, an invalid payload or an unapproved destructive job. The two new
agent job types are declared `readOnly: false, destructive: false`, so they run without an
approval but still go through payload validation and the folder/URL fences from C-10.

---

## 9. Security and privacy

Full model in `09-security-and-privacy.md`. The short version: scanning is fenced by
`agent_folders` and project sources; every browser context is isolated and ephemeral; a
redaction pass strips password fields, tokens, `Authorization` headers and any element marked
`data-devproof-redact`; recorded DOM is stored as an artifact with the same access rules as
other artifacts; publishing requires an `APPROVED` approval whose content hash matches the
version being published; analytics store no IP and no personal data; organization and project
boundaries are enforced by `organization_id` filters on every query, as everywhere else in this
codebase.

---

## 10. Phase map

| Phase | Deliverable | Depends on | Estimate |
| --- | --- | --- | --- |
| 1 | Tour model, migration, player, manual CRUD screens | — | 4–5 days |
| 2 | Playwright project scanner (local agent) | 1 | 4–5 days |
| 3 | Visual editor | 1, 2 | 5–6 days |
| 4 | AI tour generator grounded in scan evidence | 2 | 3–4 days |
| 5 | Voice narration | 1 | 2–3 days |
| 6 | Sandbox + recorded demo modes | 2, 5 | 4–5 days |
| 7 | Validation engine | 1, 2 | 3–4 days |
| 8 | Portal integration + analytics | 1, 7 | 3–4 days |

Estimates assume one engineer working in this repository's own patterns, with the build and the
suite run at every step. They are estimates, not commitments.

---

## 11. What phase 0 deliberately did not do

- No feature code, no schema change, no dependency installed in the repo, no migration generated.
- Nothing merged: the branch `docs/tour-studio-plan` holds documentation only.
- No claim about Arabic narration quality, about scanning one of the user's real projects, or
  about a deployed instance, because none of those could be observed from here.
