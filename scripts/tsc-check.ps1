$root = Split-Path -Parent $PSScriptRoot
$nodeDir = Join-Path $root ".tools\nodejs"
$env:PATH = "$nodeDir;$env:PATH"
Set-Location $root
Write-Host "Checking packages/cursor-bridge..."
npx tsc --noEmit -p packages/cursor-bridge
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Checking packages/orchestrator..."
npx tsc --noEmit -p packages/orchestrator
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Checking apps/web..."
npx tsc --noEmit -p apps/web
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "All TypeScript checks passed!"
