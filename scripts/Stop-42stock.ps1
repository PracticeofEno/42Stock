$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$runtimeFile = Join-Path $projectRoot 'data\runtime.json'
if (Test-Path -LiteralPath $runtimeFile) {
    $record = Get-Content -LiteralPath $runtimeFile -Raw | ConvertFrom-Json
    foreach ($entry in $record.processes) {
        $process = Get-Process -Id $entry.id -ErrorAction SilentlyContinue
        if ($process -and $process.Path -eq $entry.executable -and $process.Path.StartsWith($projectRoot + '\', [StringComparison]::OrdinalIgnoreCase)) {
            Stop-Process -Id $entry.id
        }
    }
    @{ processes = @(); root = $projectRoot } | ConvertTo-Json | Set-Content -LiteralPath $runtimeFile -Encoding UTF8
}
$pgBin = Join-Path $projectRoot '.tools\postgres\pgsql\bin'
$pgData = Join-Path $projectRoot 'data\postgres'
if (Test-Path -LiteralPath (Join-Path $pgData 'PG_VERSION')) {
    & (Join-Path $pgBin 'pg_ctl.exe') -D $pgData -m fast -w stop
}
Write-Output '42stock stopped. Collected data is preserved.'
