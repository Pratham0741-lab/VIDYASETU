# VIDYASETU: back up the demo state (database + MinIO documents), Windows PowerShell.
# Same output as backup-demo.sh: $env:DEMO_BACKUP_DIR\<timestamp>\ (default ..\.demo-backups)
# with db.dump, minio-data.tgz and manifest.txt. Secrets are NOT copied.
#
# Usage (from backend\):  powershell -ExecutionPolicy Bypass -File scripts\backup-demo.ps1
# Honours $env:COMPOSE_PROJECT_NAME (default project: vidyasetu).
# Binary data never passes through a PowerShell pipe (PowerShell 5.1 would
# re-encode it): files move with `docker compose cp` and a bind mount.
# 'Continue', not 'Stop': PowerShell 5.1 turns a native program's redirected
# stderr into a terminating error. Every native call checks $LASTEXITCODE;
# cmdlets that must not fail use -ErrorAction Stop.
$ErrorActionPreference = 'Continue'
$Backend = Resolve-Path -ErrorAction Stop (Join-Path $PSScriptRoot '..')
Set-Location $Backend
$Project = if ($env:COMPOSE_PROJECT_NAME) { $env:COMPOSE_PROJECT_NAME } else { 'vidyasetu' }
$Helper = if ($env:BACKUP_HELPER_IMAGE) { $env:BACKUP_HELPER_IMAGE } else { 'postgres:16.15-bookworm' }
$Root = if ($env:DEMO_BACKUP_DIR) { $env:DEMO_BACKUP_DIR } else { Join-Path (Split-Path $Backend -Parent) '.demo-backups' }
$Dest = Join-Path $Root (Get-Date -Format 'yyyyMMdd-HHmmss')
$Start = Get-Date
function Run($exe, [string[]]$argv) { & $exe @argv; if ($LASTEXITCODE -ne 0) { throw "$exe $($argv -join ' ') failed ($LASTEXITCODE)" } }

$Vol = docker volume ls -q --filter "label=com.docker.compose.project=$Project" --filter 'label=com.docker.compose.volume=minio-data'
if (-not $Vol) { throw "No minio-data volume for compose project '$Project'. Is the stack up?" }
& docker compose exec -T postgres pg_isready -q
if ($LASTEXITCODE -ne 0) { throw 'postgres is not running (docker compose up -d).' }

New-Item -ErrorAction Stop -ItemType Directory -Force -Path $Dest | Out-Null
Write-Host "Backing up project '$Project' to $Dest"
try {
  Write-Host '- stopping api (no writes during the backup)'
  Run docker @('compose', 'stop', 'api')

  Write-Host '- database'
  Run docker @('compose', 'exec', '-T', 'postgres', 'sh', '-c', 'pg_dump -U $POSTGRES_USER -d $POSTGRES_DB -Fc -f /tmp/vs-backup.dump')
  Run docker @('compose', 'cp', 'postgres:/tmp/vs-backup.dump', (Join-Path $Dest 'db.dump'))
  Run docker @('compose', 'exec', '-T', 'postgres', 'rm', '-f', '/tmp/vs-backup.dump')
  # SQL goes in on stdin: PowerShell 5.1 drops embedded double quotes from native arguments.
  $counts = ('SELECT (SELECT count(*) FROM accounts), (SELECT count(*) FROM applications), (SELECT count(*) FROM documents), (SELECT count(*) FROM audit_logs), (SELECT migration_name FROM _prisma_migrations ORDER BY finished_at DESC NULLS LAST LIMIT 1);' | docker compose exec -T postgres sh -c 'psql -U $POSTGRES_USER -d $POSTGRES_DB -At -F,')
  if ($LASTEXITCODE -ne 0 -or -not $counts) { throw 'Could not read the row counts.' }
  $counts = $counts.Trim().Split(',')

  Write-Host "- documents (MinIO volume $Vol)"
  Run docker @('compose', 'stop', 'minio')
  Run docker @('run', '--rm', '-v', "${Vol}:/data:ro", '-v', "${Dest}:/backup", $Helper, 'tar', '-C', '/data', '-czf', '/backup/minio-data.tgz', '.')
} finally {
  & docker compose start minio api | Out-Null
}

$h1 = (Get-FileHash -ErrorAction Stop -Algorithm SHA256 (Join-Path $Dest 'db.dump')).Hash.ToLower()
$h2 = (Get-FileHash -ErrorAction Stop -Algorithm SHA256 (Join-Path $Dest 'minio-data.tgz')).Hash.ToLower()
@(
  "created: $((Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ'))",
  "compose_project: $Project",
  "migration_head: $($counts[4])",
  "accounts: $($counts[0])",
  "applications: $($counts[1])",
  "documents: $($counts[2])",
  "audit_logs: $($counts[3])",
  'sha256:',
  "  $h1  db.dump",
  "  $h2  minio-data.tgz"
) | Set-Content -ErrorAction Stop -Encoding ascii (Join-Path $Dest 'manifest.txt')

Get-Content (Join-Path $Dest 'manifest.txt')
Write-Host ("`nBackup done in {0}s: {1}" -f [int]((Get-Date) - $Start).TotalSeconds, $Dest)
Write-Host "Restore with: powershell -File scripts\restore-demo.ps1 `"$Dest`""
