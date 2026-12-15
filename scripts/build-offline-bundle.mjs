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

// 2. Bundle React/TypeScript into a standalone IIFE JS bundle (works on file:// without CORS)
const tmpJs = '/tmp/htnprox_offline_iife.js';
execSync(
  `./node_modules/.bin/esbuild src/main.tsx --bundle --format=iife --minify --jsx=automatic --platform=browser --target=es2022 --loader:.css=empty --define:process.env.NODE_ENV='"production"' --outfile=${tmpJs}`,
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

// 3. Assemble ZIP archive (Offline HTML + macOS double-click launcher + full Mac/GitHub source)
const zipPath = path.join(outDir, 'HTNproX-X32-Offline.zip');
const macLauncher = `#!/bin/bash
DIR="$(cd "$(dirname "$0")" && pwd)"
open "$DIR/HTNproX_X32_32CH_Offline.html"
`;

const guideTxt = `HTNproX X32 Vintage Console 32CH — Gói Phần Mềm Offline & Build macOS
======================================================================

1. CHẠY OFFLINE NGAY (KHÔNG CẦN MẠNG / KHÔNG CẦN CÀI ĐẶT):
   - Cách 1: Nhấn đúp mở file "HTNproX_X32_32CH_Offline.html" bằng Chrome, Safari hoặc Edge.
   - Cách 2 (macOS): Nhấn đúp file "MO_APP_MAC_OFFLINE.command".

2. BUILD FILE CÀI ĐẶT macOS (.DMG / .APP) TRỰC TIẾP TRÊN MAC:
   - Mở Terminal tại thư mục "HTNproX-X32-Source"
   - Chạy:
     npm install
     npm install --no-save electron electron-builder
     CSC_IDENTITY_AUTO_DISCOVERY=false npm run build:mac
   - File .dmg và .zip sẽ xuất hiện trong thư mục "release/".

3. ĐỒNG BỘ LÊN GITHUB ĐỂ TỰ ĐỘNG BUILD MACOS:
   - Thư mục "HTNproX-X32-Source" đã có sẵn ".github/workflows/build-mac.yml".
   - Khi push lên GitHub, vào tab Actions để tải file .dmg / .zip tự động build cho Mac M1-M4 (arm64) và Intel (x64).
`;

const pyScript = `
import os, zipfile

root = ${JSON.stringify(rootDir)}
zip_path = ${JSON.stringify(zipPath)}
offline_html_path = ${JSON.stringify(offlineHtmlPath)}
mac_launcher = ${JSON.stringify(macLauncher)}
guide_txt = ${JSON.stringify(guideTxt)}

include_dirs = ['src', 'electron', 'build', '.github', 'scripts']
include_files = [
    'package.json',
    'vite.config.ts',
    'tsconfig.json',
    'index.html',
    'electron-builder.yml',
    'metadata.json',
    '.gitignore',
    '.env.example',
]

with zipfile.ZipFile(zip_path, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    zf.write(offline_html_path, 'HTNproX_X32_32CH_Offline.html')

    info_cmd = zipfile.ZipInfo('MO_APP_MAC_OFFLINE.command')
    info_cmd.external_attr = (0o755 << 16)
    zf.writestr(info_cmd, mac_launcher.encode('utf-8'))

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
                zf.write(full, os.path.join('HTNproX-X32-Source', rel))

print('Created ZIP:', zip_path, round(os.path.getsize(zip_path) / 1024, 1), 'KB')
`;

execFileSync('python3', ['-c', pyScript], { stdio: 'inherit', cwd: rootDir });
