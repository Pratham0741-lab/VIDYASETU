#!/usr/bin/env bash
# VIDYASETU: back up the whole demo state (database + MinIO documents).
#
# Writes DEMO_BACKUP_DIR/<timestamp>/ (default: ../.demo-backups next to
# backend/, git-ignored):
#   db.dump          pg_dump -Fc of the database (owner connection)
#   minio-data.tgz   tarball of the MinIO volume (every uploaded document)
#   manifest.txt     time, compose project, migration head, row counts, sha256
#
# The api and MinIO are stopped briefly so the two halves match; both are
# started again afterwards. Secrets (.env, demo.env) are NOT copied.
#
# Usage (from backend/):  scripts/backup-demo.sh
# Honours COMPOSE_PROJECT_NAME (default project: vidyasetu).
set -euo pipefail
export MSYS_NO_PATHCONV=1            # Git Bash on Windows: keep /data etc. as-is

cd "$(dirname "$0")/.."              # backend/
PROJECT="${COMPOSE_PROJECT_NAME:-vidyasetu}"
HELPER_IMAGE="${BACKUP_HELPER_IMAGE:-postgres:16.15-bookworm}"   # already pulled for the stack
DEST_ROOT="${DEMO_BACKUP_DIR:-$(cd .. && pwd)/.demo-backups}"
TS=$(date +%Y%m%d-%H%M%S)
DEST="$DEST_ROOT/$TS"
START=$(date +%s)

VOL=$(docker volume ls -q --filter "label=com.docker.compose.project=$PROJECT" --filter "label=com.docker.compose.volume=minio-data")
[ -n "$VOL" ] || { echo "No minio-data volume for compose project '$PROJECT'. Is the stack up?" >&2; exit 1; }
docker compose exec -T postgres pg_isready -q || { echo "postgres is not running (docker compose up -d)." >&2; exit 1; }

mkdir -p "$DEST"
echo "Backing up project '$PROJECT' to $DEST"

restart() { docker compose start minio api >/dev/null 2>&1 || true; }
trap restart EXIT

echo "- stopping api (no writes during the backup)"
docker compose stop api >/dev/null

echo "- database"
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$DEST/db.dump"
COUNTS=$(docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F " " -c "
  SELECT (SELECT count(*) FROM accounts), (SELECT count(*) FROM applications), (SELECT count(*) FROM documents),
         (SELECT count(*) FROM audit_logs), (SELECT migration_name FROM _prisma_migrations ORDER BY finished_at DESC NULLS LAST LIMIT 1)"')

echo "- documents (MinIO volume $VOL)"
docker compose stop minio >/dev/null
docker run --rm -v "$VOL:/data:ro" "$HELPER_IMAGE" tar -C /data -czf - . > "$DEST/minio-data.tgz"

read -r ACC APPS DOCS AUDIT MIG <<<"$COUNTS"
{
  echo "created: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "compose_project: $PROJECT"
  echo "migration_head: $MIG"
  echo "accounts: $ACC"
  echo "applications: $APPS"
  echo "documents: $DOCS"
  echo "audit_logs: $AUDIT"
  echo "sha256:"
  (cd "$DEST" && sha256sum db.dump minio-data.tgz | sed -e 's/ [*]/  /' -e 's/^/  /')   # drop the binary-mode '*' some sha256sum builds print
} > "$DEST/manifest.txt"

restart
trap - EXIT
echo
cat "$DEST/manifest.txt"
echo
echo "Backup done in $(( $(date +%s) - START ))s: $DEST"
echo "Restore with: scripts/restore-demo.sh \"$DEST\""
