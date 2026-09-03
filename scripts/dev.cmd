@echo off
set ROOT=%~dp0..
set PATH=%ROOT%\.tools\nodejs;%PATH%
cd /d %ROOT%
call npm run dev
