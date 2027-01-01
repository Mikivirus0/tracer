@echo off
setlocal
cd /d "%~dp0"
title Tracefold - Local wallet intelligence
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Please install Node.js 22.14 or newer from https://nodejs.org/ then reopen this file.
  pause
  exit /b 1
)
node.exe server.cjs --open
if errorlevel 1 pause
endlocal
