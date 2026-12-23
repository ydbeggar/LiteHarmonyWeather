@echo off
rem ===================================================================
rem  LiteHarmonyBrowser one-click build entry
rem
rem  Runs tools\build.ps1 with -ExecutionPolicy Bypass so the default
rem  Restricted policy does not block the unsigned script.
rem  NOTE: keep this file ASCII-only. cmd.exe reads .cmd/.bat as the
rem  ANSI code page (GBK on zh-CN) and UTF-8 comments hang the parser.
rem
rem  Usage:
rem    tools\build.cmd                full flow (smoke -> build -> pack -> verify)
rem    tools\build.cmd -SkipSmoke     skip smoke tests
rem    tools\build.cmd -SkipPack      hvigor output only
rem ===================================================================
setlocal
set "PSBIN=pwsh"
where pwsh >nul 2>nul || set "PSBIN=powershell"
"%PSBIN%" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0build.ps1" %*
exit /b %ERRORLEVEL%
