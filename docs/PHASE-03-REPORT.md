# Phase 03 report - local agent, pairing, health, authorized folders

## 1. Implemented and verified

- **Agent protocol package** (`packages/agent-protocol`): Zod contracts for pairing, heartbeat, claimed jobs, job results and test-result records; the job operation registry with strict payloads; the authorized-path guard; test-status rules.
- **Agent control package** (`packages/agent-control`): `AgentService` for pairing codes, credential authentication, heartbeats, folder authorization, job claiming and result reporting.
- **Database**: new `agent_folders` table (additive migration `0001_tricky_mastermind.sql`), reusing the existing `agents` and `agent_pairings` tables.
- **API**: `/api/v1/agents` (list, detail, pairing codes, revoke, folders add/remove) for people, and `/api/agent/*` (pair, heartbeat, folders, jobs/next, jobs/:id/result) for the machine. Agent credentials and session cookies are not interchangeable.
- **CLI** (`apps/local-agent`): `pair`, `start [--once]`, `status`, `folders`, `history`.
- **Dashboard**: Local Agents page replacing the placeholder - agent cards with live status, pairing dialog with code and copy-paste command, folder authorization and removal, revoke.

### Commands and output

```
$ pnpm -r typecheck        # 0 errors across 11 workspaces
$ pnpm test
 ✓ apps/api-server/test/agents.test.ts (10 tests)
 ✓ packages/agent-protocol/test/protocol.test.ts (14 tests)
 ✓ apps/api-server/test/api.test.ts (18 tests)
 ✓ packages/project-manager/test/projects.test.ts (8 tests)
 ✓ apps/api-server/test/security.test.ts (8 tests)
 ✓ packages/job-engine/test/queue.test.ts (7 tests)
 ✓ packages/security/test/security.test.ts (12 tests)
 ✓ packages/database/test/schema.test.ts (3 tests)
 Test Files 8 passed (8) | Tests 80 passed (80) | Duration 26.75s
```

Live run of the whole loop against the API and a real PGlite database:

```
$ POST /api/v1/agents/pairing-codes
{"code":"X5FQFW2Q","expiresAt":"2026-12-07T00:35:44.077Z","command":"devproof-agent pair --server http://localhost:4000 --code X5FQFW2Q"}

$ devproof-agent pair --server http://127.0.0.1:4000 --code X5FQFW2Q --name demo-workstation
paired as demo-workstation (agent 7f2fcd7a-526b-4302-8edb-abdd69162e87)
credential stored in /tmp/agent-home/agent.json (0600): qZzb...0s

$ ls -l /tmp/agent-home/agent.json
-rw------- 1 sandbox sandbox 324 Dec  7 02:20 agent.json

$ POST /api/v1/agents/<id>/folders {"path":"/downloads/devproof","label":"devproof repo","isPrimary":true}
201 {"id":"e2356914-...","path":"/downloads/devproof",...}

$ devproof-agent folders
* /downloads/devproof  (devproof repo)

$ POST /api/v1/jobs {"projectId":"...","type":"PROJECT_ANALYSIS"}   -> 201

$ devproof-agent start --once
agent demo-workstation (7f2fcd7a-...) -> http://127.0.0.1:4000
registered operations: none yet (analysis and testing arrive in the next phases)
claimed PROJECT_ANALYSIS (d21586ca-f029-4af2-ab52-87afa55434d6)
reported BLOCKED: this agent version has no handler for PROJECT_ANALYSIS

$ GET /api/v1/agents
{"items":[{"name":"demo-workstation","status":"ONLINE","isOnline":true,"platform":"linux",
  "folders":[{"path":"/downloads/devproof","isPrimary":true}]}]}

$ GET /api/v1/jobs
[{'type': 'PROJECT_ANALYSIS', 'status': 'FAILED', 'errorCode': 'BLOCKED'}]
```

The BLOCKED result is the point: Phase 03 has no analysis handler yet, so the job is recorded as failed with `errorCode: BLOCKED` rather than completed.

### Security tests that pass

- A path outside every authorized folder is rejected; `..` segments and relative paths are rejected; a symlink inside an authorized folder pointing outside is rejected.
- `.env` inside an authorized folder cannot be read.
- An agent with zero authorized folders refuses every path.
- A payload carrying an extra `command` field fails validation and the job is reported BLOCKED.
- A job type with no handler is reported BLOCKED with `NO_HANDLER`.
- An agent credential is rejected on `/api/v1` routes; a session cookie is rejected on `/api/agent` routes.
- A pairing code works once (second use returns 409), an unknown code returns 401, an expired code returns 409.
- A revoked agent immediately fails authentication (401).
- `testResultRecordSchema` refuses PASSED without an execution id, exit code 0 and a duration; `canTransition` refuses BLOCKED/NOT_RUN/INCONCLUSIVE -> PASSED.

## 2. Implemented but not fully verified

- Heartbeat **offline** transition: the 90-second window is implemented and unit-covered by the status computation, but no test waits out the window.
- Windows paths: the guard accepts `C:\...` shaped paths and the folder API validates them, but everything was run on Linux only. No Windows machine was exercised.
- Network-interruption recovery: retry/backoff code exists; it was not exercised against a server that actually drops connections.

## 3. Partially implemented

- Agent `start` loop: runs heartbeat + claim + execute + report; SIGINT stops after the current cycle. Long-running soak (hours) not tested.
- Local execution history is a JSONL file; no rotation or size cap yet.

## 4. Not implemented

- Any job handler. Analysis, test execution, screenshots and video arrive in Phases 04-06, which is why a claimed job currently ends BLOCKED.
- mTLS / key pair for agent transport; the credential is an opaque bearer token over HTTP, as the local deployment assumes loopback or TLS termination in front.
- `createJobSchema` does not accept a `payload` yet, so a job enqueued through the API reaches the agent with an empty payload. Phase 04 needs this and will add it.

## 5. Blocked

Nothing blocked.
