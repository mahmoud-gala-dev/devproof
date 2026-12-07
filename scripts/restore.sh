#!/usr/bin/env bash
# Restore a backup produced by scripts/backup.sh.
# Usage: DATABASE_URL=postgres://... ARTIFACT_ROOT=/app/data/artifacts ./scripts/restore.sh <backup-dir>
# This OVERWRITES the target database and artifact directory. Run it against an
# empty database (fresh volume) unless you know exactly what you are replacing.
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required}"
BACKUP_DIR="${1:?usage: restore.sh <backup-dir>}"
ARTIFACT_ROOT="${ARTIFACT_ROOT:-./data/artifacts}"

if [ ! -f "$BACKUP_DIR/database.sql.gz" ]; then
  echo "no database.sql.gz in $BACKUP_DIR" >&2
  exit 1
fi

echo "verify checksums"
( cd "$BACKUP_DIR" && sha256sum -c SHA256SUMS )

echo "restore database"
gunzip -c "$BACKUP_DIR/database.sql.gz" | psql "$DATABASE_URL"

if [ -f "$BACKUP_DIR/artifacts.tar.gz" ]; then
  echo "restore artifacts into $(dirname "$ARTIFACT_ROOT")"
  mkdir -p "$(dirname "$ARTIFACT_ROOT")"
  tar -xzf "$BACKUP_DIR/artifacts.tar.gz" -C "$(dirname "$ARTIFACT_ROOT")"
fi

echo "restore complete. Start the API and check GET /health/ready"
