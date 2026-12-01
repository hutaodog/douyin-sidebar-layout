@echo off
setlocal
title Douyin Sidebar Layout - Uninstall
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" -Action Uninstall
set "installerExit=%ERRORLEVEL%"
echo.
if "%installerExit%"=="0" (echo Uninstall completed. Only the sidebar marker block is removed.) else (echo Uninstall failed. Read the error above.)
if not defined DOUYIN_SIDEBAR_NO_PAUSE pause
exit /b %installerExit%
