# DevProof

A local-first platform for collecting and presenting proof of a developer's work: projects, versions, code analysis, tests, screenshots, demo videos, documentation and delivery reports, in one workspace with a bilingual (English / Arabic) dashboard.

This repository currently contains **Part 1, Phases 01 and 02**: the foundation and the workspace/product layer. Part 2 (analysis, testing, demo studio, agents, documentation generation, reports, AI, approvals, portals) is intentionally not implemented yet; its interfaces are reserved.

## Stack

- **Runtime**: Node.js 22, TypeScript (strict, ESM)
- **API**: Fastify 5, Zod validation via fastify-type-provider-zod, OpenAPI/Swagger at `/docs`
- **Database**: PostgreSQL via Drizzle ORM; PGlite (real Postgres compiled to WASM) for local development and tests, so no Docker or server is required
- **Dashboard**: React 18, Vite 5, Tailwind CSS, TanStack Query, React Hook Form + Zod, Recharts, Zustand
- **Monorepo**: pnpm workspaces

## Layout

```
apps/
  api-server/      Fastify HTTP API (v1), plugins, routes, error model
  dashboard/       React SPA (Vite), design system, pages
packages/
  shared-types/    Domain enums and shared TS types
  shared-validation/ Zod schemas shared by API and dashboard
  logging/         pino logger with redaction
  security/        scrypt password hashing, tokens, path guards, redaction
  database/        Drizzle schema, migrations, PGlite/pg clients, migrate + seed CLIs
  authentication/  RBAC capabilities, session and user services
  project-manager/ Projects, clients, versions, activity, slug/key generation
  job-engine/      Durable job queue (SQL-backed) and job service
  storage/         ArtifactStore interface, local filesystem store, S3 stub
infrastructure/docker/  docker-compose for Postgres (optional; PGlite needs nothing)
docs/              Architecture and phase reports
```

## Requirements

- Node.js >= 22
- pnpm >= 10

No Docker, Redis or S3 is required. The queue is a PostgreSQL table and the artifact store defaults to the local filesystem; both are behind interfaces so Part 2 can swap providers without touching call sites.

## Getting started

```bash
pnpm install
pnpm --filter @devproof/database migrate     # apply migrations to the local PGlite database
pnpm --filter @devproof/database seed        # create workspace + owner user
pnpm --filter @devproof/api-server build && pnpm --filter @devproof/api-server start
pnpm --filter @devproof/dashboard dev        # http://localhost:5173 (proxies /api to :4000)
```

Seeded owner credentials (override with `SEED_OWNER_EMAIL` / `SEED_OWNER_PASSWORD`):

```
owner@devproof.local / ChangeMe-DevProof-2026
```

The dashboard proxies `/api`, `/health` and `/docs` to the API on port 4000, so the session cookie is same-origin in development.

## Scripts

```bash
pnpm -r build          # build every package and app
pnpm -r typecheck      # tsc --noEmit everywhere
pnpm test              # vitest across packages and the API
```

## Environment

Copy `.env.example` to `.env`. Key variables:

| Variable | Default | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | `pglite://./data/pg` | `pglite://<path>` for embedded Postgres, or `postgres://...` for a server |
| `PORT` | `4000` | API port |
| `APP_ORIGIN` | `http://localhost:5173` | Allowed origin for the dashboard |
| `SESSION_COOKIE_NAME` | `devproof_session` | Session cookie name |
| `SESSION_TTL_HOURS` | `168` | Session lifetime |
| `STORAGE_ROOT` | `./data/artifacts` | Local artifact storage root |
| `LOG_LEVEL` | `info` | pino level |

## What works today

- Email + password authentication with server-side sessions, `HttpOnly` cookies, and a capability-based RBAC matrix
- Organizations, users and roles (OWNER / ADMIN / DEVELOPER / VIEWER)
- Clients CRUD with archive rules, project counts and a delete guard when projects exist
- Projects CRUD with generated keys and slugs, technology tags, sources (local path / git repo / deployed URL), versions with a single current version, archive/restore, and soft delete requiring `confirm=true`
- Activity log written by every mutation, with a paginated API and dashboard view
- Jobs: durable SQL queue with idempotency keys, retries and progress; API to enqueue, list and read jobs
- Overview aggregates, notifications, workspace settings, members list
- Bilingual dashboard (English / Arabic with RTL), dark and light themes
- OpenAPI document and Swagger UI at `/docs`

## Not implemented (Part 2)

Code analysis, test runs and artifacts UI, screenshot capture, demo video studio, device agents, documentation generation, report builder, AI assistant, approvals, client portals. Their navigation entries exist and render an explicit "Part 2" placeholder; no fake data is shown.

See `docs/PHASE-01-REPORT.md` and `docs/PHASE-02-REPORT.md` for exactly what was verified, and `docs/architecture/ARCHITECTURE.md` for the design.
