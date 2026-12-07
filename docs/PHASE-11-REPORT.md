# Phase 11 - Local and cloud synchronization

## What exists
- packages/sync
  - plan.ts: planSync decides UPLOAD / DOWNLOAD / SKIP_DUPLICATE / UNCHANGED /
    CONFLICT per selected item, and rejects a manifest item with no valid sha256.
  - offline-queue.ts: durable JSON-lines upload queue for the local agent with
    retries and backoff, duplicate prevention, supersession of an older pending
    version, and progress events per attempt.
  - reconcile.ts: reconcileJobs compares local job states with the cloud's.
  - service.ts: sync history, per-project status, conflict storage and resolution.
- Schema (additive only, migration 0003_talented_shatterstar.sql):
  artifacts.external_key and artifacts.content_version, sync_records.project_id,
  and sync_conflicts gained project, key, versions, reason, state and note.
- API: /synchronization/plan, /push, /status, /records, /download/:id,
  /sync-conflicts, /sync-conflicts/:id/resolve, /synchronization/reconcile.
- Dashboard: /synchronization page with live counts, conflicts and sync history.

## Rules the code enforces
- A push names each item. There is no folder walk anywhere: a directory is never
  uploaded, and an item without a stable key and a sha256 is refused.
- Bytes are hashed on arrival and compared with the declared hash before anything
  is stored; a mismatch is rejected and recorded as a failed attempt.
- Identical bytes are never stored twice (same project + sha256 -> SKIP_DUPLICATE).
- Content the cloud holds at the same or a newer version is never replaced: the
  push opens a conflict and leaves the stored bytes untouched. Only a KEEP_LOCAL
  decision, followed by a push naming that conflict, replaces content, and the
  version is bumped.
- Job reconciliation never invents a job the cloud has not seen, and never lets a
  local terminal state overwrite the cloud's.

## Tests
- packages/sync: 20 passing (planner 9, reconciler 5, offline queue 6).
- apps/api-server/test/sync.test.ts: 10 passing integration tests against the real
  API and database: plan, unverifiable manifest, hash mismatch rejection, upload,
  status and history, duplicate skip, conflict instead of overwrite, KEEP_CLOUD
  then refused replacement (409), newer version upload, cross-organization 404s,
  job reconciliation with an unknown job.
- Full suite: 18 files, 137 tests, all passing.

## Not done here
- The offline queue is exercised against an in-process transport, not a real
  laptop going offline; the network failure is simulated by a transport that
  throws, and the queue's durability is verified by reopening the log file.
- No cloud object store is involved: the local driver stores the bytes.
