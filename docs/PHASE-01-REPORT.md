# Phase 01 report - foundation

Scope: monorepo and tooling, shared packages, database with migrations, authentication foundation, UI design system.

## Status

| Area | Status | Evidence |
| --- | --- | --- |
| pnpm workspace, TypeScript strict, vitest | Verified | `pnpm -r typecheck` exits 0 for all 8 workspaces; `pnpm test` runs vitest at the root |
| Shared packages (`shared-types`, `shared-validation`, `logging`, `security`) | Verified | Unit tests: `packages/security` 12 passed |
| Database schema, migration, clients | Verified | `packages/database` 3 passed; `migrations/0000_real_hannibal_king.sql` applies to PGlite |
| Authentication (scrypt, sessions, RBAC) | Verified | `apps/api-server/test/security.test.ts` 8 passed |
| UI design system (primitives, tokens, themes) | Implemented; visual check happens with the Phase 02 dashboard | `apps/dashboard/src/components/ui/*`, `styles.css` |
| Optional docker-compose for server Postgres | Written, not run | `infrastructure/docker/docker-compose.yml`; PGlite is the supported default and needs no Docker |

## Commands run

```
$ pnpm -r typecheck
$ tsc -p tsconfig.json --noEmit        # repeated per workspace, all exit 0

$ pnpm test
 ✓ apps/api-server/test/api.test.ts (18 tests)
 ✓ packages/project-manager/test/projects.test.ts (8 tests)
 ✓ packages/job-engine/test/queue.test.ts (7 tests)
 ✓ apps/api-server/test/security.test.ts (8 tests)
 ✓ packages/security/test/security.test.ts (12 tests)
 ✓ packages/database/test/schema.test.ts (3 tests)

 Test Files  6 passed (6)
      Tests  56 passed (56)
```

## Decisions worth knowing

- **PGlite instead of Docker.** The brief forbids Docker/Redis/S3 for this stage. PGlite is real PostgreSQL compiled to WASM, so the schema, migrations and SQL are the production ones; only the connection string changes for a server deployment (`postgres://`).
- **pnpm build-script policy.** pnpm 12 refuses to run dependency build scripts by default, which breaks `esbuild` (used by vitest/Vite). The workspace declares `onlyBuiltDependencies: [esbuild]` and `strictDepBuilds: false` instead of requiring an interactive `pnpm approve-builds`.
- **No `packageManager` field** in the root `package.json`, so the repository does not fail under a different pnpm patch version.
- **Sessions are opaque tokens, not JWTs**, so logout and revocation are immediate and no signing key has to be managed on a local machine.

## Known limitations at the end of Phase 01

- No UI pages yet (design system only).
- No seed data beyond the owner user and organization.
- `docker-compose.yml` is unexecuted; it is an optional path, not a supported default.
