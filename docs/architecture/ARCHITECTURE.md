# Architecture

## Principles

1. **Local-first.** Everything runs on one machine with no external services: embedded PostgreSQL (PGlite), filesystem artifacts, in-process queue. A server deployment only changes connection strings.
2. **No hidden state.** Every mutation writes an activity row. The dashboard never fabricates data; modules that do not exist yet say so.
3. **Interfaces before implementations.** Storage and queue are interfaces, because Part 2 replaces them (S3, workers) without changing callers.
4. **Validation is shared.** The same Zod schema validates the HTTP body and the dashboard form, so client and server cannot drift.

## Layers

```
dashboard (React SPA)
   │  fetch /api/v1 (same-origin cookie)
   ▼
api-server (Fastify)
   │  requireAuth / requireCapability preHandlers
   ▼
services (authentication, project-manager, job-engine)
   │  domain rules, transactions, activity recording
   ▼
database (Drizzle schema)  ──►  PGlite (local) | PostgreSQL (server)
storage (ArtifactStore)    ──►  LocalFsStore | S3Store (stub)
```

Routes never touch tables directly for domain work; they call a service. The exception is read-only settings, which reads the organization row.

## Data model (Phase 01/02 subset)

Core tenancy: `organizations` → `users` (role), `sessions`, `activity_logs`, `notifications`.

Product: `clients` → `projects` → `project_versions`, `project_sources`. Projects carry a generated `key` (slug) and technology tags. Deleting a client with projects is refused; deleting a project is a soft delete and requires `confirm=true`.

Reserved for later phases (tables exist, no write paths yet): `test_runs`, `test_suites`, `test_results`, `artifacts`, `documents`, `document_versions`, `reports`, `report_versions`, `approvals`, `approval_events`, `client_portals`, `portal_accesses`, `ai_usage`, `ai_provider_configs`, `sync_records`, `sync_conflicts`, `workflows`, `workflow_steps`.

Used today: `agents`, `agent_pairings`, `agent_folders` (Phase 03) and `analysis_runs`, `analysis_findings` (Phase 04).

`jobs` is used in Part 1 as the durable queue: `type`, `status`, `payload`, `idempotency_key` (unique per organization), `attempts`, `max_attempts`, `progress`, `error_code`, `error_message`, timestamps.

## Authentication and authorization

- Passwords: scrypt with a per-user salt, constant-time verification (`packages/security`).
- Sessions: opaque 256-bit tokens, only the SHA-256 hash is stored; cookie is `HttpOnly`, `SameSite=Lax`, `Secure` outside development; sliding expiry.
- Authorization: a capability matrix in `packages/authentication` maps role → capabilities (`projects:read`, `projects:write`, `projects:delete`, `clients:write`, `members:manage`, `settings:write`, `jobs:write`, ...). Routes declare the capability they need; there is no role check scattered in handlers.

## Error model

One envelope for every failure:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [], "requestId": "..." } }
```

Codes map to statuses (`NOT_FOUND` 404, `CONFLICT` 409, `VALIDATION_ERROR` 400, `FORBIDDEN` 403, `UNAUTHENTICATED` 401, `RATE_LIMITED` 429, `INTERNAL_ERROR` 500). The dashboard surfaces `error.message` directly, so messages are written for humans.

## Frontend

- Route-level code in `apps/dashboard/src/pages`, primitives in `components/ui` (button, card, input/select/textarea/field, badge, table, tabs, dialog, states).
- Server state: TanStack Query with query keys `['projects']`, `['project', id]`, `['clients']`, `['overview']`, `['session']`. Mutations invalidate the keys they affect.
- Local state: Zustand for the mobile sidebar; React context for theme and locale.
- i18n: a typed dictionary keyed by string, `en` and `ar`; `dir` flips to `rtl` and layouts use logical properties (`ps-`, `pe-`, `ms-`, `me-`, `start-`, `end-`) so RTL needs no separate stylesheet.
- Theme: `.dark` class on `<html>`, persisted in `localStorage`, HSL CSS variables in `styles.css`.

## Deliberate Part 1 boundaries

- No background workers: the queue is written and read through `JobService`, and a job is claimed by `SqlJobQueue` with `FOR UPDATE SKIP LOCKED` semantics; a worker process belongs to Part 2.
- Artifacts are not captured yet: `ArtifactStore` has no callers outside tests.
- No WebSocket/SSE: job progress is polled. The endpoint shape will not change when streaming arrives.
