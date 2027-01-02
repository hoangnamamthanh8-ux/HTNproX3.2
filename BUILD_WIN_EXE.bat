@echo off
chcp 65001 >nul
echo ============================================================
echo  HTNproX X32 - BUILD RIENG FILE .EXE CHO WINDOWS (7/8/10/11)
echo  Cau hinh: electron-builder.win.yml
echo  Dau ra:   release-win\ (Setup .exe + Portable .exe)
echo ============================================================
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [LOI] Khong tim thay Node.js! Hay cai Node.js LTS ^>= 18 tai https://nodejs.org
  pause
  exit /b 1
)

for /f "tokens=1 delims=v." %%v in ('node -v') do set NODE_MAJOR=%%v
if not defined NODE_MAJOR set NODE_MAJOR=0
if %NODE_MAJOR% LSS 18 (
  echo [LOI] Phien ban Node.js qua cu ^(can ^>= 18^). Hay nang cap tai https://nodejs.org
  pause
  exit /b 1
)

if exist package-lock.json (
  call npm ci --legacy-peer-deps
  if errorlevel 1 call npm install --legacy-peer-deps
) else (
  call npm install --legacy-peer-deps
)
if errorlevel 1 goto :err

call node scripts/ensure-build-assets.mjs
if errorlevel 1 goto :err

call node scripts/build-desktop.mjs --win
if errorlevel 1 goto :err

echo.
echo [THANH CONG] File cai dat Windows (.exe) nam trong: %CD%\release-win\
dir /b release-win\*.exe 2>nul
if exist release-win explorer release-win
pause
exit /b 0

:err
echo.
echo [LOI] Qua trinh build Windows .exe gap su co.
echo  - Kiem tra Node.js ^>= 18 va ket noi Internet.
echo  - Dong ung dung HTNproX X32 neu dang mo ^(tranh khoa file trong release-win\^).
echo  - Tam tat Windows Defender neu bao chan rcedit/makensis khi dong goi.
pause
exit /b 1
