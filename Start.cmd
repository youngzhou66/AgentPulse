@echo off
cd /d "%~dp0"
title AgentPulse
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Please install Node.js 22 or newer.
  pause
  exit /b 1
)
node -e "fetch('http://127.0.0.1:47631/',{signal:AbortSignal.timeout(2000)}).then(r=>r.text()).then(t=>process.exit(t.includes('AgentPulse')?0:1)).catch(()=>process.exit(1))"
if not errorlevel 1 (
  start "" "http://127.0.0.1:47631/"
  exit /b 0
)
node launch.cjs
if errorlevel 1 pause
