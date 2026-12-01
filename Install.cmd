@echo off
setlocal
title Douyin Sidebar Layout - Install
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" -Action Install
set "installerExit=%ERRORLEVEL%"
echo.
if "%installerExit%"=="0" (echo Install completed.) else (echo Install failed. Read the error above.)
if not defined DOUYIN_SIDEBAR_NO_PAUSE pause
exit /b %installerExit%
