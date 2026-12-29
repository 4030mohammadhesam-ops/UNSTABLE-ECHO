@echo off
setlocal
cd /d "%~dp0backend"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 18 or newer is required. Install Node.js, then run this file again.
  pause
  exit /b 1
)
if not exist "node_modules" (
  echo Installing the local server packages for the first time...
  call npm install
  if errorlevel 1 (
    echo Package installation failed. Check your internet connection and try again.
    pause
    exit /b 1
  )
)
echo Starting UNSTABLE // ECHO local server...
start "" cmd /c "timeout /t 3 /nobreak ^>nul ^& start http://127.0.0.1:8787"
call npm start
pause
