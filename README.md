# DevProof

DevProof collects and presents proof of a developer's work in one place: projects and versions, static analysis, test runs, screenshots and demo videos, generated documentation, delivery reports, approvals, and a read-only portal for the client. The dashboard is bilingual (English and Arabic with RTL), and nothing on it is estimated: every count comes from a row in the database, and a job that could not run is stored as `BLOCKED` rather than passed.

It runs on one machine with no external services: the database is PGlite (real Postgres compiled to WASM) stored in `./data`, artifacts go to the local filesystem, and the queue is a Postgres table. Redis for the queue and S3 for artifacts are implemented behind the same interfaces and are switched on by two environment variables; both were exercised against a real `redis-server` and a local S3-compatible server, as the drivers section below says.

## The four apps

| App | What it is | Port |
| --- | --- | --- |
| `apps/api-server` | Fastify 5 HTTP API (v1), Zod validation, OpenAPI and Swagger at `/docs` | 4000 |
| `apps/dashboard` | React 18 + Vite SPA: projects, clients, analysis, QA, demo studio, documentation, reports, AI, approvals, portals, workflows | 5173 |
| `apps/client-portal` | React 18 + Vite app on its own origin, token-only, one portal per project, optionally password protected, expirable and revocable | 5174 |
| `apps/local-agent` | Node CLI on the developer's machine: pairs with a token, works only inside authorized folders, runs analysis, tests, screenshots, video and PDF | none |

Twenty-two packages sit under `packages/`: database (Drizzle schema, migrations, PGlite/pg clients), authentication and RBAC, project manager, job engine, storage, QA engine, demo studio, documentation, reporting, approvals, portal, AI, workflows, sync, cloud drivers, security, logging, shared types and validation, agent protocol and control, project analyzer.

## Queue and storage drivers

Two settings pick the implementation, and no caller changes when they do:

- `QUEUE_DRIVER=local` (default) keeps jobs in the `jobs` table and claims them with `FOR UPDATE SKIP LOCKED`. `QUEUE_DRIVER=redis` plus `REDIS_URL` keeps Postgres as the record of what a job is while Redis holds the ordering: a pending list, a processing list and a delayed sorted set, claimed with one atomic `LMOVE`. A claimed id whose row is no longer `QUEUED` is dropped from the list, and completing, failing or cancelling a job clears it from Redis too.
- `STORAGE_DRIVER=local` (default) is the content-addressed filesystem store. `STORAGE_DRIVER=s3` puts the same keys in a bucket through `put`, `get`, `list`, `delete` and `exists`; set `S3_ENDPOINT` for MinIO or another S3-compatible server (addressed path-style) and leave it unset for AWS.

Neither endpoint reports the name it was configured with. `GET /health/ready` and `GET /api/v1/meta/drivers` run a live probe, a Redis `PING` with the real queue depth and an S3 `ListObjectsV2` under a probe prefix, and name the driver that answered. A Redis that is down makes readiness fail instead of claiming the redis driver is running.

## Quick start

Needs Node.js 22 and pnpm 10.

```bash
pnpm install --frozen-lockfile
pnpm -r build          # workspace packages are consumed through their dist/ output
pnpm db:migrate        # schema into ./data/pg
pnpm db:seed           # workspace and owner login

pnpm dev:api           # http://localhost:4000  (Swagger at /docs)
pnpm dev:dashboard     # http://localhost:5173
pnpm dev:portal        # http://localhost:5174
```

Log in as `owner@devproof.local` / `ChangeMe-DevProof-2026`. Change it by exporting `SEED_OWNER_EMAIL` and `SEED_OWNER_PASSWORD` before the first `pnpm db:seed`; once the user exists the seed does nothing.

The local agent, if you want to run jobs on your own machine:

```bash
DEVPROOF_HOME=~/.devproof pnpm --filter @devproof/local-agent dev
```

Get a pairing code from the dashboard under **Local Agents**, run `devproof-agent pair --server http://localhost:4000 --code <code>`, authorize the folders it may read, then run `devproof-agent start`. The agent executes a fixed registry of operations and nothing else.

No local setup at all: `docs/CODESPACES.md` describes the GitHub Codespace, which installs, builds, migrates, seeds and forwards all three ports on its own.

## Running work from the dashboard

Two panels in a project queue work for the paired local agent, and both read their payload shape from the agent's own handlers in `apps/local-agent/src/handlers/`:

- **Testing -> Start a test run** (`POST /api/v1/projects/:id/test-runs`) queues `UNIT_TEST`, `INTEGRATION_TEST`, `E2E_TEST` or `RESPONSIVE_TEST`. Browser kinds take the app URL and optional routes; unit and integration kinds take a folder the agent is authorized for. The agent's result is stored as a test run, and a run that could not execute is `BLOCKED`, never `PASSED`.
- **Screenshots -> Capture a screenshot** (`POST /api/v1/projects/:id/captures`) queues `SCREENSHOT_CAPTURE` with a viewport, an optional scenario name and a full-page flag; the image arrives through the agent's artifact upload and lands in the artifact store.

When no agent is paired and online, both endpoints answer `409` with the reason, and the panel says "No local agent is paired and online" instead of queueing a job nobody can claim.

## Push this to GitHub

The repository arrives as a git bundle. Cloning a bundle already sets `origin` to the bundle file, so `git remote add origin ...` fails with `remote origin already exists`. Point the existing remote at GitHub instead. PowerShell on Windows:

```powershell
git clone <the-bundle-file>.bundle devproof
cd devproof
git remote set-url origin https://github.com/mahmoud-gala-dev/devproof.git
git push -u origin main
```

