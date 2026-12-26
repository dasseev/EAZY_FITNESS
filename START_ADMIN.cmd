@echo off
setlocal
cd /d "%~dp0"
set "NODE_EXE="
if exist ".site-tools\node.exe" set "NODE_EXE=%~dp0.site-tools\node.exe"
if not defined NODE_EXE for /f "delims=" %%I in ('where node.exe 2^>nul') do if not defined NODE_EXE set "NODE_EXE=%%I"
if not defined NODE_EXE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE_EXE (
  echo Node.js was not found. Install Node.js 24 LTS or place node.exe in .site-tools.
  pause
  exit /b 1
)
"%NODE_EXE%" --no-warnings -e "require('node:sqlite')" >nul 2>&1
if errorlevel 1 (
  echo This version of Node.js does not support SQLite. Install Node.js 24 LTS.
  pause
  exit /b 1
)
set "BROWSER_FLAG=--open-browser"
if /i "%~1"=="--no-browser" set "BROWSER_FLAG="
"%NODE_EXE%" server\site.mjs %BROWSER_FLAG%
if errorlevel 1 pause
