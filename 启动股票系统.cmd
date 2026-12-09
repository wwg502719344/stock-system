@echo off
setlocal
cd /d "%~dp0"
title Stock System

where java >nul 2>nul
if errorlevel 1 (
    echo [ERROR] java not found in PATH. Please install JDK 17 and add it to PATH.
    pause
    exit /b 1
)

where mvn >nul 2>nul
if errorlevel 1 (
    echo [WARN] mvn not found in PATH. Build will be skipped if target\stock-system.jar exists.
)

netstat -ano | findstr /C:":8080" | findstr /C:"LISTENING" >nul
if not errorlevel 1 (
    echo Stock system is already running.
    echo Opening http://localhost:8080 ...
    start "" "http://localhost:8080"
    timeout /t 2 >nul
    exit /b 0
)

echo Starting stock system. The browser will open automatically when ready...
start "" powershell -NoProfile -WindowStyle Hidden -Command "for($i=0;$i -lt 90;$i++){try{$c=New-Object Net.Sockets.TcpClient('127.0.0.1',8080);$c.Close();Start-Process 'http://localhost:8080';exit}catch{Start-Sleep -Seconds 2}}"

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-app.ps1"

echo.
echo Stock system stopped. Press any key to close this window.
pause >nul
