@echo off
setlocal
title Douyin Sidebar Layout - Status
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" -Action Status
set "installerExit=%ERRORLEVEL%"
echo.
if not "%installerExit%"=="0" echo Status failed. Read the error above.
if not defined DOUYIN_SIDEBAR_NO_PAUSE pause
exit /b %installerExit%
