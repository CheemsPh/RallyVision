@echo off
setlocal
cd /d "%~dp0"
echo ================================================
echo RallyVision 0.4 - Cai dat TrackNetV3 backend
echo ================================================

where git >nul 2>nul
if errorlevel 1 (
  echo [LOI] Chua tim thay Git. Cai Git for Windows roi chay lai file nay.
  pause
  exit /b 1
)
py -3.8 --version >nul 2>nul
if errorlevel 1 (
  echo [LOI] Can Python 3.8 de tuong thich voi moi truong TrackNetV3 goc.
  echo Hay cai Python 3.8.x va danh dau Add Python to PATH.
  pause
  exit /b 1
)

if not exist ".venv\Scripts\python.exe" (
  echo [1/5] Tao moi truong Python...
  py -3.8 -m venv .venv
  if errorlevel 1 goto :failed
)
call ".venv\Scripts\activate.bat"
python -m pip install --upgrade pip

if not exist "TrackNetV3\predict.py" (
  echo [2/5] Tai ma nguon TrackNetV3 chinh thuc...
  git clone --depth 1 https://github.com/qaz812345/TrackNetV3.git TrackNetV3
  if errorlevel 1 goto :failed
) else (
  echo [2/5] Da co ma nguon TrackNetV3.
)

echo [3/5] Cai dependencies cua TrackNetV3...
python -m pip install -r TrackNetV3\requirements.txt
if errorlevel 1 goto :failed

echo [4/5] Cai local API cho RallyVision...
python -m pip install fastapi==0.110.0 uvicorn==0.27.1 python-multipart==0.0.9 gdown==5.1.0
if errorlevel 1 goto :failed

echo [5/5] Kiem tra checkpoint...
if not exist "TrackNetV3\ckpts" mkdir "TrackNetV3\ckpts"
if not exist "TrackNetV3\ckpts\TrackNet_best.pt" goto :download_checkpoints
if not exist "TrackNetV3\ckpts\InpaintNet_best.pt" goto :download_checkpoints
goto :check_checkpoint_result

:download_checkpoints
if not exist "TrackNetV3_ckpts.zip" (
  echo Dang thu tai checkpoint tu Google Drive...
  python -m gdown --fuzzy "https://drive.google.com/file/d/1CfzE87a0f6LhBp0kniSl1-89zaLCZ8cA/view" -O TrackNetV3_ckpts.zip
)
if exist "TrackNetV3_ckpts.zip" (
  powershell -NoProfile -Command "Expand-Archive -LiteralPath 'TrackNetV3_ckpts.zip' -DestinationPath 'TrackNetV3' -Force"
  powershell -NoProfile -Command "Get-ChildItem -Path 'TrackNetV3' -Filter '*.pt' -Recurse | ForEach-Object { if ($_.DirectoryName -ne (Resolve-Path 'TrackNetV3\ckpts').Path) { Copy-Item $_.FullName -Destination 'TrackNetV3\ckpts' -Force } }"
)
:check_checkpoint_result
if not exist "TrackNetV3\ckpts\TrackNet_best.pt" (
  echo.
  echo CHUA CO DU CHECKPOINT. Hay tai ZIP tu link:
  echo https://drive.google.com/file/d/1CfzE87a0f6LhBp0kniSl1-89zaLCZ8cA/view
  echo Giai nen va copy TrackNet_best.pt va InpaintNet_best.pt vao TrackNetV3\ckpts.
  echo.
) else if not exist "TrackNetV3\ckpts\InpaintNet_best.pt" (
  echo [CAN BO SUNG] Chua thay InpaintNet_best.pt. Kiem tra ZIP checkpoint va copy file vao TrackNetV3\ckpts.
) else (
  echo Da tim thay ca hai checkpoint.
)

echo.
echo Cai dat dependencies hoan tat.
echo Sau khi dat 2 checkpoint vao TrackNetV3\ckpts, chay run_tracknet_server.bat.
echo Neu PyTorch khong cai duoc tren Python 3.8 cua may, xem README_VI.md.
pause
exit /b 0

:failed
echo.
echo [LOI] Cai dat khong hoan tat. Xem thong bao phia tren.
pause
exit /b 1
