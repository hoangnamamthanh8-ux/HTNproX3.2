@echo off
chcp 65001 >nul
echo ============================================================
echo  HTNproX X32 - Build File Cai Dat .EXE cho Windows 7/8/10/11
echo  (Electron 22.3.27 LTS - Ho tro x64 64-bit va ia32 32-bit)
echo ============================================================
cd /d "%~dp0.."

if exist package-lock.json (
  call npm ci --legacy-peer-deps
  if errorlevel 1 call npm install --legacy-peer-deps
) else (
  call npm install --legacy-peer-deps
)
if errorlevel 1 goto :err

set ELECTRON_BUILD=true
call npm run build
if errorlevel 1 goto :err

call npm install --no-save electron@22.3.27 electron-builder@24.13.3
if errorlevel 1 goto :err

set CSC_IDENTITY_AUTO_DISCOVERY=false
call npx electron-builder --win nsis portable --x64 --ia32 --config electron-builder.yml
if errorlevel 1 goto :err

echo.
echo [THANH CONG] Cac file cai dat Windows (.exe) da duoc tao trong thu muc:
dir /b release\*.exe 2>nul
echo Thu muc: %CD%\release\
pause
exit /b 0

:err
echo.
echo [LOI] Qua trinh build gap su co. Vui long kiem tra da cai Node.js ^>= 18 va co ket noi mang.
pause
exit /b 1
