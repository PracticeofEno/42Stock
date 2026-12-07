$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$pgBin = Join-Path $projectRoot '.tools\postgres\pgsql\bin'
$pgData = Join-Path $projectRoot 'data\postgres'
$privateEnv = Join-Path $projectRoot '.env'
if (-not (Test-Path -LiteralPath (Join-Path $pgBin 'initdb.exe'))) {
    throw 'Portable PostgreSQL is missing. See README.md for Docker or existing PostgreSQL setup.'
}
if (Test-Path -LiteralPath (Join-Path $pgData 'PG_VERSION')) {
    Write-Output 'PostgreSQL database is already initialized.'
    exit 0
}
$password = [guid]::NewGuid().ToString('N')
$passwordFile = Join-Path $projectRoot '.tools\postgres-init-password.txt'
[System.IO.File]::WriteAllText($passwordFile, $password, [System.Text.UTF8Encoding]::new($false))
& (Join-Path $pgBin 'initdb.exe') -D $pgData -U stock -E UTF8 --locale=C --auth=scram-sha-256 --pwfile=$passwordFile
if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL initialization failed.' }
# 파일을 삭제할 필요 없이 빈 내용으로 덮어써 초기화 암호를 제거합니다.
[System.IO.File]::WriteAllText($passwordFile, '')
$envText = [System.IO.File]::ReadAllText($privateEnv)
$connection = 'DATABASE_URL=postgresql+psycopg://stock:' + $password + '@127.0.0.1:5432/stock'
$envText = [regex]::Replace($envText, '(?m)^DATABASE_URL=.*$', $connection)
[System.IO.File]::WriteAllText($privateEnv, $envText, [System.Text.UTF8Encoding]::new($false))
& (Join-Path $pgBin 'pg_ctl.exe') -D $pgData -l (Join-Path $projectRoot 'data\postgres.log') -o '-h 127.0.0.1 -p 5432' -w start
if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL could not start on localhost:5432.' }
$env:PGPASSWORD = $password
& (Join-Path $pgBin 'createdb.exe') -h 127.0.0.1 -p 5432 -U stock stock
if ($LASTEXITCODE -ne 0) { throw 'Database creation failed.' }
Write-Output 'Local PostgreSQL ready. Credentials are stored only in .env.'
