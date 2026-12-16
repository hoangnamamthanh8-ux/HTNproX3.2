@echo off
chcp 65001 >nul
echo ============================================================
echo  HTNproX X32 - Build Desktop App cho Windows 7 / 8 / 10 / 11
echo  (Su dung Electron 22.3.27 LTS - Ho tro ca x64 va 32-bit)
echo ============================================================
cd /d "%~dp0.."

call npm ci --legacy-peer-deps || call npm install --legacy-peer-deps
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
echo [THANH CONG] File cai dat (.exe) da duoc xuat trong thu muc: release\
pause
exit /b 0

:err
echo.
echo [LOI] Qua trinh build gap su co. Vui long kiem tra Node.js >= 18 va ket noi mang.
pause
exit /b 1
