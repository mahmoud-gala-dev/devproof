# Phase 02 report - workspace and product layer

Scope: dashboard application, project management, client management, activity, jobs surface, settings - all against real persisted data.

## Status

| Area | Status | Evidence |
| --- | --- | --- |
| Fastify API (auth, users, clients, projects, versions, jobs, activity, overview, settings, notifications, meta) | Verified | 18 API tests pass against a real PGlite database; live calls recorded below |
| Client management | Verified | CRUD + delete guard covered by `apps/api-server/test/api.test.ts` and `packages/project-manager` tests |
| Project management (keys, sources, versions, archive, soft delete) | Verified | 8 project-manager tests, plus live API calls |
| Job queue and job API (idempotency, retries, progress) | Verified | 7 job-engine tests; live enqueue returns 201 then 200 on the same idempotency key |
| Dashboard: login, shell, overview, projects, project detail, clients, activity, settings, Part 2 placeholders | Verified by typecheck, production build and live HTTP | `pnpm build` output below; HTTP evidence below |
| OpenAPI / Swagger | Verified | 25 documented paths served at `/docs` |
| Dashboard unit tests | **Not implemented** | No component tests yet; only typecheck + build + live API checks |

## Commands run

```
$ pnpm --filter @devproof/dashboard typecheck
$ tsc -p tsconfig.json --noEmit          # 0 errors

$ pnpm --filter @devproof/dashboard build
vite v5.4.21 building for production...
✓ 2331 modules transformed.
dist/index.html                   0.82 kB │ gzip:   0.43 kB
dist/assets/index-BYYLc_F7.css   23.29 kB │ gzip:   5.15 kB
dist/assets/index-7Q_2Tak1.js   836.10 kB │ gzip: 244.86 kB
✓ built in 7.05s
```

Live end-to-end, API on :4000 with the seeded PGlite database and the dashboard dev server on :5173 proxying `/api`:

```
$ curl -s localhost:4000/health
{"status":"ok","database":"ok","version":"0.1.0","uptimeSeconds":4,"timestamp":"2026-12-07T00:11:27.113Z"}

$ curl -s -o /dev/null -w "%{http_code}" localhost:5173/
200   (html title: DevProof)

$ curl -s -X POST localhost:5173/api/v1/auth/login \
    -H 'content-type: application/json' \
    -d '{"email":"owner@devproof.local","password":"ChangeMe-DevProof-2026"}'
{"user":{"id":"9c6aafb3-...","email":"owner@devproof.local","name":"Workspace Owner",
  "role":"OWNER","organizationId":"eead852a-...","organizationName":"DevProof Workspace"},
 "expiresAt":"2026-12-14T00:11:34.644Z"}

$ curl -s -b cookies localhost:5173/api/v1/overview
{"projects":{"total":1,"active":1,"archived":0},"clients":{"total":1},
 "agents":{"total":0,"online":0},"jobs":{"queued":1,"running":0,"failed":0},
 "tests":{"runs":0,"failedResults":0,"artifacts":0},"pendingApprovals":0,
 "recentActivity":[{"action":"AUTH_LOGIN","summary":"Workspace Owner signed in", ...}]}

$ curl -s -b cookies "localhost:5173/api/v1/projects?page=1&pageSize=5"
{"items":[{"key":"nile-storefront","name":"Nile Storefront","type":"WEB_APP","status":"ACTIVE",
  "technologyTags":["react","vite","fastify"],"clientName":"Nile Retail", ...}]}
```

Earlier smoke checks against the same server recorded: unauthenticated request returns 401; invalid body returns 400 with a `VALIDATION_ERROR` envelope; duplicate project version returns 409; creating a client with projects returns 409; re-posting the same job idempotency key returns 200 instead of 201.

## What the dashboard contains

- Login page with validation and error surfacing; session restored from the cookie on reload.
- App shell: collapsible sidebar (14 entries, Part 2 entries badged), search box, notifications dropdown, theme toggle, English/Arabic toggle with full RTL.
- Overview: 7 stat cards from `/overview`, project status donut from real project rows, recent activity from the activity log.
- Projects: search, status filter, pagination, table with key/type/status/client/tags/versions/updated.
- Project detail: header actions (edit, archive/restore, delete with confirm), tabs for overview (counts, sources, versions), analysis, testing, screenshots, videos, activity, settings. Part 2 tabs render an explicit placeholder, not mock data.
- Clients: list with contact and project counts; client detail with contact card and its projects.
- Activity: paginated audit log.
- Settings: workspace name/locale/theme form (persists to the organization row) and member list.
- 404 page.

## Known limitations

- No automated dashboard tests (no Vitest/RTL component tests, no Playwright suite).
- The JavaScript bundle is 836 kB (245 kB gzipped) in a single chunk; route-level code splitting is not done yet.
- Job progress is polled, not streamed.
- Part 2 modules are placeholders by design.

## Visual verification

Rendered with headless Chrome (puppeteer-core against the local Chrome build) at 1440x960 against the running API and seeded database, then inspected. The images are committed under `docs/screenshots/`:

| Screenshot | What it confirmed |
| --- | --- |
| `01-login-dark.png` | Centered login card, brand, labels, filled inputs, primary button |
| `02-overview-dark.png` | 7 stat cards with live counts, status donut with legend, activity feed with action chips and relative times, Part 1 note |
| `03-projects-dark.png` | Project table: name + key, type, status badge, client, tag chips, version, updated |
| `04-clients-dark.png` | Client table with contact block and project count |
| `05-activity-dark.png` | Paginated audit log with action chips |
| `06-settings-dark.png` | Workspace form and member table |
| `07-part2-placeholder-dark.png` | Part 2 module page states explicitly that it is not built, and lists pending modules |
| `08-project-detail-dark.png` | Header badges and actions, tab bar, delivery counters, sources with monospace locators, versions with current marker |
| `09-overview-light.png` | Light theme tokens across cards, chart and feed |
| `10-overview-light-ar.png` | Arabic: sidebar moves to the right, all layout mirrors, labels and relative times are Arabic, chart and badges keep their alignment |

Console during the run: one expected `401` from the pre-login session probe and one `404` for the missing favicon. No React or runtime errors.

Known cosmetic gap: stat-card hints such as "1 active · 0 archived" are composed in English, so they stay Latin in the Arabic UI. Numbers and dates do localize.
