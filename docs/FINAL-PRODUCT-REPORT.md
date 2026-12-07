# DevProof - final product report

Date: 2026-12-07
Repository: `main`, 20 commits, 359 tracked files.
Stack: pnpm monorepo, TypeScript strict, Fastify API, React dashboard, separate React client portal, Node local agent, Drizzle + pglite/Postgres.

This report separates what was built and actually run from what was written but
not exercised. Nothing in the "verified" sections is an estimate: every number
below comes from a command whose output is quoted in the phase reports under
`docs/PHASE-*-REPORT.md`.

## How to run it

```bash
pnpm install
cp deploy/.env.example .env
pnpm db:migrate
pnpm dev:api          # http://127.0.0.1:4000  (API + Swagger at /docs)
pnpm dev:dashboard    # http://127.0.0.1:5173
pnpm --filter @devproof/client-portal dev   # http://127.0.0.1:5174
DEVPROOF_HOME=~/.devproof pnpm --filter @devproof/local-agent start
pnpm test             # 29 files, 234 tests
```

The local agent is paired from the dashboard with a pairing code, and an owner
authorizes the folders it may touch.

## 1. Implemented and verified

Each line names the evidence.

- **Platform**: 4 apps (`api-server`, `dashboard`, `client-portal`, `local-agent`) and 22 packages. `git ls-files | wc -l` = 359. Migrations run on API start (6 migrations).
- **Auth and RBAC**: session cookies `HttpOnly; Secure; SameSite=Lax` in production, capability checks per route, four roles. Verified: login, forged-cookie rejection, REVIEWER cannot create a project (403), login rate limiting.
- **Projects, clients, versions, activity log**: created and read through the API in every demo run.
- **Local agent**: pairing code, per-project authorized folders, a job registry whose payload schemas reject smuggled fields (a `command` field is `BLOCKED` as `INVALID_PAYLOAD`), and a `CLOUD_ONLY` refusal for server-executed job types. Verified with a real paired agent executing analysis, unit tests, screenshot capture and video recording.
- **Project analyzer**: static analysis, persisted report, verified versus inferred findings kept apart. A 12-file sample produced technologies, dependencies, routes and findings that were read back through the API.
- **QA engine**: unit, integration, E2E and responsive runs stored with per-case results; a PASSED case cannot be stored without an execution id (database constraint). Verified: a real Vitest run through the agent, `12 passed / 0 failed` in the delivery demo.
- **Visual demo studio**: screenshot capture and video recording through the agent. Verified: 10 screenshots and 2 videos in the demo database, used as delivery evidence.
- **Documentation generator**: four documents (technical, functional, developer, client) generated from the stored analysis, versioned, with a manual edit that conflicts instead of silently overwriting, plus Markdown, HTML and PDF export through headless Chrome. Verified: `pdf=200 bytes=27834`, `file: PDF document, version 1.4, 2 pages`.
- **Report engine**: delivery report built from recorded data only; readiness is computed, and where the data was thin it printed `NOT_READY` rather than a flattering number. Markdown, HTML and PDF exports all answered 200 with real bytes.
- **Approval engine**: an approval binds a set of content hashes, expires, keeps a decision history, and `verify` reports `CONTENT_CHANGED` when the content no longer matches. Verified: approve, reject, expiry, and the workflow refusing to publish content added after the approval (`NOT_APPROVED`).
- **Cloud and sync**: driver layer for queue and storage with local drivers doing the work, `GET /api/v1/meta/drivers` reporting per driver what actually ran. Sync: plan, reconcile, offline queue, hash comparison, conflict rows with explicit resolutions. Verified by package tests and API tests.
- **Client portal**: a separate app on its own origin with a token-only API. Links are unique, optionally password-protected, expirable and revocable, every open is logged, and the page renders Arabic RTL and English LTR with Latin runs isolated inside the Arabic page. Verified: each link sees only its own files, a foreign file id answers 404, expired and revoked links answer 403.
- **AI assistant**: provider configuration with the key encrypted at rest, never returned by any endpoint and redacted from logs; a no-key mode where the whole product still works; facts-only answers with fabricated facts rejected and injection signals flagged; token and cost accounting per call. Verified against local stubs that reproduce the providers' response shapes and status codes.
- **Workflow orchestration**: the ten-step delivery workflow with dependency gating, resumable runs, failure preservation, an approval gate and a delivery link. Verified end to end in the running app: steps 1-7 completed, step 8 waiting, 9-10 pending, `deliveryComplete: false`; after approval all ten completed, 14 artifacts published, delivery URL issued.
- **Security hardening**: protective headers, validated correlation ids, structured request logs, and a 13-test security matrix (cross-organization sweep over 14 read routes, cross-client file access, expired and revoked links, approval bypass on the portal route and on the job route, invalid sync input, AI permission and injection attempts).
- **Deployment assets**: three Dockerfiles, a compose stack, two nginx configs, development and production env examples, backup and restore scripts, and `/health/ready`.
- **Test suite**: `npx vitest run` -> **29 files, 234 tests passed**. Phase reports quote each phase's own run.

