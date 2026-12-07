#!/usr/bin/env bash
# Back up the database and the artifact store into one timestamped directory.
# Usage: DATABASE_URL=postgres://... ARTIFACT_ROOT=/app/data/artifacts ./scripts/backup.sh [output-dir]
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required}"
ARTIFACT_ROOT="${ARTIFACT_ROOT:-./data/artifacts}"
OUT_DIR="${1:-./backups/$(date -u +%Y%m%dT%H%M%SZ)}"
mkdir -p "$OUT_DIR"

echo "database -> $OUT_DIR/database.sql.gz"
pg_dump --no-owner --no-privileges "$DATABASE_URL" | gzip -9 > "$OUT_DIR/database.sql.gz"

if [ -d "$ARTIFACT_ROOT" ]; then
  echo "artifacts -> $OUT_DIR/artifacts.tar.gz"
  tar -czf "$OUT_DIR/artifacts.tar.gz" -C "$(dirname "$ARTIFACT_ROOT")" "$(basename "$ARTIFACT_ROOT")"
else
  echo "artifact root $ARTIFACT_ROOT not found; skipping artifacts" >&2
fi

( cd "$OUT_DIR" && sha256sum database.sql.gz artifacts.tar.gz > SHA256SUMS 2>/dev/null || true )
echo "backup complete: $OUT_DIR"
ls -la "$OUT_DIR"
