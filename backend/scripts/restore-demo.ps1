# VIDYASETU: restore a backup made by backup-demo.ps1 / backup-demo.sh (Windows PowerShell).
# REPLACES the database and every MinIO object of the compose project.
# Same steps as restore-demo.sh; see that file for the full description.
#
# Usage (from backend\):  powershell -ExecutionPolicy Bypass -File scripts\restore-demo.ps1 <backup-dir> [-Yes]
# Honours $env:COMPOSE_PROJECT_NAME (default project: vidyasetu).
param(
  [Parameter(Mandatory = $true)][string]$BackupDir,
  [switch]$Yes
)
# 'Continue', not 'Stop': PowerShell 5.1 turns a native program's redirected
# stderr into a terminating error. Every native call checks $LASTEXITCODE;
# cmdlets that must not fail use -ErrorAction Stop.
$ErrorActionPreference = 'Continue'
$Src = (Resolve-Path -ErrorAction Stop $BackupDir).Path
$Backend = Resolve-Path -ErrorAction Stop (Join-Path $PSScriptRoot '..')
Set-Location $Backend
$Project = if ($env:COMPOSE_PROJECT_NAME) { $env:COMPOSE_PROJECT_NAME } else { 'vidyasetu' }
$Helper = if ($env:BACKUP_HELPER_IMAGE) { $env:BACKUP_HELPER_IMAGE } else { 'postgres:16.15-bookworm' }
$Start = Get-Date
function Run($exe, [string[]]$argv) { & $exe @argv; if ($LASTEXITCODE -ne 0) { throw "$exe $($argv -join ' ') failed ($LASTEXITCODE)" } }
function Counts {
  $r = 'SELECT (SELECT count(*) FROM accounts), (SELECT count(*) FROM applications), (SELECT count(*) FROM documents);' | docker compose exec -T postgres sh -c 'psql -U $POSTGRES_USER -d $POSTGRES_DB -At -F,' 2>$null
  if ($LASTEXITCODE -ne 0 -or -not $r) { return $null }
  $c = $r.Trim().Split(','); return "$($c[0]) accounts, $($c[1]) applications, $($c[2]) documents"
}

foreach ($f in 'db.dump', 'minio-data.tgz', 'manifest.txt') {
  if (-not (Test-Path (Join-Path $Src $f))) { throw "$Src\$f is missing: not a backup-demo folder." }
}
Write-Host 'Checking sha256 sums'
foreach ($line in Get-Content (Join-Path $Src 'manifest.txt') | Where-Object { $_ -match '^\s+[0-9a-f]{64}\s+\*?(db\.dump|minio-data\.tgz)$' }) {
  $parts = ($line.Trim() -replace '\*', '') -split '\s+'
  $actual = (Get-FileHash -ErrorAction Stop -Algorithm SHA256 (Join-Path $Src $parts[1])).Hash.ToLower()
  if ($actual -ne $parts[0]) { throw "Checksum mismatch for $($parts[1]): the backup is damaged." }
  Write-Host "  $($parts[1]): OK"
}

& docker compose exec -T postgres pg_isready -q 2>$null
$current = if ($LASTEXITCODE -eq 0) { $c = Counts; if ($c) { $c } else { '(empty database)' } } else { '(no running database)' }
Write-Host ''
Write-Host '  ##########################################################################' -ForegroundColor Red
Write-Host "  #  WARNING: this OVERWRITES all data of compose project '$Project'." -ForegroundColor Red
Write-Host "  #  Database now:  $current" -ForegroundColor Red
Write-Host '  #  Every MinIO object (uploaded document) is deleted and replaced.' -ForegroundColor Red
Write-Host "  #  Backup:        $Src" -ForegroundColor Red
Write-Host '  #  This cannot be undone. Take a backup first if you need the current data.' -ForegroundColor Red
Write-Host '  ##########################################################################' -ForegroundColor Red
Get-Content (Join-Path $Src 'manifest.txt') -TotalCount 7 | ForEach-Object { Write-Host "  backup $_" }
if (-not $Yes) {
  $answer = Read-Host "Type the project name ($Project) to continue"
  if ($answer -ne $Project) { Write-Host 'Cancelled; nothing changed.'; exit 1 }
}

Write-Host '- starting the stack (creates volumes, roles and schema if missing)'
Run docker @('compose', 'up', '-d')
for ($i = 0; $i -lt 60; $i++) { & docker compose exec -T postgres pg_isready -q; if ($LASTEXITCODE -eq 0) { break }; Start-Sleep 2 }

