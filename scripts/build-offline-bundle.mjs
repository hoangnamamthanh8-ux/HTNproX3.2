import { execFileSync, execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const rootDir = process.cwd();
const outDir = path.join(rootDir, 'public', 'downloads');
fs.mkdirSync(outDir, { recursive: true });

// 1. Build Vite production CSS
execSync('npm run build', { stdio: 'inherit', cwd: rootDir });

const assetsDir = path.join(rootDir, 'dist', 'assets');
const cssFile = fs.readdirSync(assetsDir).find((f) => f.endsWith('.css'));
if (!cssFile) {
  throw new Error('Could not find compiled CSS inside dist/assets');
}
const css = fs.readFileSync(path.join(assetsDir, cssFile), 'utf8');

// 2. Bundle React/TypeScript into a standalone IIFE JS bundle (works on file:// and Chromium 108+ / Win7+)
const tmpJs = '/tmp/htnprox_offline_iife.js';
execSync(
  `./node_modules/.bin/esbuild src/main.tsx --bundle --format=iife --minify --jsx=automatic --platform=browser --target=chrome108 --loader:.css=empty --define:process.env.NODE_ENV='"production"' --outfile=${tmpJs}`,
  { stdio: 'inherit', cwd: rootDir },
);

let js = fs.readFileSync(tmpJs, 'utf8');
js = js.replace(/<\/script/gi, '<\\/script');

const offlineHtml = `<!doctype html>
<html lang="vi">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>HTNproX X32 Vintage Console 32CH — Offline</title>
    <link rel="icon" type="image/png" href="./assets/aistudio/htnpro_logo_text_cutout_45f3f0f1.png" />
    <style>${css}</style>
  </head>
  <body class="fixed-chassis">
    <div id="root"></div>
    <script>${js}</script>
  </body>
</html>
`;

const offlineHtmlPath = path.join(outDir, 'HTNproX_X32_32CH_Offline.html');
fs.writeFileSync(offlineHtmlPath, offlineHtml, 'utf8');

// 3. Assemble ZIP archive (Offline HTML + standalone desktop launchers + Win/Mac builders + full source)
const zipPath = path.join(outDir, 'HTNproX-X32-Offline.zip');
const macLauncher = `#!/bin/bash
DIR="$(cd "$(dirname "$0")" && pwd)"
HTML_PATH="$DIR/HTNproX_X32_32CH_Offline.html"
APP_URL="file://$HTML_PATH"

CHROME_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
EDGE_BIN="/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
BRAVE_BIN="/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"

if [ -x "$CHROME_BIN" ]; then
  nohup "$CHROME_BIN" --app="$APP_URL" --new-window >/dev/null 2>&1 &
  exit 0
elif [ -x "$EDGE_BIN" ]; then
  nohup "$EDGE_BIN" --app="$APP_URL" --new-window >/dev/null 2>&1 &
  exit 0
elif [ -x "$BRAVE_BIN" ]; then
  nohup "$BRAVE_BIN" --app="$APP_URL" --new-window >/dev/null 2>&1 &
  exit 0
fi

open "$HTML_PATH"
`;

const winLauncher = `@echo off\r\nchcp 65001 >nul\r\nset "HTML_PATH=%~dp0HTNproX_X32_32CH_Offline.html"\r\nset "HTML_URL=file:///%HTML_PATH:\\=/%"\r\nfor %%B in (\r\n  "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"\r\n  "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe"\r\n  "%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe"\r\n  "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe"\r\n  "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe"\r\n) do (\r\n  if exist %%~B (\r\n    start "" %%~B --app="%HTML_URL%" --new-window\r\n    exit /b 0\r\n  )\r\n)\r\nstart "" "%HTML_PATH%"\r\n`;

const macDmgBuilder = `#!/bin/bash
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
if [ -f "$DIR/HTNproX-X32-Source/scripts/build-mac.sh" ]; then
  bash "$DIR/HTNproX-X32-Source/scripts/build-mac.sh" "$@"
elif [ -f "$DIR/scripts/build-mac.sh" ]; then
  bash "$DIR/scripts/build-mac.sh" "$@"
else
  echo "[LOI] Khong tim thay HTNproX-X32-Source/scripts/build-mac.sh"
  exit 1
fi
`;

const winExeBuilder = `@echo off\r\nchcp 65001 >nul\r\ncd /d "%~dp0"\r\nif exist "HTNproX-X32-Source\\scripts\\build-win7.bat" (\r\n  call "HTNproX-X32-Source\\scripts\\build-win7.bat"\r\n  exit /b %errorlevel%\r\n)\r\nif exist "scripts\\build-win7.bat" (\r\n  call "scripts\\build-win7.bat"\r\n  exit /b %errorlevel%\r\n)\r\necho [LOI] Khong tim thay HTNproX-X32-Source\\scripts\\build-win7.bat\r\npause\r\n`;

const guideTxt = `HTNproX X32 Vintage Console 32CH — Gói Phần Mềm Chạy Trực Tiếp Trên Máy & Build .EXE / .DMG
==================================================================================================

1. CHẠY TRỰC TIẾP NGAY TRÊN MÁY (KHÔNG CẦN CÀI ĐẶT / KHÔNG CẦN MẠNG / KHÔNG CẦN NODE.JS):
   - macOS: Nhấn đúp file "MO_APP_MAC_OFFLINE.command" (mở dạng cửa sổ App độc lập qua Chrome/Edge/Safari).
     (Nếu macOS báo chặn bảo mật lần đầu: Chuột phải vào file -> chọn "Open" / "Mở", hoặc mở trực tiếp file "HTNproX_X32_32CH_Offline.html").
   - Windows: Nhấn đúp file "MO_APP_WIN_OFFLINE.bat" hoặc mở trực tiếp "HTNproX_X32_32CH_Offline.html".

2. ĐÓNG GÓI FILE CÀI ĐẶT macOS (.DMG & .APP) TRỰC TIẾP TRÊN MÁY MAC CỦA BẠN:
   - Nhấn đúp file "TAO_FILE_DMG_MAC.command" (tự động build file .dmg cho máy Mac hiện tại và mở sẵn thư mục release/).
   - Hoặc chạy trong thư mục "HTNproX-X32-Source":
       bash scripts/build-mac.sh           (Build nhanh cho máy hiện tại)
       ALL_ARCH=1 bash scripts/build-mac.sh (Build cả Apple Silicon arm64 + Intel x64)

3. ĐÓNG GÓI FILE CÀI ĐẶT WINDOWS (.EXE 64-bit & 32-bit, Win 7/8/10/11):
   - Nhấn đúp file "TAO_FILE_EXE_WIN.bat" (hoặc chạy "HTNproX-X32-Source\\scripts\\build-win7.bat").
   - Kết quả trong "HTNproX-X32-Source\\release\\":
       • HTNproX X32-1.0.0-win7plus-x64-setup.exe (Bộ cài đặt 64-bit)
       • HTNproX X32-1.0.0-win7plus-x64-portable.exe (Chạy ngay 64-bit)
       • HTNproX X32-1.0.0-win7plus-ia32-setup.exe / portable.exe (32-bit Win 7)

4. TỰ ĐỘNG NHẬN QUYỀN MICRO, TỐI ƯU MÁY CẤU HÌNH THẤP & GIAO DIỆN ĐA MÀU:
   - Phần mềm tự động kiểm tra và cấp quyền Micro / Soundcard USB khi mở trên Windows và macOS.
   - Máy cấu hình thấp (≤ 4 nhân CPU hoặc ≤ 4GB RAM) tự động kích hoạt chế độ ECO CPU (có thể bật/tắt nút ECO ON / 60FPS trên thanh trên cùng).
   - Mở khóa sẵn 100% tính năng chuyên nghiệp (không cần key), hỗ trợ hơn 10 chủ đề màu toàn bộ phần mềm + chọn màu tùy chỉnh.
`;

const pyScript = `
import os, zipfile

root = ${JSON.stringify(rootDir)}
zip_path = ${JSON.stringify(zipPath)}
offline_html_path = ${JSON.stringify(offlineHtmlPath)}
mac_launcher = ${JSON.stringify(macLauncher)}
win_launcher = ${JSON.stringify(winLauncher)}
mac_dmg_builder = ${JSON.stringify(macDmgBuilder)}
win_exe_builder = ${JSON.stringify(winExeBuilder)}
guide_txt = ${JSON.stringify(guideTxt)}

include_dirs = ['src', 'server', 'electron', 'build', '.github', 'scripts']
include_files = [
    'README.md',
    'package.json',
    'server.ts',
    'vite.config.ts',
    'tsconfig.json',
    'index.html',
    'electron-builder.yml',
    'electron-builder.win.yml',
    'electron-builder.mac.yml',
    'BUILD_WIN_EXE.bat',
    'BUILD_MAC_DMG.command',
    'metadata.json',
    '.gitignore',
    '.env.example',
    os.path.join('public', 'assets', 'aistudio', 'htnpro_logo_text_cutout_45f3f0f1.png'),
]

with zipfile.ZipFile(zip_path, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    zf.write(offline_html_path, 'HTNproX_X32_32CH_Offline.html')
    logo_src = os.path.join(root, 'public', 'assets', 'aistudio', 'htnpro_logo_text_cutout_45f3f0f1.png')
    if os.path.isfile(logo_src):
        zf.write(logo_src, os.path.join('assets', 'aistudio', 'htnpro_logo_text_cutout_45f3f0f1.png'))

    info_cmd = zipfile.ZipInfo('MO_APP_MAC_OFFLINE.command')
    info_cmd.external_attr = (0o755 << 16)
    zf.writestr(info_cmd, mac_launcher.encode('utf-8'))

    zf.writestr('MO_APP_WIN_OFFLINE.bat', win_launcher.encode('utf-8'))

    info_dmg = zipfile.ZipInfo('TAO_FILE_DMG_MAC.command')
    info_dmg.external_attr = (0o755 << 16)
    zf.writestr(info_dmg, mac_dmg_builder.encode('utf-8'))

    zf.writestr('TAO_FILE_EXE_WIN.bat', win_exe_builder.encode('utf-8'))
    zf.writestr('HUONG_DAN.txt', guide_txt.encode('utf-8'))

    for f in include_files:
        p = os.path.join(root, f)
        if os.path.isfile(p):
            zf.write(p, os.path.join('HTNproX-X32-Source', f))

    for d in include_dirs:
        base = os.path.join(root, d)
        if not os.path.isdir(base):
            continue
        for cur_root, _dirs, files in os.walk(base):
            for fname in sorted(files):
                if fname == 'jekyll-docker.yml':
                    continue
                full = os.path.join(cur_root, fname)
                rel = os.path.relpath(full, root)
                zi = zipfile.ZipInfo.from_file(full, os.path.join('HTNproX-X32-Source', rel))
                if fname.endswith('.sh') or fname.endswith('.command'):
                    zi.external_attr = (0o755 << 16)
                with open(full, 'rb') as fp:
                    zf.writestr(zi, fp.read(), compress_type=zipfile.ZIP_DEFLATED)

print('Created ZIP:', zip_path, round(os.path.getsize(zip_path) / 1024, 1), 'KB')
`;

execFileSync('python3', ['-c', pyScript], { stdio: 'inherit', cwd: rootDir });
