$ErrorActionPreference = 'Stop'

# MySQL launcher — currently the project uses embedded H2, so this script is optional.
# Set $env:MYSQL_HOME before invoking if you want to switch back to MySQL.
if (-not $env:MYSQL_HOME) {
    Write-Warning '$env:MYSQL_HOME is not set. Skipping MySQL start (embedded H2 is used instead).'
    exit 0
}

$mysqlHome = $env:MYSQL_HOME
$dataDir = if ($env:MYSQL_DATA_DIR) { $env:MYSQL_DATA_DIR } else { (Join-Path $PSScriptRoot 'mysql-data') }
$config = Join-Path $PSScriptRoot 'mysql-dev.ini'
$logDir = if ($env:MYSQL_LOG_DIR) { $env:MYSQL_LOG_DIR } else { (Join-Path $PSScriptRoot 'logs') }
$stdoutLog = Join-Path $logDir 'stock-mysql.out.log'
$stderrLog = Join-Path $logDir 'stock-mysql.err.log'

if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir | Out-Null }

if (-not (Test-Path (Join-Path $mysqlHome 'bin\mysqld.exe'))) {
    throw "mysqld.exe not found under MYSQL_HOME=$mysqlHome"
}

if (-not (Test-Path (Join-Path $dataDir 'mysql'))) {
    & "$mysqlHome\bin\mysqld.exe" --defaults-file="$config" --initialize-insecure
}

$listening = Get-NetTCPConnection -LocalPort 3306 -State Listen -ErrorAction SilentlyContinue
if (-not $listening) {
    Start-Process -FilePath "$mysqlHome\bin\mysqld.exe" `
        -ArgumentList "--defaults-file=`"$config`"" `
        -RedirectStandardOutput $stdoutLog `
        -RedirectStandardError $stderrLog `
        -WindowStyle Hidden
    $ready = $false
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Seconds 1
        if (Get-NetTCPConnection -LocalPort 3306 -State Listen -ErrorAction SilentlyContinue) {
            $ready = $true
            break
        }
    }
    if (-not $ready) {
        throw "MySQL failed to start. Check $stderrLog"
    }
    Write-Host 'MySQL started on port 3306.'
} else {
    Write-Host 'MySQL is already running on port 3306.'
}

& "$mysqlHome\bin\mysql.exe" -uroot --protocol=tcp -h 127.0.0.1 -P 3306 `
    -e "CREATE DATABASE IF NOT EXISTS stock_system DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;"
Write-Host 'Database stock_system is ready.'
