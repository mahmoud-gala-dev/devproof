# Phase 2 report: the project scanner

Branch `feat/tour-studio-phase-2`, stacked on `feat/tour-studio-phase-1` (PR 2 is
still open, so this PR is based on that branch, not on `main`). Nothing merged.

The five open decisions were answered before this phase started; the ones that
touch the scanner are applied here: the scanner runs on the developer machine
only, and a scan that did not run is reported as blocked, never as a pass.

## What was built

| Piece | Where |
| --- | --- |
| Crawl, extraction, selectors, redaction, URL fence | `packages/tour-scanner` (new) |
| Playwright adapter behind a small `ScannerPage` interface | `packages/tour-scanner/src/playwright-page.ts` |
| `TOUR_SCAN` job type, payload and handler | `packages/shared-types`, `packages/agent-protocol`, `apps/local-agent/src/handlers/tour-scan.ts` |
| Recording and listing scans | `TourService.recordScanRun` / `listScanRuns`, `POST|GET /api/v1/projects/:projectId/tour-scans` |
| Job type widening | migration `0008_tour_scan_job_type.sql`, additive |

## The fences, in the order they run

1. **URL fence** before a browser exists: loopback, link-local, RFC 1918 and
   unspecified addresses are refused unless the project source itself is local;
   `file:`, `mailto:` and logout paths are refused. The refusal is a `BLOCKED`
   job result with the reason in it.
2. **Folder fence** when the payload carries a `folderPath`, through the existing
   `resolveAuthorizedPath`.
3. **Browser fence**: no Chrome means `BLOCKED`, and no `tour_scan_runs` row is
   written that could look like a finished scan.
4. **Crawl policy**: same origin, http(s) only, no downloads, no `mailto:`/`tel:`,
   each route once, `maxPages` and `maxDepth` caps, and `truncated: true` when the
   cap stopped the crawl.
5. **Read policy**: no field value is ever read, password and secret-named fields
   are skipped inside the page, and visible text is redacted (emails, phone
   numbers, long hex and base64) before it is stored.

The API refuses a `PASSED` scan with zero pages with a 409, so an empty crawl
cannot be stored as success.

## Tests

```
npx vitest run packages   →  26 files, 199 passed, 5 skipped (204)
npx vitest run apps       →  13 files, 120 passed (120)
```

Phase 1 was 37 files, 293 passed, 5 skipped (298). Now 39 files, 319 passed, 5
skipped (324).

- `packages/tour-scanner/test/scanner.test.ts` (16, no browser): the URL fence
  (link-local, private, loopback, `file:`, logout), the localhost exception, link
  policy, depth and page caps, `truncated`, a failing page surfacing instead of a
  silent gap, selector preference and stability, redaction of emails, phones and
  tokens, secret-field refusal, the probe allow/deny lists, and counts matching
  the pages.
- `packages/tour-scanner/test/scan.e2e.test.ts` (6, real Chrome): a five-route
  fixture app with a menu, a form with a password field, a dialog, a table and
  cards. Asserts exactly five routes, nothing off-origin, `nonGet: []`, no
  password value and no email in the stored JSON, `[redacted]` present, the
  `data-testid` selector chosen as stable, the dialog and card counts, counts
  equal to the pages, and one screenshot per route.
- `apps/api-server/test/tours.test.ts` (+4): recording a scan with its counts,
  refusing a zero-page PASSED scan, recording a BLOCKED scan with its reason and
  listing it, and the reviewer/other-organization boundaries.

## What was not verified

- No real customer application was scanned. The fixture is a five-route app
  written for the test.
- The `TOUR_SCAN` handler itself was not executed end to end through a running
  agent against a running API; the scanner is proven in the package's browser
  test and the API recording is proven by the API test, but the wire between them
  (claim job, upload `scan.json`, report result) has not been run.
- `probeInteractions` is implemented as a policy (`isSafeToProbe`) but the click
  loop is not wired into the crawl yet; the scanner currently never clicks.
- The dashboard does not show scan state yet.
- `scan.json` is uploaded as an `OTHER` artifact; the dashboard's artifact view
  has not been checked with that kind.
