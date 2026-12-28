# VIDYASETU: measure the document reader on documents it has never seen.
# Steps and rules: ml/README.md, "Blind test". Everything stays on this computer.
#
# Usage (from backend\):  powershell -ExecutionPolicy Bypass -File scripts\blind-test.ps1 prepare|check|run
param(
  [Parameter(Mandatory = $true)][ValidateSet('prepare', 'check', 'run')][string]$Step,
  [string]$Folder = 'docs\BLIND_TEST',
  [string]$Image = 'vidyasetu-ml:next',
  [int]$Workers = 3
)
$ErrorActionPreference = 'Continue'
Set-Location (Resolve-Path -ErrorAction Stop (Join-Path $PSScriptRoot '..'))
$Backend = (Get-Location).Path
New-Item -ItemType Directory -Force -ErrorAction Stop $Folder | Out-Null
$Blind = (Resolve-Path -ErrorAction Stop $Folder).Path

# Real people's papers: refuse a folder git would pick up.
$probe = Join-Path $Blind 'probe.jpg'
& git check-ignore -q $probe
if ($LASTEXITCODE -ne 0) { throw "$Blind is not ignored by git. Use a folder inside backend\docs." }

if (-not (Split-Path $Blind -Leaf).StartsWith('BLIND')) { throw 'The folder name must start with BLIND.' }

& docker image inspect $Image *> $null
if ($LASTEXITCODE -ne 0) { throw "Docker is not running, or the image $Image is missing (docker build -t $Image ml)." }

# --network none: the documents cannot leave the container.
& docker run --rm --network none -m "$(2 + 2 * $Workers)g" -e PYTHONDONTWRITEBYTECODE=1 `
  -v "${Backend}\ml\app:/app/app:ro" -v "${Backend}\ml\tests:/app/tests:ro" `
  -v "${Backend}\docs:/samples:ro" -v "${Blind}:/blind" `
  $Image python tests/blind_eval.py $Step --workers $Workers
exit $LASTEXITCODE
