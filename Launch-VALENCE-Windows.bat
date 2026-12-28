@echo off
title VALENCE — Windows App
cd /d "%~dp0"

if not exist "dist-server\server\index.js" (
  echo Building VALENCE...
  call npm run build
)

powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 http://localhost:3000/health; exit 0 } catch { exit 1 }"
if %errorlevel% neq 0 (
  echo Starting VALENCE game server...
  start "" /B node dist-server\server\index.js
  timeout /t 2 /nobreak >nul
)

set "URL=http://localhost:3000"
where msedge >nul 2>&1
if %errorlevel%==0 (
  start "" msedge --app=%URL% --window-size=1440,900
  exit /b 0
)
if exist "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" (
  start "" "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --app=%URL% --window-size=1440,900
  exit /b 0
)
where chrome >nul 2>&1
if %errorlevel%==0 (
  start "" chrome --app=%URL% --window-size=1440,900
  exit /b 0
)
if exist "C:\Program Files\Google\Chrome\Application\chrome.exe" (
  start "" "C:\Program Files\Google\Chrome\Application\chrome.exe" --app=%URL% --window-size=1440,900
  exit /b 0
)
start "" %URL%
