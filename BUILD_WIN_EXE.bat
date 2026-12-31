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
  echo [LOI] Khong tim thay Node.js! Hay cai Node.js LTS tai https://nodejs.org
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

node scripts/ensure-build-assets.mjs
if errorlevel 1 goto :err

node scripts/build-desktop.mjs --win
if errorlevel 1 goto :err

echo.
echo [THANH CONG] File cai dat Windows (.exe) nam trong: %CD%\release-win\
dir /b release-win\*.exe 2>nul
if exist release-win explorer release-win
pause
exit /b 0

:err
echo.
echo [LOI] Qua trinh build Windows .exe gap su co. Vui long kiem tra Node.js ^>= 18 va mang Internet.
pause
exit /b 1
