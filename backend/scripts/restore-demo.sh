#!/usr/bin/env bash
# VIDYASETU: restore a backup made by scripts/backup-demo.sh.
#
# REPLACES the database and every MinIO object of the compose project with the
# backup. Works on a clean stack (fresh volumes) or an existing one.
#
#   1. checks the backup's sha256 sums;
#   2. shows what will be overwritten and asks you to type the project name
#      (skip with --yes, e.g. in a script you have already checked);
#   3. docker compose up -d (creates volumes, roles and schema if missing);
#   4. stops the api, pg_restore --clean into the database;
#   5. stops MinIO, empties its volume and unpacks the documents;
#   6. starts everything and waits for the api.
#
# Usage (from backend/):  scripts/restore-demo.sh <backup-dir> [--yes]
# Honours COMPOSE_PROJECT_NAME (default project: vidyasetu).
set -euo pipefail
export MSYS_NO_PATHCONV=1

SRC="${1:-}"
[ -n "$SRC" ] || { echo "usage: scripts/restore-demo.sh <backup-dir> [--yes]" >&2; exit 2; }
SRC="$(cd "$SRC" && pwd)"
YES="${2:-}"
cd "$(dirname "$0")/.."              # backend/
PROJECT="${COMPOSE_PROJECT_NAME:-vidyasetu}"
HELPER_IMAGE="${BACKUP_HELPER_IMAGE:-postgres:16.15-bookworm}"
START=$(date +%s)

for f in db.dump minio-data.tgz manifest.txt; do
  [ -f "$SRC/$f" ] || { echo "$SRC/$f is missing: not a backup-demo.sh folder." >&2; exit 1; }
done
echo "Checking sha256 sums"
(cd "$SRC" && sed -n 's/^  //p' manifest.txt | sed 's/ [*]/  /' | grep -E ' (db\.dump|minio-data\.tgz)$' | sha256sum -c -) \
  || { echo "Checksum mismatch: the backup is damaged." >&2; exit 1; }

counts() {
  docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F " " -c "SELECT (SELECT count(*) FROM accounts), (SELECT count(*) FROM applications), (SELECT count(*) FROM documents)"' </dev/null 2>/dev/null     | awk '{printf "%s accounts, %s applications, %s documents", $1, $2, $3}'
}
CURRENT="(no running database)"
if docker compose exec -T postgres pg_isready -q </dev/null 2>/dev/null; then
  CURRENT=$(counts || true); [ -n "$CURRENT" ] || CURRENT="(empty database)"
fi

cat <<EOF

  ##########################################################################
  #  WARNING: this OVERWRITES all data of compose project '$PROJECT'.
  #  Database now:  $CURRENT
  #  Every MinIO object (uploaded document) is deleted and replaced.
  #  Backup:        $SRC
  #  This cannot be undone. Take a backup first if you need the current data.
  ##########################################################################

EOF
sed -n '1,7p' "$SRC/manifest.txt" | sed 's/^/  backup /'
echo
if [ "$YES" != "--yes" ]; then
  ANSWER=""
  read -r -p "Type the project name ($PROJECT) to continue: " ANSWER || true
  [ "$ANSWER" = "$PROJECT" ] || { echo; echo "Cancelled; nothing changed."; exit 1; }
fi

echo "- starting the stack (creates volumes, roles and schema if missing)"
docker compose up -d >/dev/null
for i in $(seq 1 60); do docker compose exec -T postgres pg_isready -q && break; sleep 2; done

