# Phase 16 - Production deployment

Date: 2026-12-07

## BUILT

- `deploy/Dockerfile.api`: multi-stage build of the API, non-root user (uid 10001), `NODE_ENV=production`, `HOST=0.0.0.0`, a `HEALTHCHECK` that calls `/health/ready`, and an artifact volume at `/app/data/artifacts`.
- `deploy/Dockerfile.dashboard` and `deploy/Dockerfile.portal`: static builds served by nginx, each with its own config (`deploy/nginx.conf`, `deploy/nginx-portal.conf`). The dashboard proxies `/api/` and `/health` to the API and falls back to `index.html`; the portal exposes only the app and `/api/portal/` and adds a strict CSP.
- `deploy/docker-compose.yml`: postgres, redis, minio, api, dashboard, portal with health checks, named volumes, restart policies and env files. No worker service, because the server-executed job types run inside the API.
- `deploy/.env.example` (development) and `deploy/.env.production.example` (production template with `CHANGE_ME` placeholders). The real `.env.production` stays git-ignored; only the two examples are tracked.
- `scripts/backup.sh`: `pg_dump` + artifact tarball + `SHA256SUMS` into a timestamped directory.
- `scripts/restore.sh`: verifies the checksums, restores with `psql`, unpacks artifacts, then tells you to check `/health/ready`.
- `GET /health/ready`: readiness for database, artifact storage (writable root) and queue, answering 503 and naming the failing component when something is not ready. `GET /health` remains liveness.
- `docs/DEPLOYMENT.md`: what runs where, development vs production, per-component deploy steps, migrations, backup, restore, health checks and the secrets policy.

## RAN

```
bash -n scripts/backup.sh && bash -n scripts/restore.sh          -> both parse
python3 -c "import yaml; yaml.safe_load(open('deploy/docker-compose.yml'))" -> services: postgres, redis, minio, api, dashboard, portal
npx tsc -p apps/api-server/tsconfig.json --noEmit                 -> clean
npx vitest run                                                    -> 29 files, 234 tests passed
```

Production-mode smoke test of the real process (`NODE_ENV=production PORT=4010 HOST=127.0.0.1 COOKIE_SECURE=true ARTIFACT_ROOT=/tmp/devproof-prod-artifacts node apps/api-server/dist/index.js`):

```
== /health
HTTP/1.1 200 OK
{"status":"ok","database":"ok","version":"0.1.0","uptimeSeconds":6,...}

== /health/ready
{
  "status": "ready",
  "checks": {
    "database": {"ok": true, "detail": "select 1 answered"},
    "storage":  {"ok": true, "detail": "local driver, artifact root writable"},
    "queue":    {"ok": true, "detail": "local driver, 0 job(s) queued"}
  },
  "drivers": {"queue": "local", "storage": "local"}
}

== security headers in production mode
x-correlation-id: 4c898f80-bf78-42dd-a1fd-3eb169a5175b
x-content-type-options: nosniff
x-frame-options: DENY
referrer-policy: no-referrer

== cookie flags on login
set-cookie: dp_session=...; Max-Age=604800; Path=/; HttpOnly; Secure; SameSite=Lax
```

## PROVEN

- The API runs in production mode and answers liveness and readiness; readiness turns green only when database, storage and queue all answer.
- In production mode the session cookie is `HttpOnly; Secure; SameSite=Lax`, and the hardening headers are present.
- The compose file is valid YAML with the six services the architecture needs, and the backup and restore scripts parse as bash.

## NOT DONE

- **No image was built and no container was started**: there is no Docker daemon in this workspace (`docker --version` -> command not found). Dockerfiles, compose file and nginx configs are therefore written and reviewed, not executed. This is the one part of Phase 16 that cannot be claimed as verified.
- The Redis and S3 drivers are still unexercised end to end (no Redis, no S3 here); `GET /api/v1/meta/drivers` reports that per driver.
- `scripts/backup.sh` and `scripts/restore.sh` were syntax-checked, not run against Postgres: the workspace database is pglite, so `pg_dump` has nothing to talk to. They need one rehearsal against a real Postgres before being trusted.
- No TLS termination is configured here. `COOKIE_SECURE=true` assumes a TLS proxy in front of the API.
- No CI pipeline file: the deployment steps are documented, not automated.

## ARTIFACTS

- `deploy/Dockerfile.api`, `deploy/Dockerfile.dashboard`, `deploy/Dockerfile.portal`, `deploy/nginx.conf`, `deploy/nginx-portal.conf`, `deploy/docker-compose.yml`, `deploy/.env.example`, `deploy/.env.production.example`, `scripts/backup.sh`, `scripts/restore.sh`, `apps/api-server/src/routes/health.ts`, `docs/DEPLOYMENT.md`.
- The Phase 10 `deploy/Dockerfile.worker` was removed: it ran the API entry point under a worker name, and there is no separate worker process.
