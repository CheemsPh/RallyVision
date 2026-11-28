@echo off
cd /d "%~dp0"
echo RallyVision Web UI: http://127.0.0.1:5500
py -m http.server 5500
pause
