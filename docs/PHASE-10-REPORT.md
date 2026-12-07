# Phase 10 - Cloud infrastructure

## What exists
- packages/cloud: driver selection and an honest driver report.
- deploy/Dockerfile.worker and deploy/docker-compose.yml for Postgres, Redis,
  MinIO and the API/worker image.
- QUEUE_DRIVER (local | redis) and STORAGE_DRIVER (local | s3) in the API env.
- GET /api/v1/meta/drivers reports which driver actually ran.

## Real output
Local (default): queue:local ran:true, storage:local ran:true.
With QUEUE_DRIVER=redis STORAGE_DRIVER=s3:
  queue:redis ran:false - "bullmq/ioredis are not installed in this workspace
  (Cannot find package 'bullmq' ...)"
  storage:s3 ran:false - "S3 driver is written against the same interface but no
  bucket or credentials are configured here"

## Not run, stated plainly
- docker compose up was never executed: no Docker daemon here.
- No Redis server ran and bullmq is not installed, so the Redis driver has never
  executed a job. The S3 driver has never stored an object.
- The product is complete without them: the SQL queue and the local store did
  all the work in Phases 01-09.

## Tests
pnpm vitest run packages/cloud - 3 passed.
