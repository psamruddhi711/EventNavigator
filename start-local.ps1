$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (!(Test-Path '.local/data/public_key.pem')) { throw 'For a new install, follow README.md.' }
if (!(Get-NetTCPConnection -LocalPort 3349 -State Listen -ErrorAction SilentlyContinue)) {
    Start-Process -WindowStyle Hidden -FilePath (Get-Command mysqld.exe).Source -ArgumentList ('--no-defaults --datadir="' + $PSScriptRoot + '\.local\data" --bind-address=127.0.0.1 --port=3349 --mysqlx=OFF')
    Start-Sleep -Seconds 4
}
if (!(Test-Path 'dist/index.html')) { npm.cmd run build }
if (!(Get-NetTCPConnection -LocalPort 4173 -State Listen -ErrorAction SilentlyContinue)) { npm.cmd start }

