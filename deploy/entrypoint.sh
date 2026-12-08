#!/usr/bin/env bash
# DevProof all-in-one entrypoint: seed once, start the API, wait for it to answer,
# then hand the public port to nginx. If either process dies the container exits so
# the platform restarts it instead of serving half an app.
set -euo pipefail

# The API always listens on 4000 on loopback; nginx owns the public port. A PORT
# variable injected by the platform is deliberately overridden, because it would
# otherwise collide with the port nginx binds.
export NODE_ENV="${NODE_ENV:-production}"
export HOST=0.0.0.0
export PORT="${API_PORT:-4000}"
export PUBLIC_PORT="${PUBLIC_PORT:-8080}"

mkdir -p "${ARTIFACT_ROOT:-/app/data/artifacts}"

if [ "${PUBLIC_PORT}" != "8080" ]; then
  sed -i "s/listen 8080;/listen ${PUBLIC_PORT};/" /etc/nginx/conf.d/default.conf
fi

wait_for_api() {
  node -e '
    const url = `http://127.0.0.1:${process.env.PORT}/health`;
    (async () => {
      for (let i = 0; i < 90; i += 1) {
        try {
          const res = await fetch(url);
          if (res.ok) process.exit(0);
        } catch {
          /* not up yet */
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      console.error(`api did not answer ${url} within 90s`);
      process.exit(1);
    })();
  '
}

# A prepared data directory (the preview database with its real validation runs and
# the published tour) is imported once, while the volume is still empty.
if [ -d /app/seed-data/pg ] && [ -z "$(ls -A /app/data/pg 2>/dev/null)" ]; then
  echo "importing the prepared preview database"
  mkdir -p /app/data/pg "${ARTIFACT_ROOT:-/app/data/artifacts}"
  cp -a /app/seed-data/pg/. /app/data/pg/
  if [ -d /app/seed-data/artifacts ]; then cp -a /app/seed-data/artifacts/. "${ARTIFACT_ROOT:-/app/data/artifacts}/"; fi
fi

# First boot only. The seed creates the organization and the owner login and skips
# itself when that user already exists. It runs before the API because PGlite holds
# the data directory for one process at a time.
if [ -n "${SEED_OWNER_PASSWORD:-}" ]; then
  echo "seeding workspace and owner login"
  node packages/database/dist/cli/seed.js
else
  echo "SEED_OWNER_PASSWORD is not set; skipping the seed (no owner login will exist)"
fi

echo "starting api on 127.0.0.1:${PORT}"
node apps/api-server/dist/index.js &
API_PID=$!

if ! wait_for_api; then
  echo "api did not become healthy; stopping" >&2
  kill "$API_PID" 2>/dev/null || true
  exit 1
fi

echo "starting nginx on 0.0.0.0:${PUBLIC_PORT}"
nginx -g 'daemon off;' &
NGINX_PID=$!

stop() {
  kill -TERM "$NGINX_PID" "$API_PID" 2>/dev/null || true
}
trap stop TERM INT

set +e
wait -n "$API_PID" "$NGINX_PID"
STATUS=$?
set -e

echo "a supervised process exited (status ${STATUS}); stopping the container" >&2
stop
wait || true
exit "$STATUS"
