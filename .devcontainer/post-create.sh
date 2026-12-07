#!/usr/bin/env bash
# Runs once when the Codespace is created (and again if the container is rebuilt).
# After this finishes the API, the dashboard and the client portal all start with
# a plain `pnpm` command and there is nothing to install by hand.
set -euo pipefail

echo "==> node $(node --version), pnpm $(pnpm --version)"

# 1. Dependencies, exactly what the committed lockfile pins.
echo "==> installing dependencies"
pnpm install --frozen-lockfile

# 2. Build. The workspace packages are consumed through their dist/ output, so
#    every package has to be compiled before the API, the dashboard or the
#    database CLIs can run.
echo "==> building the workspace"
pnpm -r build

# 3. Database. The default DATABASE_URL is the embedded PGlite engine in
#    ./data/pg, so no Postgres server is needed. `migrate` creates the schema and
#    `seed` creates the workspace and the owner login; the seed is a no-op once
#    that user exists, so re-running this script is safe.
echo "==> applying migrations"
pnpm --filter @devproof/database migrate

echo "==> seeding the workspace owner"
pnpm --filter @devproof/database seed

# 4. Report the browser the capture features will use. A missing browser does not
#    break the setup: those jobs report BLOCKED instead of pretending to work.
if [ -n "${CHROME_PATH:-}" ] && [ -x "${CHROME_PATH}" ]; then
  echo "==> browser ready: ${CHROME_PATH}"
else
  echo "!! No browser found at CHROME_PATH (${CHROME_PATH:-unset})."
  echo "   Screenshot, video and PDF jobs will report BLOCKED."
  echo "   Fix: npx playwright install --with-deps chromium, then export CHROME_PATH to that binary."
fi

cat <<'DONE'

==> Ready. Start the three apps in separate terminals:
      pnpm dev:api        API      http://localhost:4000  (/docs for Swagger)
      pnpm dev:dashboard  dashboard http://localhost:5173
      pnpm dev:portal     portal    http://localhost:5174
    Log in as owner@devproof.local / ChangeMe-DevProof-2026
    Details: docs/CODESPACES.md
DONE
