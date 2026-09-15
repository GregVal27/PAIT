$root = Split-Path -Parent $PSScriptRoot
$nodeDir = Join-Path $root ".tools\nodejs"
if (Test-Path (Join-Path $nodeDir "node.exe")) {
  $env:PATH = "$nodeDir;$env:PATH"
}
Set-Location $root
npm run dev -w @pait/orchestrator