## 2. Implemented but not fully verified

- **Container images and the compose stack**: written and reviewed, never built or started. `docker --version` -> `command not found` in this workspace. Same for both nginx configs (no nginx here).
- **Redis and S3 drivers**: implemented behind the same interfaces as the local drivers and unit-tested, but never pointed at a live Redis or S3. `GET /api/v1/meta/drivers` says so per driver.
- **Live AI provider round trip**: the one thing that could not be verified. There is no provider key here and the network does not reach provider endpoints, so every connection outcome was tested against stubs that return the providers' real response shapes and status codes. No live call is claimed.
- **Postgres**: all tests and demos ran on pglite. The schema, migrations and queries are Postgres SQL, but a real Postgres server was never started here.
- **Backup and restore scripts**: `bash -n` clean, never rehearsed against a database, because `pg_dump` has no server to talk to here.
- **Rate limiting**: in-process memory, so per node. Behind a load balancer it needs a shared store.

## 3. Partially implemented

- **Observability**: structured JSON logs with timestamp, severity, module, user id, organization id, correlation id, route, status and duration; liveness and readiness endpoints. No metrics, tracing or alerting, and no log viewer in the dashboard.
- **Workflow scheduling**: a run advances when it is asked to (`POST /workflows/:id/run` or a step retry). No background tick resumes waiting runs on its own.
- **Artifact sync**: records sync state per artifact with a content hash; it does not push bytes to a remote object store.
- **AI**: single-turn analysis operations with cost accounting. No streaming, no tool use, no multi-turn chat.
- **Client portal**: one portal per project with branding, password, expiry and revocation. No custom domains and no email delivery of links; the link is shown to the owner.
- **PDF**: generated by driving the local Chrome. It works here and is verified, but it needs Chrome present in the API image.

## 4. Not implemented

- Billing, plans or subscriptions.
- SSO/OIDC/SAML.
- Native mobile apps.
- Outbound email or SMS notifications; notifications are in-app rows, and the `NOTIFICATION_DELIVERY` job type writes those rows.
- A separate worker process: server-side job types run inside the API by design.
- A CI pipeline file.

## 5. Blocked

Nothing is blocked on a decision. Two things would extend verification and both
need something this environment does not have:

- **A live AI provider key** (and outbound network to the provider) to verify the live round trip. Everything else about the AI layer is verified against stubs.
- **A Docker host** to build and start the images and to rehearse backup and restore against Postgres.

Neither blocks the product from running: it runs today with the local drivers, AI
off, and a single API process.

## Honesty notes

- No metric is invented. Where the data was insufficient the report engine printed `NOT_READY`, the readiness endpoint answered 503 with the failing component, and the workflow marked `deliveryComplete: false`.
- `BLOCKED` never becomes `PASSED`: an agent job that cannot run is stored as a failed job carrying the `BLOCKED` code, and a workflow step that cannot prove its result fails with the reason.
- Every claim in this document is traceable to a command in `docs/PHASE-01-REPORT.md` ... `docs/PHASE-16-REPORT.md`.
