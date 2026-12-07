#!/usr/bin/env bash
# Sets a Codespace up so the API, the dashboard and the client portal start with a
# plain `pnpm dev:*` command and nothing has to be installed by hand.
#
# Safe to run again at any time: every step is idempotent. Run by onCreateCommand
# when the container is created, and by ensure-ready.sh on attach when something
# is missing, so a creation step that failed is repaired instead of leaving a
# Codespace with no node_modules.
set -uo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

step() { printf '\n==> %s\n' "$1"; }
FAILED_MARKER="data/.setup-failed"
fail() {
  mkdir -p data
  printf '%s\n' "$1" > "$FAILED_MARKER"
  printf '\n!! SETUP FAILED at: %s\n' "$1" >&2
  printf '   This Codespace is NOT ready. Fix the error above, then run:\n' >&2
  printf '     bash .devcontainer/post-create.sh\n' >&2
  exit 1
}

# 0. pnpm. The image installs pnpm 10, but never die on a missing command before
#    trying to get it: a container built from an older image must still work.
if ! command -v pnpm >/dev/null 2>&1; then
  step "pnpm is missing, installing it"
  (command -v corepack >/dev/null 2>&1 && corepack enable) || npm install -g pnpm@10 || fail "installing pnpm"
fi
pnpm --version >/dev/null 2>&1 || fail "pnpm is not usable"
step "node $(node --version), pnpm $(pnpm --version)"

# 1. Dependencies, exactly what the committed lockfile pins. If the lockfile has
#    drifted, fall back to a plain install so the workspace still comes up, and
#    say so instead of stopping dead.
step "installing dependencies"
install_log="$(mktemp)"
if ! pnpm install --frozen-lockfile 2>&1 | tee "$install_log"; then
  # Only a genuine lockfile mismatch gets the lenient retry. Any other failure
  # (network, registry, config) is reported as itself and stops the setup.
  if grep -qE 'ERR_PNPM_(OUTDATED_LOCKFILE|LOCKFILE)' "$install_log"; then
    printf '\n!! the committed pnpm-lock.yaml does not match the manifests.\n' >&2
    printf '   Installing anyway so the Codespace is usable. Commit the lockfile.\n' >&2
    pnpm install || fail "installing dependencies"
  else
    fail "installing dependencies"
  fi
fi
rm -f "$install_log"

# 2. Build. Workspace packages are consumed through dist/, so every package has
#    to be compiled before the API, the dashboard or the database CLIs can run.
step "building the workspace"
pnpm -r build || fail "building the workspace"

# 3. Database. The default DATABASE_URL is the embedded PGlite engine in
#    ./data/pg, so no Postgres server is needed. `migrate` creates the schema and
#    `seed` creates the workspace and the owner login; the seed is a no-op once
#    that user exists.
step "applying migrations"
pnpm --filter @devproof/database migrate || fail "applying migrations"

step "seeding the workspace owner"
pnpm --filter @devproof/database seed || fail "seeding the workspace owner"

# 4. Prove the things that were actually missing are there now, rather than
#    printing "Ready" and hoping: tsx is what the database CLIs run on, and it is
#    the first thing that breaks when node_modules is absent.
step "checking the result"
[ -d node_modules/.pnpm ] || fail "node_modules is still missing"
[ -f apps/api-server/dist/index.js ] || fail "apps/api-server was not built"
pnpm --filter @devproof/database exec tsx --version >/dev/null || fail "tsx does not resolve for @devproof/database"

# 5. Report the browser the capture features will use. A missing browser does not
#    break the setup: those jobs report BLOCKED instead of pretending to work.
if [ -n "${CHROME_PATH:-}" ] && [ -x "${CHROME_PATH}" ]; then
  step "browser ready: ${CHROME_PATH}"
else
  printf '\n!! No browser found at CHROME_PATH (%s).\n' "${CHROME_PATH:-unset}"
  printf '   Screenshot, video and PDF jobs will report BLOCKED.\n'
  printf '   Fix: npx playwright install --with-deps chromium, then export CHROME_PATH to that binary.\n'
fi

rm -f "$FAILED_MARKER"

cat <<'DONE'

==> Ready. Start the three apps in separate terminals:
      pnpm dev:api        API      http://localhost:4000  (/docs for Swagger)
      pnpm dev:dashboard  dashboard http://localhost:5173
      pnpm dev:portal     portal    http://localhost:5174
    Log in as owner@devproof.local / ChangeMe-DevProof-2026
    Details: docs/CODESPACES.md
DONE
