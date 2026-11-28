@echo off
cd /d "%~dp0"
if exist ".venv\Scripts\activate.bat" call ".venv\Scripts\activate.bat"
echo Starting RallyVision local TrackNetV3 API at http://127.0.0.1:8000
python -m uvicorn server:app --host 127.0.0.1 --port 8000
pause
