$ErrorActionPreference = 'Stop'

Push-Location $PSScriptRoot
try {
    $envFile = Join-Path $PSScriptRoot 'db.env'
    if (Test-Path $envFile) {
        Get-Content $envFile | Where-Object { $_ -match '^\s*[^#][^=]*=' } | ForEach-Object {
            $key, $value = $_ -split '=', 2
            [Environment]::SetEnvironmentVariable($key.Trim(), $value.Trim(), 'Process')
        }
    }
    foreach ($name in @('DB_URL', 'DB_USERNAME')) {
        if (-not [Environment]::GetEnvironmentVariable($name)) {
            throw "$name is not set. Copy db.env.example to db.env and fill in your cloud MySQL connection."
        }
    }

    $java = (Get-Command java -ErrorAction SilentlyContinue).Source
    if (-not $java) {
        throw 'java not found in PATH. Please install JDK 17.'
    }
    Write-Host "Using java: $java"

    $mvn = (Get-Command mvn -ErrorAction SilentlyContinue).Source
    $jar = Join-Path $PSScriptRoot 'target\stock-system.jar'
    $pom = Join-Path $PSScriptRoot 'pom.xml'
    $needBuild = $false

    if (-not (Test-Path $jar)) {
        $needBuild = $true
    } elseif ((Test-Path $pom) -and ((Get-Item $jar).LastWriteTime -lt (Get-Item $pom).LastWriteTime)) {
        $needBuild = $true
    }
    if (-not $needBuild) {
        $newestSource = Get-ChildItem (Join-Path $PSScriptRoot 'src') -Recurse -File |
            Sort-Object LastWriteTime -Descending | Select-Object -First 1
        if ($newestSource -and $newestSource.LastWriteTime -gt (Get-Item $jar).LastWriteTime) {
            $needBuild = $true
        }
    }

    if ($needBuild) {
        if (-not $mvn) {
            throw 'mvn not found in PATH. Cannot build. Please install Maven, or run "mvn package" manually.'
        }
        Write-Host "Using mvn: $mvn"
        Write-Host 'Building stock-system...'
        & $mvn -DskipTests package
        if ($LASTEXITCODE -ne 0) {
            throw 'Maven build failed.'
        }
    }

    Write-Host 'Starting stock terminal at http://localhost:8080'
    & $java -jar $jar
} finally {
    Pop-Location
}