echo "- stopping api"
docker compose stop api >/dev/null
# A backup older than the schema has no entry for tables added by newer
# migrations. --clean leaves those tables alone, and their triggers then block
# dropping the functions the backup re-creates (e.g. the audit hash chain).
# Drop only tables the backup does not contain; the api re-runs the newer
# migrations on start and re-creates them, so the backup is upgraded in place.
echo "- tables newer than the backup"
BACKUP_TABLES=$(docker compose exec -T postgres pg_restore -l < "$SRC/db.dump" | awk '$4 == "TABLE" && $5 == "public" { print $6 }' | sort -u)
LIVE_TABLES=$(docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -c "SELECT tablename FROM pg_tables WHERE schemaname = '"'"'public'"'"'"' </dev/null | tr -d '\r' | sort -u)
[ -n "$BACKUP_TABLES" ] || { echo "Could not list the tables in $SRC/db.dump." >&2; exit 1; }
EXTRA=$(comm -13 <(printf '%s\n' "$BACKUP_TABLES") <(printf '%s\n' "$LIVE_TABLES") | grep -E '^[a-z_][a-z0-9_]*$' || true)
if [ -n "$EXTRA" ]; then
  echo "  dropping (re-created by migrations on start): $(echo $EXTRA)"
  SQL=$(printf 'DROP TABLE IF EXISTS public."%s" CASCADE;\n' $EXTRA)
  docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -q -1' <<<"$SQL"
else
  echo "  none"
fi
# The same for a foreign key a newer migration added to an older table: --clean
# does not know it, and it blocks dropping the primary key it points to.
echo "- foreign keys newer than the backup"
BACKUP_FKS=$(docker compose exec -T postgres pg_restore -l < "$SRC/db.dump" | awk '$4 == "FK" && $5 == "CONSTRAINT" && $6 == "public" { print $7 "." $8 }' | sort -u)
LIVE_FKS=$(docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -c "SELECT c.relname || chr(46) || k.conname FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid WHERE k.contype = chr(102)::\"char\" AND k.connamespace = to_regnamespace(current_schema())"' </dev/null | tr -d '\r' | sort -u)
[ -n "$BACKUP_FKS" ] || { echo "Could not list the foreign keys in $SRC/db.dump." >&2; exit 1; }
EXTRA_FKS=$(comm -13 <(printf '%s\n' "$BACKUP_FKS") <(printf '%s\n' "$LIVE_FKS") | grep -E '^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$' || true)
if [ -n "$EXTRA_FKS" ]; then
  echo "  dropping (re-created by migrations on start): $(echo $EXTRA_FKS)"
  SQL=$(for fk in $EXTRA_FKS; do printf 'ALTER TABLE public."%s" DROP CONSTRAINT IF EXISTS "%s";\n' "${fk%%.*}" "${fk##*.}"; done)
  docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -q -1' <<<"$SQL"
else
  echo "  none"
fi
# The dump records what app_user was granted, not what was revoked from it. A
# table recreated while the default privileges are in force would keep them all
# (e.g. INSERT on audit_logs). Clear them first; the backup sets them again.
echo "- default privileges"
docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -q -1' <<'SQL'
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM app_user;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM app_user;
SQL
echo "- database (pg_restore --clean, one transaction)"
docker compose exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --single-transaction --exit-on-error' < "$SRC/db.dump"

echo "- documents"
VOL=$(docker volume ls -q --filter "label=com.docker.compose.project=$PROJECT" --filter "label=com.docker.compose.volume=minio-data")
[ -n "$VOL" ] || { echo "No minio-data volume for project '$PROJECT'." >&2; exit 1; }
docker compose stop minio >/dev/null
docker run --rm -i -v "$VOL:/data" "$HELPER_IMAGE" sh -c 'find /data -mindepth 1 -delete && tar -C /data -xzf -' < "$SRC/minio-data.tgz"

echo "- starting everything"
docker compose up -d >/dev/null
API_PORT="${API_HOST_PORT:-3000}"
for i in $(seq 1 90); do
  curl -fsS "http://127.0.0.1:$API_PORT/health/ready" >/dev/null 2>&1 && break
  [ "$i" = 90 ] && { echo "api not ready after 3 minutes: docker compose logs api" >&2; exit 1; }
  sleep 2
done
echo "Restored: $(counts)"
echo "Restore done in $(( $(date +%s) - START ))s."
echo "Check the demo numbers with: node scripts/demo/summary-demo.mjs"
