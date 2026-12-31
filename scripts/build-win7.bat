@echo off
chcp 65001 >nul
echo ============================================================
echo  HTNproX X32 - Build File Cai Dat .EXE cho Windows 7/8/10/11
echo  (Electron 22.3.27 LTS - Ho tro x64 64-bit va ia32 32-bit)
echo ============================================================
cd /d "%~dp0.."

where node >nul 2>nul
if errorlevel 1 (
  echo [LOI] Khong tim thay Node.js! Hay cai Node.js LTS tu https://nodejs.org
  pause
  exit /b 1
)

if not exist build\icon.ico (
  echo [INFO] Dang tao tu dong icon va tai nguyen desktop trong build\...
  call node scripts/ensure-build-assets.mjs
)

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
pause
exit /b 0

:err
echo.
echo [LOI] Qua trinh build gap su co. Vui long kiem tra da cai Node.js ^>= 18 va co ket noi mang.
pause
exit /b 1