If you would rather keep the bundle as a remote, rename it first (`git remote rename origin bundle`) and then add GitHub as `origin`.

## Tests

```bash
pnpm test      # 253 tests in 33 files, one skipped when no Redis server answers
pnpm verify    # build, then typecheck, then the tests
```

The redis driver tests talk to a real Redis at `redis://127.0.0.1:6379` unless `DEVPROOF_TEST_REDIS_URL` says otherwise; with no server answering they are skipped and say so, so a green run never means the redis driver was proven when it was not.

The browser-driven parts (QA engine E2E and responsive runs, screenshots, video capture, PDF export) drive a real browser. They look for `CHROME_PATH`, then `/usr/bin/google-chrome`, `/usr/bin/chromium` and `/usr/bin/chromium-browser`. With no browser present those cases are stored as `BLOCKED` and never become `PASSED`.

## Configuration

Copy `deploy/.env.example` to `.env` at the repository root. The API (`pnpm dev:api`, or `node apps/api-server/dist/index.js`) and both database CLIs load it with Node's built-in loader; a variable you export in the shell wins over the file. Nothing secret is committed: `.env*` is ignored except `deploy/.env.example` and `deploy/.env.production.example`.

| Variable | Default | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | `pglite://<repo>/data/pg` | `pglite://<path>` for embedded Postgres (relative paths resolve from the repository root), or `postgres://...` for a server |
| `PORT` / `HOST` | `4000` / `127.0.0.1` | API listener |
| `ARTIFACT_ROOT` | `<repo>/data/artifacts` | Local artifact storage |
| `SESSION_COOKIE_NAME` | `dp_session` | Session cookie name |
| `SESSION_TTL_HOURS` | `168` | Session lifetime |
| `COOKIE_SECURE` | `false` | Set `true` in production, behind TLS |
| `QUEUE_DRIVER` | `local` | `local` (Postgres table) or `redis` |
| `REDIS_URL` | unset | Required when `QUEUE_DRIVER=redis`. `redis://127.0.0.1:6379`, or `redis://:password@host:6379` for a server with `requirepass` |
| `STORAGE_DRIVER` | `local` | `local` filesystem or `s3` |
| `S3_BUCKET` | unset | Required when `STORAGE_DRIVER=s3` |
| `S3_REGION` | `us-east-1` | Region the SDK signs for |
| `S3_ENDPOINT` | unset | S3-compatible endpoint (MinIO, another vendor); omit for AWS |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY` | unset | Credentials; omit to use the AWS default chain |
| `LOG_LEVEL` | `info` | pino level |
| `AI_ENCRYPTION_KEY` | unset | At least 16 characters. Without it no AI provider key can be stored, and every other module still works |

## Backup and restore

`scripts/backup.sh` writes `database.sql.gz`, `artifacts.tar.gz` and `SHA256SUMS` into a timestamped directory. `scripts/restore.sh` verifies those checksums, loads the dump into `$DATABASE_URL` and unpacks the artifacts. Both read `DATABASE_URL` and `ARTIFACT_ROOT`.

`pg_dump` refuses a server newer than itself and leaves an empty file behind, so `backup.sh` now compares the two majors first and stops with `pg_dump 14 cannot dump a 17 server` before writing anything.

Rehearsed against a real PostgreSQL 17.12 server holding the app's own data (2 projects, 1 organization, 1 user, 3 audit rows, 7 migrations): the dump was restored into an empty database, all 39 tables matched row for row, `SHA256SUMS` verified, 129 artifact files came back, and the API started against the restored database, accepted the owner login and listed both projects.

## Documentation

- `docs/FINAL-PRODUCT-REPORT.md`: the product, what is verified and what is not, in one place.
- `docs/PART-2-FINAL-REPORT.md`: the second half of the build, phase by phase.
- `docs/PHASE-01-REPORT.md` ... `docs/PHASE-16-REPORT.md`: each phase with the commands and output behind its claims.
- `docs/architecture/ARCHITECTURE.md`: how the pieces fit, and where the seams are.
- `docs/DEPLOYMENT.md` and `deploy/`: containers, compose stack, nginx, backup and restore.
- `docs/LOCAL_AGENT_GUIDE.md`: pairing the agent and the folders it may touch.
- `docs/CODESPACES.md`: the Codespace, in English with an Arabic summary.

## What is not verified

- **The container images and the compose stack were never built or started.** There is no Docker daemon in the environment where this was written, so the Dockerfiles, the compose file and both nginx configs are written and reviewed, not executed.
- **No real deployment has run.** The API was started against a real Postgres server here and health-checked; nothing else was deployed.
- **The S3 driver has never talked to AWS S3.** It was exercised against a local S3-compatible server (`s3rver`): put, get, list, delete, a direct HTTP GET of the stored object, and readiness reporting the `s3` driver. AWS itself needs credentials this environment does not have.
- **The Redis driver was exercised against a real `redis-server` 7.4.1 built from source here**, not against a managed Redis: `PING`, a job going into the pending list, being claimed out of it, completing, cancelling, the depth the queue reported, and a `requirepass` server refusing an unauthenticated client while the API with the right password reported ready. No TLS, no cluster.
- **The test suite still runs on PGlite.** Migrations, seed, backup and restore were rehearsed against a real PostgreSQL 17.12 server, but the tests themselves run against embedded Postgres, not a server.
- **No live AI provider call.** There was no key and no route to a provider endpoint, so the provider paths were tested against stubs that reproduce their response shapes and status codes.
