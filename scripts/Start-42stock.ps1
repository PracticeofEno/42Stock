param([switch]$WithoutWorker)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$python = Join-Path $projectRoot 'backend\.venv\Scripts\python.exe'
$nodeDirectory = Get-ChildItem -LiteralPath (Join-Path $projectRoot '.tools\node') -Directory | Select-Object -First 1
$node = Join-Path $nodeDirectory.FullName 'node.exe'
$pgBin = Join-Path $projectRoot '.tools\postgres\pgsql\bin'
$pgData = Join-Path $projectRoot 'data\postgres'
$runtimeFile = Join-Path $projectRoot 'data\runtime.json'
$env:PYTHONUTF8 = '1'
$env:NEXT_TELEMETRY_DISABLED = '1'
if (Test-Path -LiteralPath $runtimeFile) {
    $running = Get-Content -LiteralPath $runtimeFile -Raw | ConvertFrom-Json
    $active = @($running.processes | Where-Object { Get-Process -Id $_.id -ErrorAction SilentlyContinue })
    if ($active.Count -gt 0) { Write-Output '42stock is already running. http://localhost:3000'; exit 0 }
}
if (-not (Test-Path -LiteralPath $python)) { throw 'Backend dependencies are missing. See README.md.' }
if (Test-Path -LiteralPath (Join-Path $pgData 'PG_VERSION')) {
    & (Join-Path $pgBin 'pg_ctl.exe') -D $pgData status | Out-Null
    if ($LASTEXITCODE -ne 0) {
        & (Join-Path $pgBin 'pg_ctl.exe') -D $pgData -l (Join-Path $projectRoot 'data\postgres.log') -o '-h 127.0.0.1 -p 5432' -w start
        if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL could not start.' }
    }
}
$processRecords = @()
try {
    $api = Start-Process -FilePath $python -ArgumentList '-m uvicorn app.api:app --host 127.0.0.1 --port 8000' -WorkingDirectory (Join-Path $projectRoot 'backend') -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $projectRoot 'data\api.log') -RedirectStandardError (Join-Path $projectRoot 'data\api-error.log')
    $processRecords += @{ id = $api.Id; name = 'api'; executable = $python }
    $web = Start-Process -FilePath $node -ArgumentList 'node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3000' -WorkingDirectory (Join-Path $projectRoot 'frontend') -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $projectRoot 'data\web.log') -RedirectStandardError (Join-Path $projectRoot 'data\web-error.log')
    $processRecords += @{ id = $web.Id; name = 'web'; executable = $node }
    if (-not $WithoutWorker) {
        $worker = Start-Process -FilePath $python -ArgumentList '-m app.worker' -WorkingDirectory (Join-Path $projectRoot 'backend') -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $projectRoot 'data\worker.log') -RedirectStandardError (Join-Path $projectRoot 'data\worker-error.log')
        $processRecords += @{ id = $worker.Id; name = 'worker'; executable = $python }
    }
} finally {
    @{ processes = $processRecords; root = $projectRoot } | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $runtimeFile -Encoding UTF8
}
Write-Output '42stock: http://localhost:3000'
Write-Output 'API documentation: http://localhost:8000/docs'
