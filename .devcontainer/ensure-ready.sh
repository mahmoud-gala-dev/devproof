#!/usr/bin/env bash
# Runs on every attach. If the workspace is complete this costs a few stat calls;
# if creation-time setup failed or never ran, it runs it now so the Codespace is
# ready without anyone typing anything, and it keeps the failure visible.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

if [ -f data/.setup-failed ]; then
  echo "==> The last setup attempt failed at: $(cat data/.setup-failed)"
  echo "    Retrying now."
  exec bash .devcontainer/post-create.sh
fi

if [ -d node_modules/.pnpm ] && [ -f apps/api-server/dist/index.js ] && [ -d data/pg ]; then
  echo "==> DevProof workspace already set up"
  exit 0
fi

echo "==> DevProof workspace is incomplete, running the setup now"
exec bash .devcontainer/post-create.sh
