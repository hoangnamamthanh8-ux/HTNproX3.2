@echo off
chcp 65001 >nul
echo ============================================================
echo  HTNproX X32 - Build File Cai Dat .EXE cho Windows 7/8/10/11
echo  (Electron 22.3.27 LTS - Ho tro x64 64-bit va ia32 32-bit)
echo ============================================================
cd /d "%~dp0.."

where node >nul 2>nul
if errorlevel 1 (
  echo [LOI] Khong tim thay Node.js! Hay cai Node.js LTS ^>= 18 tu https://nodejs.org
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

echo [INFO] Dang kiem tra va cap nhat icon/tai nguyen desktop tu logo goc trong build\...
call node scripts/ensure-build-assets.mjs
if errorlevel 1 goto :err

if not exist build\icon.ico (
  echo [LOI] Khong tao duoc build\icon.ico! Vui long kiem tra lai thu muc build\ va scripts\.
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

call node scripts/build-desktop.mjs --win
if errorlevel 1 goto :err

echo.
echo [THANH CONG] Cac file cai dat Windows (.exe) da duoc tao trong thu muc:
dir /b release-win\*.exe 2>nul
echo Thu muc: %CD%\release-win\
if exist release-win explorer release-win
pause
exit /b 0

:err
echo.
echo [LOI] Qua trinh build gap su co.
echo  - Kiem tra da cai Node.js ^>= 18 va co ket noi mang.
echo  - Dong ung dung HTNproX X32 neu dang mo ^(tranh khoa file trong release-win\^).
echo  - Tam tat Windows Defender neu bao chan rcedit/makensis khi dong goi.
pause
exit /b 1
