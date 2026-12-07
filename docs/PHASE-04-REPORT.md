# Phase 04 report - project analyzer

## 1. Implemented and verified

- **`packages/project-analyzer`**: static analysis over a folder. Detects technologies from manifests and config files, reads monorepo workspace manifests, walks the tree, detects routes and pages, and produces findings with file evidence. It also contains `AnalysisService`, which persists runs and findings.
- **Database**: additive migration `0002_giant_bill_hollister.sql` adding `analysis_runs` and `analysis_findings` (findings carry `source` STATIC or AI and a severity check).
- **Agent handler**: `PROJECT_ANALYSIS` now has a real handler. It resolves the folder through the authorized-path guard, runs the analyzer, and reports the report back with the job.
- **API**: `GET /projects/:id/analysis` (latest) and `GET /projects/:id/analysis/history`. Analysis is persisted only when the agent reports COMPLETED.
- **Jobs**: `createJobSchema` now accepts a `payload`, so an analysis job can carry `folderPath` and `maxDepth`.
- **Dashboard**: the project Analysis tab is real - stack badges, dependency/route/page counts, routes with `file:line`, findings with severity and a `verified` vs `AI inference` badge, the analysis limits, and a Run/Re-run button that enqueues a job.

### Commands and output

```
$ pnpm -r typecheck                  # 0 errors, 13 workspaces
$ npx vitest run packages/project-analyzer
 ✓ test/analyzer.test.ts (7 tests)
$ npx vitest run apps/api-server/test/analysis.test.ts
 ✓ test/analysis.test.ts (4 tests)
```

Real analysis of this repository, produced by the paired agent over the authorized folder:

```
$ devproof-agent start --once
claimed PROJECT_ANALYSIS (cde906d5-b055-4d93-8c42-549c6d2da853)
  analyzing /downloads/devproof (read-only)
reported COMPLETED: analyzed 1351 files: 10 technologies, 6 routes, 2 findings

$ GET /api/v1/projects/<id>/analysis
mode STATIC   duration_ms 96   files 1351   dirs 95   truncated true
technologies: Drizzle ORM, Fastify, Node.js, PostgreSQL, React, Tailwind CSS, TypeScript, Vite, Vitest, Zod
dependencies: 93 across apps/api-server, apps/dashboard, apps/local-agent, packages/*, root
routes: POST /pair, POST /heartbeat, GET /folders, GET /jobs/next, POST /jobs/:id/result (agent-api.ts:21..78), GET /health (health.ts:4)
pages: 12 (apps/dashboard/index.html, apps/dashboard/src/pages/*.tsx, ...)
findings: MANY_DEPENDENCIES (INFO), ANALYSIS_TRUNCATED (LOW)
inferred: []
limits: "Static analysis only: no project script, build or test was executed."
```

### Proof the analyzer does not execute project code

The test fixture contains a `preinstall` script that would create a `PWNED` file. After analysis the file does not exist. The test also asserts that `src/analyze.ts` contains no `child_process`, `spawn(`, `exec(`, `execSync` or `fork(`, and that the project files are byte-identical before and after.

### Other tests

- Stack detection from manifests and configs (React, Fastify, Drizzle, TypeScript, Vitest).
- Routes found with file and line; POST routes too.
- `node_modules` skipped; structure lists `src` but not `node_modules`.
- Findings match the evidence: `.env` present is reported, README/lockfile/test-script/.gitignore are not falsely reported when they exist.
- `.env` contents never appear in the report JSON.
- Analysis persistence: 404 before the first run; the report round-trips; history keeps both runs; a BLOCKED result persists nothing.

## 2. Implemented but not fully verified

- Truncation: the report says `truncated: true` for this repo (depth limit 6). The truncation flag is honest, but the depth/file limits have no test that asserts the exact cutoff.
- Framework labelling on routes: a route file that imports only our own `AppInstance` type is labelled `node` rather than `fastify`, because the file never names the framework. Fastify files that import `fastify` are labelled correctly.
- Python/PHP detection (Django, Flask, Laravel) is implemented from manifest text but was never run against a real Python or PHP project.

## 3. Partially implemented

- Architecture summary: the report gives stack, routes, pages, dependencies and structure; there is no generated prose summary yet. The Documentation module in Part 2 is where prose belongs.
- `inferredFindings` exists and is always empty: there is no AI provider, and the schema keeps AI interpretations separate from verified findings.

## 4. Not implemented

- Dependency version/outdated analysis, licence checks and vulnerability data.
- Database schema extraction (Drizzle/Prisma models are not parsed yet), and authentication-config detection.
- Analysis diffing between two runs.

## 5. Blocked

Nothing.
