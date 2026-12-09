$ErrorActionPreference = 'Stop'

function Find-Jdk {
    $candidates = @(
        'D:\opt\jdk17',
        'D:\opt\jdk',
        'C:\Program Files\Eclipse Adoptium\jdk-17*',
        'C:\Program Files\Java\jdk-17*',
        "$env:USERPROFILE\.jdks\jdk-17*"
    )
    foreach ($c in $candidates) {
        $match = Get-ChildItem $c -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($match -and (Test-Path (Join-Path $match.FullName 'bin\java.exe'))) {
            return $match.FullName
        }
        if (Test-Path $c) {
            if (Test-Path (Join-Path $c 'bin\java.exe')) { return $c }
        }
    }
    return $null
}

function Find-Maven {
    $candidates = @(
        'D:\opt\apache-maven-3.9.11',
        'D:\opt\apache-maven-3.9*',
        'D:\opt\apache-maven-3.8*',
        'C:\Program Files\Apache\maven*',
        "$env:USERPROFILE\.sdkman\candidates\maven\*"
    )
    foreach ($c in $candidates) {
        $match = Get-ChildItem $c -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($match -and (Test-Path (Join-Path $match.FullName 'bin\mvn.cmd'))) {
            return $match.FullName
        }
        if (Test-Path $c) {
            if (Test-Path (Join-Path $c 'bin\mvn.cmd')) { return $c }
        }
    }
    return $null
}

Push-Location $PSScriptRoot
try {
    # ---- 1. 优先使用 D:\opt 下的 JDK 17 + Maven 3.9 ----
    $jdkDir = Find-Jdk
    if ($jdkDir) {
        $env:JAVA_HOME = $jdkDir
        $env:Path = "$jdkDir\bin;" + $env:Path
        Write-Host "Using JAVA_HOME = $jdkDir"
    }

    $mvnDir = Find-Maven
    if ($mvnDir) {
        $env:Path = "$mvnDir\bin;" + $env:Path
        Write-Host "Using MAVEN_HOME = $mvnDir"
    }

    # ---- 2. 读取 db.env ----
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

    # ---- 3. 解析 java / mvn 可执行路径 ----
    $java = (Get-Command java -ErrorAction SilentlyContinue).Source
    if (-not $java) {
        throw 'java not found in PATH. Please install JDK 17.'
    }
    Write-Host "java  => $java ($(& cmd /c "java -version 2>&1" | Select-Object -First 1))"

    $mvn = (Get-Command mvn -ErrorAction SilentlyContinue).Source
    if ($mvn) {
        Write-Host "mvn   => $mvn"
    } else {
        Write-Host "mvn   => (not found, skip build)"
    }

    # ---- 4. 判断是否需要重新构建 ----
    $jar = Join-Path $PSScriptRoot 'target\stock-system.jar'
    $pom = Join-Path $PSScriptRoot 'pom.xml'
    $needBuild = $false

    if (-not (Test-Path $jar)) {
        $needBuild = $true
    } elseif ((Test-Path $pom) -and ((Get-Item $jar).LastWriteTime -lt (Get-Item $pom).LastWriteTime)) {
        $needBuild = $true
    }
    if (-not $needBuild -and (Test-Path (Join-Path $PSScriptRoot 'src'))) {
        $newestSource = Get-ChildItem (Join-Path $PSScriptRoot 'src') -Recurse -File |
            Sort-Object LastWriteTime -Descending | Select-Object -First 1
        if ($newestSource -and ($newestSource.LastWriteTime -gt (Get-Item $jar).LastWriteTime)) {
            $needBuild = $true
        }
    }

    if ($needBuild) {
        if (-not $mvn) {
            throw 'mvn not found. Cannot build.'
        }
        Write-Host 'Building stock-system...'
        & $mvn -DskipTests package
        if ($LASTEXITCODE -ne 0) {
            throw 'Maven build failed.'
        }
    } else {
        Write-Host 'Jar is up to date, skipping build.'
    }

    # ---- 5. 启动 ----
    Write-Host ''
    Write-Host '========================================='
    Write-Host '  Starting stock terminal at http://localhost:8080'
    Write-Host '========================================='
    & java -jar $jar
} finally {
    Pop-Location
}
