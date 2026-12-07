# DevProof

DevProof collects and presents proof of a developer's work in one place: projects and versions, static analysis, test runs, screenshots and demo videos, generated documentation, delivery reports, approvals, and a read-only portal for the client. The dashboard is bilingual (English and Arabic with RTL), and nothing on it is estimated: every count comes from a row in the database, and a job that could not run is stored as `BLOCKED` rather than passed.

It runs on one machine with no external services: the database is PGlite (real Postgres compiled to WASM) stored in `./data`, artifacts go to the local filesystem, and the queue is a Postgres table. Postgres, Redis, S3 and Docker are optional production swaps behind the same interfaces.

## The four apps

| App | What it is | Port |
| --- | --- | --- |
| `apps/api-server` | Fastify 5 HTTP API (v1), Zod validation, OpenAPI and Swagger at `/docs` | 4000 |
| `apps/dashboard` | React 18 + Vite SPA: projects, clients, analysis, QA, demo studio, documentation, reports, AI, approvals, portals, workflows | 5173 |
| `apps/client-portal` | React 18 + Vite app on its own origin, token-only, one portal per project, optionally password protected, expirable and revocable | 5174 |
| `apps/local-agent` | Node CLI on the developer's machine: pairs with a token, works only inside authorized folders, runs analysis, tests, screenshots, video and PDF | none |

Twenty-two packages sit under `packages/`: database (Drizzle schema, migrations, PGlite/pg clients), authentication and RBAC, project manager, job engine, storage, QA engine, demo studio, documentation, reporting, approvals, portal, AI, workflows, sync, cloud drivers, security, logging, shared types and validation, agent protocol and control, project analyzer.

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

It prints a pairing code; paste it in the dashboard under **Local Agents**, then authorize the folders it may read.

No local setup at all: `docs/CODESPACES.md` describes the GitHub Codespace, which installs, builds, migrates, seeds and forwards all three ports on its own.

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
pnpm test      # 234 tests in 29 files
pnpm verify    # build, then typecheck, then the tests
```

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
| `STORAGE_DRIVER` | `local` | `local` filesystem or `s3` |
| `LOG_LEVEL` | `info` | pino level |
| `AI_ENCRYPTION_KEY` | unset | At least 16 characters. Without it no AI provider key can be stored, and every other module still works |

## Documentation

- `docs/FINAL-PRODUCT-REPORT.md`: the product, what is verified and what is not, in one place.
- `docs/PART-2-FINAL-REPORT.md`: the second half of the build, phase by phase.
- `docs/PHASE-01-REPORT.md` ... `docs/PHASE-16-REPORT.md`: each phase with the commands and output behind its claims.
- `docs/architecture/ARCHITECTURE.md`: how the pieces fit, and where the seams are.
- `docs/DEPLOYMENT.md` and `deploy/`: containers, compose stack, nginx, backup and restore.
- `docs/LOCAL_AGENT_GUIDE.md`: pairing the agent and the folders it may touch.
- `docs/CODESPACES.md`: the Codespace, in English with an Arabic summary.

## What is not verified

The phase reports are careful about this, and the same holds here:

- **The container images and the compose stack were never built or started.** There was no Docker daemon in the environment where this was written. The Dockerfiles, the compose file and both nginx configs are written and reviewed, not executed.
- **No real deployment has run.** The API in production mode was started and health-checked; nothing else.
- **The Redis and S3 drivers were never pointed at a live Redis or S3.** They are unit-tested behind the same interfaces as the local drivers, and `GET /api/v1/meta/drivers` reports per driver what actually ran.
- **Every test and demo ran on PGlite, not a Postgres server.** The schema, migrations and queries are Postgres SQL, but no server was started here.
- **Backup and restore were syntax-checked, not rehearsed**, because `pg_dump` had nothing to talk to.
- **No live AI provider call.** There was no key and no route to a provider endpoint, so the provider paths were tested against stubs that reproduce their response shapes and status codes.
- **No CI pipeline file.** The steps are documented, not automated.
