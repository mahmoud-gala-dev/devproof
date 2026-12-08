# Deploying DevProof to a public URL (single container on Railway)

This is the runbook for putting DevProof behind a stable HTTPS address. It is the
shortest path that actually runs the whole product: the API, the dashboard, the
job loop that lives inside the API process, the embedded Postgres and the
artifact store.

## Why not Vercel

Vercel functions have a read-only filesystem with a writable `/tmp` that does not
survive the instance, and a request can only run for 300 seconds on the Hobby
plan (https://vercel.com/docs/functions/runtimes,
https://vercel.com/docs/functions/limitations). DevProof needs the opposite: a
long-running Fastify process that also runs the job loop, a writable directory
for artifacts, and a database directory that outlives a request. The dashboard
alone would fit Vercel as a static site, but it calls `/api/v1` on its own origin
(`apps/dashboard/src/lib/api.ts`) and the API has no CORS plugin, so splitting
them would mean changing application code and running the API somewhere else
anyway.

## What runs where

One container (`deploy/Dockerfile.app`), one volume, one public port:

| Piece | Where | Notes |
| --- | --- | --- |
| `apps/api-server` | same container, loopback `:4000` | Also runs migrations on start and the server-side job types. |
| `apps/dashboard` | static build in the same container | Served by nginx from `/app/apps/dashboard/dist`. |
| nginx | same container, `:8080` public | Proxies `/api/` and `/health` to the API, so page and API share an origin; `/docs` (Swagger) is closed here. |
| Database | PGlite directory `/app/data/pg` on the volume | Real Postgres compiled to WASM, the same engine every test in this repo ran on. |
| Artifacts | `/app/data/artifacts` on the volume | `STORAGE_DRIVER=local`. |
| Jobs | `jobs` table in the same database | `QUEUE_DRIVER=local`, claimed with `FOR UPDATE SKIP LOCKED` inside the API process. |
| `apps/local-agent` | the developer's machine | Never a container. |
| Client portal app | not deployed yet | Optional second static container; see `deploy/Dockerfile.portal`. |

Two processes in one container (the API and nginx) are supervised by
`deploy/entrypoint.sh`: it seeds once, starts the API, waits for `/health`, then
starts nginx. If either exits, the container exits and the platform restarts it.

## Cost

Railway's Free Trial gives $5 of credit for 30 days with no credit card, which is
enough for this container plus a small volume. After that the Hobby plan is $5 a
month including $5 of usage (https://railway.com/pricing). Nothing else in this
deployment is paid: no managed database, no Redis, no object storage, no domain.

## One-time setup

1. Create a Railway account at https://railway.com (GitHub sign-in is easiest).
2. Create an account token at https://railway.com/account/tokens and keep it out
   of chat: it is stored through a vault link, and the deploy reads it from there.

## Deploy

```bash
npm i -g @railway/cli
railway login --token "$RAILWAY_TOKEN"        # token from the vault, never echoed
railway init --name devproof                  # creates the project
railway volume add --mount-path /app/data     # PGlite database and artifacts
railway variables \
  --set 'NODE_ENV=production' \
  --set 'PUBLIC_PORT=8080' \
  --set 'DATABASE_URL=pglite:///app/data/pg' \
  --set 'ARTIFACT_ROOT=/app/data/artifacts' \
  --set 'COOKIE_SECURE=true' \
  --set 'QUEUE_DRIVER=local' \
  --set 'STORAGE_DRIVER=local' \
  --set "SEED_OWNER_EMAIL=$SEED_OWNER_EMAIL" \
  --set "SEED_OWNER_PASSWORD=$SEED_OWNER_PASSWORD" \
  --set 'LOG_LEVEL=info'
railway up --detach                           # builds deploy/Dockerfile.app
railway domain                                # prints the https://…up.railway.app address
railway variables --set "PUBLIC_API_URL=https://<the printed domain>"
```

The service target port must be **8080** (nginx), not 4000: the API only listens
on loopback. `railway.toml` in the repository root sets the builder, the
Dockerfile path and the health check path (`/health/ready`); the target port is a
service setting, not a file setting.

## Verify

```bash
BASE=https://<the printed domain>
curl -s "$BASE/health"        # {"status":"ok","database":"ok",...}
curl -s "$BASE/health/ready"  # 200 when database, artifact root and queue answer
curl -s -o /dev/null -w '%{http_code}\n' "$BASE/"          # 200, the dashboard
curl -s -o /dev/null -w '%{http_code}\n' "$BASE/docs"      # 404, Swagger UI is closed at the edge
curl -s -X POST "$BASE/api/v1/auth/login" \
  -H 'content-type: application/json' \
  -d '{"email":"owner@devproof.local","password":"<the seeded password>"}'
```

A login answers with a session cookie. A 401 means the seed did not run (check
`SEED_OWNER_PASSWORD` in the service variables and the container logs).

## Data and backup

Everything that matters is on the volume at `/app/data`:

- `pg/` the PGlite data directory.
- `artifacts/` content-addressed artifact files.

`scripts/backup.sh` and `scripts/restore.sh` work against `DATABASE_URL` and
`ARTIFACT_ROOT`, so a backup is one command inside the container
(`railway ssh` then `./scripts/backup.sh /app/data/backups/$(date -u +%F)`), or a
copy of the volume. Keep the copy off the host.

## Moving to a managed database later

Nothing in the code changes. Set `DATABASE_URL=postgres://user:pass@host:5432/devproof`
and the API's `runMigrations` creates the schema on the next start. The same
applies to `QUEUE_DRIVER=redis` with `REDIS_URL`, and `STORAGE_DRIVER=s3` with
`S3_BUCKET` and credentials. Managed Postgres on Railway needs the Hobby plan.

## What was verified, and what was not

Verified locally before this file was written, on Node 22.23 with pnpm 10.34.9:

- `pnpm install --frozen-lockfile` and `pnpm -r build` on the repository root.
- The API in `NODE_ENV=production` against a PGlite directory: `/health`,
  `/health/ready` (database, local artifact root and sql queue all `ok`) and
  `/docs` answering 200 on loopback. The nginx config closes `/docs` to the
  outside; that rule itself was not exercised here (no nginx in this sandbox).
- `packages/database/dist/cli/seed.js` creating the organization and the owner
  login, and a successful `POST /api/v1/auth/login` with that login.
- The dashboard build (`apps/dashboard/dist/index.html` plus `assets/`), served
  through a stand-in for the nginx rules (static files, SPA fallback, `/api/`,
  `/health` proxied): page, deep link, asset, health, login and an authenticated
  API call all answered from one origin.
- No default credential works: on a fresh database seeded with a strong password,
  `ChangeMe-DevProof-2026` returns 401 and unauthenticated `/api/v1/*` calls
  return 401.

Not verified, because the environment had no Docker daemon and no Railway
account: the image build itself, nginx serving the dashboard inside the
container, and the volume mount. The first deploy is where those get exercised.

## Deploying from the CLI (what actually worked)

`railway up` from the CLI does not pick up `railway.toml` on its own: the first
attempt built with Railpack and failed. Set the service instance once, then
deploy:

- `dockerfilePath=deploy/Dockerfile.app`
- `healthcheckPath=/health/ready`, `healthcheckTimeout=300`
- `restartPolicyType=ON_FAILURE`, `restartPolicyMaxRetries=10`
- service target port **8080** (nginx), volume mounted at `/app/data`

## The client portal on the same origin

`deploy/Dockerfile.app` builds `apps/client-portal` a second time with
`vite build --base=/p/`, and nginx serves that build under `/p/`, so a delivery
link such as `/p/<token>` runs on the same origin as the `/api/portal/...` calls
it makes. One container serves the dashboard, the portal and the API.

## Importing a prepared data directory

The image can carry a ready PGlite directory. Put it at `deploy/seed-data/pg`
(with `deploy/seed-data/artifacts` next to it) before `railway up`; the
entrypoint copies it onto the volume the first time the volume is empty, then the
seed skips itself because the owner already exists. The directory is ignored by
git: a database with real runs travels with the deploy, not with the repository.
