# DevProof deployment

This document describes how to run DevProof in production and how it differs from
development. Everything below was written for a real deployment. **No container
was built or started in this workspace**: there is no Docker daemon here. What
*was* verified here is the production-mode API process itself: `NODE_ENV=production`,
`COOKIE_SECURE=true`, `HOST=0.0.0.0`, and both health endpoints answering
(see `docs/PHASE-16-REPORT.md` for the exact output).

## What runs where

| Piece | Where it runs | Notes |
| --- | --- | --- |
| API (`apps/api-server`) | server container | All HTTP: dashboard API, agent API, client portal API. Executes the server-side job types itself. |
| Dashboard (`apps/dashboard`) | static, nginx | Talks to the API on the same origin under `/api/`. |
| Client portal (`apps/client-portal`) | static, nginx | Only `/api/portal/`; no session, no capabilities. |
| Local agent (`apps/local-agent`) | the developer's machine | Paired with a token, restricted to authorized folders and the job registry. Never a server container. |
| Postgres | server | Migrations run on API start (`runMigrations`). |
| Redis | server | Only when `QUEUE_DRIVER=redis`. |
| Object storage (S3/MinIO) | server | Only when `STORAGE_DRIVER=s3`. |

There is no separate worker process: documentation generation, report
generation, AI analysis, artifact sync, portal publication and notification
delivery run inside the API process, which is why the compose file has no worker
service.

## Development

```
pnpm install
cp deploy/.env.example .env            # pglite file database, local storage
pnpm db:migrate
pnpm dev:api                           # http://127.0.0.1:4000
pnpm dev:dashboard                     # http://127.0.0.1:5173
```

The client portal dev server runs with `pnpm --filter @devproof/client-portal dev`
on port 5174. The local agent: `DEVPROOF_HOME=~/.devproof pnpm --filter @devproof/local-agent start`.

## Production

1. Copy `deploy/.env.production.example` to `deploy/.env.production` and replace
   every `CHANGE_ME`. Nothing secret is committed; `.env*` files are ignored
   except the two examples.
2. Generate the secrets you need:
   - `POSTGRES_PASSWORD`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`: `openssl rand -hex 24`
   - `AI_ENCRYPTION_KEY`: `openssl rand -base64 32` (only if you want AI; the
     product works with AI off)
3. Build and start:
   ```
   cd deploy
   docker compose --env-file .env.production up -d --build
   ```
4. Check readiness, not just liveness:
   ```
   curl -s http://localhost:4000/health        # {"status":"ok",...}
   curl -s http://localhost:4000/health/ready  # 200 when database, storage and queue answer
   ```
   `/health/ready` answers 503 and names the failing component when it is not ready.
5. Migrations run automatically when the API starts. To run them separately:
   `pnpm db:migrate` with `DATABASE_URL` set.

### Deploying one component at a time

- **API**: `docker build -f deploy/Dockerfile.api -t devproof-api .` then run with
  the production env file. It needs `DATABASE_URL`, `ARTIFACT_ROOT` (or S3), and
  `PUBLIC_API_URL`. Expose 4000 behind TLS; `COOKIE_SECURE=true` requires HTTPS.
- **Dashboard**: `docker build -f deploy/Dockerfile.dashboard -t devproof-dashboard .`
  `VITE_API_URL` defaults to `/api/v1`; nginx proxies `/api/` to `api:4000`
  (`deploy/nginx.conf`). If you host the API on another origin, set `VITE_API_URL`
  at build time and configure CORS there.
- **Client portal**: `docker build -f deploy/Dockerfile.portal -t devproof-portal .`
  Its nginx config (`deploy/nginx-portal.conf`) exposes only the app and
  `/api/portal/`, and adds a strict CSP.
- **Local agent**: install Node 22 on the developer machine, run
  `pnpm --filter @devproof/local-agent build && pnpm --filter @devproof/local-agent start`,
  then pair it from the dashboard with a pairing code. The agent's authorized
  folders are granted per project by an owner.

## Backup

`scripts/backup.sh` writes `database.sql.gz`, `artifacts.tar.gz` and `SHA256SUMS`
into a timestamped directory:

```
DATABASE_URL=postgres://... ARTIFACT_ROOT=/app/data/artifacts ./scripts/backup.sh /backups/$(date -u +%F)
```

`pg_dump` must be the server's major version or newer; it refuses an older one and
leaves an empty file behind. `backup.sh` compares the two majors first and stops
with both versions named. The rehearsal behind this section ran against
PostgreSQL 17.12 with `pg_dump` 19 and restored into an empty database: all 39
tables matched row for row and the API served the restored data.

Run it from cron or a systemd timer, keep at least seven daily copies, and copy
them off the host. With `STORAGE_DRIVER=s3` back up the bucket with the object
store's own tooling instead of `artifacts.tar.gz`.

## Restore

```
DATABASE_URL=postgres://... ARTIFACT_ROOT=/app/data/artifacts ./scripts/restore.sh /backups/2026-12-07
```

The script verifies the checksums, restores the dump with `psql` and unpacks the
artifacts. Restore into a fresh database and empty artifact root; it overwrites
what it finds. Afterwards start the API and confirm `/health/ready` answers 200.

## Health checks

| Endpoint | Meaning |
| --- | --- |
| `GET /health` | Liveness. Process up, database answers `select 1`. |
| `GET /health/ready` | Readiness. Database, artifact storage writable, queue reachable; 503 with the failing component otherwise. |

Both are unauthenticated and contain no configuration beyond driver names.

## Development versus production

| Setting | Development | Production |
| --- | --- | --- |
| `NODE_ENV` | development | production |
| Database | pglite file under `./data` | Postgres 16 |
| `COOKIE_SECURE` | false | true (HTTPS only) |
| `QUEUE_DRIVER` | local | redis |
| `STORAGE_DRIVER` | local | s3 |
| Logging | pretty, debug | JSON, info |
| Rate limits | permissive | 600 requests/min, 10 login attempts/min per IP |

The Redis and S3 drivers are implemented and unit-tested against their
interfaces, but no live Redis or S3 instance was available in this workspace, so
those drivers were never exercised end to end. `GET /api/v1/meta/drivers` reports
exactly that, per driver.

## Secrets

- Never committed: `.env`, `.env.production`, keys, tokens.
- The AI provider key is stored encrypted with `AI_ENCRYPTION_KEY`, never
  returned by any endpoint, and redacted from logs.
- Session cookies are `HttpOnly`, `SameSite=Lax` and `Secure` in production.
- Rotating `AI_ENCRYPTION_KEY` invalidates stored provider keys; re-enter them
  from the dashboard afterwards.
