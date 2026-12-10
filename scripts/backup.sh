#!/usr/bin/env bash
# Back up the database and the artifact store into one timestamped directory.
# Usage: DATABASE_URL=postgres://... ARTIFACT_ROOT=/app/data/artifacts ./scripts/backup.sh [output-dir]
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required}"
ARTIFACT_ROOT="${ARTIFACT_ROOT:-./data/artifacts}"
OUT_DIR="${1:-./backups/$(date -u +%Y%m%dT%H%M%SZ)}"
mkdir -p "$OUT_DIR"

# pg_dump refuses a server newer than itself and leaves an empty file behind. Check
# the two majors first so the failure names the problem instead of writing a backup
# that cannot be restored.
SERVER_MAJOR="$(psql "$DATABASE_URL" -Atc 'show server_version_num' | cut -c1-2)"
CLIENT_MAJOR="$(pg_dump --version | sed -E 's/^[^0-9]*([0-9]+).*/\1/')"
if [ -z "$SERVER_MAJOR" ] || [ -z "$CLIENT_MAJOR" ]; then
  echo "could not read the server or pg_dump version (server='$SERVER_MAJOR' pg_dump='$CLIENT_MAJOR')" >&2
  exit 1
fi
if [ "$CLIENT_MAJOR" -lt "$SERVER_MAJOR" ]; then
  echo "pg_dump $CLIENT_MAJOR cannot dump a $SERVER_MAJOR server; use a pg_dump from the same major or newer" >&2
  exit 1
fi
echo "database (server $SERVER_MAJOR, pg_dump $CLIENT_MAJOR) -> $OUT_DIR/database.sql.gz"
pg_dump --no-owner --no-privileges "$DATABASE_URL" | gzip -9 > "$OUT_DIR/database.sql.gz"
if ! gzip -t "$OUT_DIR/database.sql.gz" 2>/dev/null || [ ! -s "$OUT_DIR/database.sql.gz" ]; then
  echo "the database dump is empty or corrupt; nothing else was written" >&2
  rm -f "$OUT_DIR/database.sql.gz"
  exit 1
fi

if [ -d "$ARTIFACT_ROOT" ]; then
  echo "artifacts -> $OUT_DIR/artifacts.tar.gz"
  tar -czf "$OUT_DIR/artifacts.tar.gz" -C "$(dirname "$ARTIFACT_ROOT")" "$(basename "$ARTIFACT_ROOT")"
else
  echo "artifact root $ARTIFACT_ROOT not found; skipping artifacts" >&2
fi

( cd "$OUT_DIR" && sha256sum database.sql.gz artifacts.tar.gz > SHA256SUMS 2>/dev/null || true )
echo "backup complete: $OUT_DIR"
ls -la "$OUT_DIR"
