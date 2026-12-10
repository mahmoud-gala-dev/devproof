# Phase 2 — Project scanner

Status: spec.

## Goal

Turn an authorized application into evidence: pages, routes, navigation, buttons, forms,
headings, dialogs, dashboard components, accessible names, stable selectors and screenshots —
without submitting a form, clicking anything destructive, or leaving the authorized surface.

## Depends on

Phase 1 (a tour must exist to attach a scan to), `agent_folders` for folder authorization.

## Where it runs

In the **local agent** (`apps/local-agent`), as job type `TOUR_SCAN`, next to the existing
`SCREENSHOT_CAPTURE` and `VIDEO_RECORDING` handlers. Not in the API server: the API has no
browser (see C-1).

## In scope

- `packages/tour-scanner` (new): the crawl and extraction logic, pure and testable, driven by an
  injected browser handle so it can be unit-tested without Chrome.
- Crawl: start at a base URL, follow same-origin `<a href>` links up to `maxPages` (default 25)
  and `maxDepth` (default 2), skip `mailto:`, `tel:`, downloads and anything outside the origin.
- Per page: title, path, headings, landmarks, navigation menus, buttons and links with their
  accessible names (`aria-label`, `aria-labelledby`, visible text), form fields (label + type +
  name, **never** a value), dialogs present in the DOM, tables and dashboard-like card regions.
- Selector generation, in order of preference: `data-testid` → `id` → `aria-label` →
  role + accessible name → stable CSS path. Each element carries up to three fallbacks and a
  `stability` score (an element identified only by a positional CSS path is marked fragile).
- Screenshots: full page per visited route at one viewport (desktop 1440×900), stored as
  artifacts of kind `SCREENSHOT`.
- Redaction before anything leaves the page: every `input[type=password]`, every field whose
  name matches `/token|secret|key|password|otp|cvv/i`, every `[data-devproof-redact]` element is
  excluded from the extracted text, and any visible text matching an email, a phone number or a
  long hex/base64 string is replaced with `[redacted]` in the stored evidence.
- The scan result is a single JSON artifact (`scan.json`, kind `OTHER`, mime `application/json`)
  plus a `tour_scan_runs` row with page and element counts.
- Authorization fence: `folderPath` must be inside `authorizedRoots`; `baseUrl` must be a
  `project_sources` row of kind `PUBLIC_WEBSITE` for that project. The agent refuses loopback,
  link-local and RFC-1918 targets unless the project source is explicitly a localhost URL.

## Out of scope

Recording (phase 6), generating tours (phase 4), validating tours (phase 7), authenticated
crawls beyond the existing `auth` payload shape already used by `SCREENSHOT_CAPTURE`.

## Interaction policy

The scanner may: navigate, scroll, read the DOM, take screenshots, and — only if
`probeInteractions` is set — click elements that are clearly non-destructive
(`button[type=button]` with a name matching `/open|show|expand|next|tab|filter|search/i` and no
`/delete|remove|pay|buy|submit|send|publish/i`), then reload the page to undo any state change.
It never fills a form, never submits one, never follows a link that leaves the origin.

## Tests

- Unit: link discovery (same-origin only, depth and page caps honoured); selector preference
  order; redaction of password fields, tokens and emails; destructive-name refusal list;
  private-IP refusal.
- Integration: a fixture app with five routes, a menu, a dialog and a form — the scan produces
  the expected page count and element counts, and the JSON contains no field value and no email.
- E2E: the same fixture served locally, scanned in Chrome through the real handler, with the
  artifact uploaded to a running API on PGlite.
- Failure paths: no Chrome → job `BLOCKED` with a reason; unreachable URL → `BLOCKED`; 404 first
  page → `BLOCKED`, never a partial success reported as complete.

## Acceptance criteria

1. Scanning the fixture app yields exactly the routes it has, and no more.
2. `scan.json` contains zero password values, zero field values and zero unredacted emails —
   asserted by a test that greps the artifact.
3. A scan of `http://169.254.169.254` or `http://10.0.0.5` is refused with a `BLOCKED` outcome
   and a message naming the reason.
4. A scan of a folder outside `authorizedRoots` is refused before a browser is launched.
5. With no Chrome installed, the job is `BLOCKED` and the API stores no `tour_scan_runs` row
   claiming success.
6. Page and element counts in `tour_scan_runs` equal the counts in `scan.json`.
7. A scan of a 40-route app stops at `maxPages` and says so in the result, rather than silently
   truncating.
8. The scanner never issues a non-GET request — asserted by recording all requests in the E2E
   test.

## Risks

- Crawling a real client application may hit authenticated pages and log the agent out.
  Mitigation: the existing optional `auth` block signs in once; the scanner never touches the
  logout control and never visits `/logout`.
- Real apps are slow; the job has a hard timeout (default 300 s) and reports `BLOCKED` with the
  pages completed so far.
