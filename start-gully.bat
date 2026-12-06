@echo off
setlocal
cd /d "%~dp0"
if not exist node_modules (
  echo Installing Gully Live dependencies...
  call npm install
  if errorlevel 1 exit /b 1
)
echo Starting Gully Live. Open the URL printed below.
call npm run dev