Write-Host '- stopping api'
Run docker @('compose', 'stop', 'api')
Write-Host '- database (pg_restore --clean, one transaction)'
Run docker @('compose', 'cp', (Join-Path $Src 'db.dump'), 'postgres:/tmp/vs-restore.dump')
# A backup older than the schema has no entry for tables added by newer
# migrations. --clean leaves those tables alone, and their triggers then block
# dropping the functions the backup re-creates (e.g. the audit hash chain).
# Drop only tables the backup does not contain; the api re-runs the newer
# migrations on start and re-creates them, so the backup is upgraded in place.
Write-Host '- tables newer than the backup'
$dropNewer = @'
set -e
pg_restore -l /tmp/vs-restore.dump | awk '$4 == "TABLE" && $5 == "public" { print $6 }' | sort -u > /tmp/vs-backup-tables
psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -c "SELECT tablename FROM pg_tables WHERE schemaname = 'public'" | sort -u > /tmp/vs-live-tables
[ -s /tmp/vs-backup-tables ] || { echo "Could not list the tables in the backup." >&2; exit 1; }
extra=$(comm -13 /tmp/vs-backup-tables /tmp/vs-live-tables | grep -E '^[a-z_][a-z0-9_]*$' || true)
rm -f /tmp/vs-backup-tables /tmp/vs-live-tables
if [ -n "$extra" ]; then
  echo "  dropping (re-created by migrations on start): $(echo $extra)"
  for t in $extra; do echo "DROP TABLE IF EXISTS public.\"$t\" CASCADE;"; done | psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -q -1
else
  echo "  none"
fi
# The same for a foreign key a newer migration added to an older table: --clean
# does not know it, and it blocks dropping the primary key it points to.
echo "- foreign keys newer than the backup"
pg_restore -l /tmp/vs-restore.dump | awk '$4 == "FK" && $5 == "CONSTRAINT" && $6 == "public" { print $7 "." $8 }' | sort -u > /tmp/vs-backup-fks
psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -c "SELECT c.relname || '.' || k.conname FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid WHERE k.contype = 'f' AND k.connamespace = 'public'::regnamespace" | sort -u > /tmp/vs-live-fks
[ -s /tmp/vs-backup-fks ] || { echo "Could not list the foreign keys in the backup." >&2; exit 1; }
extra=$(comm -13 /tmp/vs-backup-fks /tmp/vs-live-fks | grep -E '^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$' || true)
rm -f /tmp/vs-backup-fks /tmp/vs-live-fks
if [ -n "$extra" ]; then
  echo "  dropping (re-created by migrations on start): $(echo $extra)"
  for k in $extra; do echo "ALTER TABLE public.\"${k%%.*}\" DROP CONSTRAINT IF EXISTS \"${k##*.}\";"; done | psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -q -1
else
  echo "  none"
fi
# The dump records what app_user was granted, not what was revoked from it. A
# table recreated while the default privileges are in force would keep them all
# (e.g. INSERT on audit_logs). Clear them first; the backup sets them again.
echo "- default privileges"
psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -q -1 \
  -c "ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM app_user" \
  -c "ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM app_user"
'@
# Windows PowerShell mangles embedded quotes in native arguments, so the step
# goes into the container as a file (LF line endings) instead of `sh -c`.
$dropFile = [IO.Path]::GetTempFileName()
try {
  [IO.File]::WriteAllText($dropFile, ($dropNewer -replace "`r", ''), (New-Object Text.UTF8Encoding $false))
  Run docker @('compose', 'cp', $dropFile, 'postgres:/tmp/vs-drop-newer.sh')
} finally {
  Remove-Item -Force $dropFile -ErrorAction SilentlyContinue
}
Run docker @('compose', 'exec', '-T', 'postgres', 'sh', '-c', 'sh /tmp/vs-drop-newer.sh; s=$?; rm -f /tmp/vs-drop-newer.sh; exit $s')
Run docker @('compose', 'exec', '-T', 'postgres', 'sh', '-c', 'pg_restore -U $POSTGRES_USER -d $POSTGRES_DB --clean --if-exists --single-transaction --exit-on-error /tmp/vs-restore.dump; s=$?; rm -f /tmp/vs-restore.dump; exit $s')

Write-Host '- documents'
$Vol = docker volume ls -q --filter "label=com.docker.compose.project=$Project" --filter 'label=com.docker.compose.volume=minio-data'
if (-not $Vol) { throw "No minio-data volume for project '$Project'." }
Run docker @('compose', 'stop', 'minio')
Run docker @('run', '--rm', '-v', "${Vol}:/data", '-v', "${Src}:/backup:ro", $Helper, 'sh', '-c', 'find /data -mindepth 1 -delete && tar -C /data -xzf /backup/minio-data.tgz')

Write-Host '- starting everything'
Run docker @('compose', 'up', '-d')
$port = if ($env:API_HOST_PORT) { $env:API_HOST_PORT } else { '3000' }
$ok = $false
for ($i = 0; $i -lt 90; $i++) {
  try { if ((Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$port/health/ready" -TimeoutSec 5).StatusCode -eq 200) { $ok = $true; break } } catch { }
  Start-Sleep 2
}
if (-not $ok) { throw 'api not ready after 3 minutes: docker compose logs api' }
Write-Host "Restored: $(Counts)"
Write-Host ("Restore done in {0}s." -f [int]((Get-Date) - $Start).TotalSeconds)
Write-Host 'Check the demo numbers with: node scripts/demo/summary-demo.mjs'
