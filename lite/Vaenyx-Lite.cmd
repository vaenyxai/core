@echo off
setlocal
cd /d "%~dp0"
node --version >nul 2>nul || (echo Install Node.js 24 or later to start Lite. & pause & exit /b 1)
node server.mjs --open
if errorlevel 1 pause
