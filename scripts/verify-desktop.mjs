#!/usr/bin/env node
/**
 * Verifies all prerequisites for building Windows (.exe) and macOS (.dmg) desktop packages
 * plus the Vite Electron production build (`ELECTRON_BUILD=true`).
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { ensureBuildAssets } from './ensure-build-assets.mjs';

const rootDir = process.cwd();
ensureBuildAssets(rootDir);

const requiredFiles = [
  'build/icon.png',
  'build/icon.ico',
  'build/icon.icns',
  'build/entitlements.mac.plist',
  'electron/main.cjs',
  'electron/preload.cjs',
  'electron-builder.yml',
  'electron-builder.win.yml',
  'electron-builder.mac.yml',
  'BUILD_WIN_EXE.bat',
  'BUILD_MAC_DMG.command',
  'scripts/ensure-build-assets.mjs',
  'scripts/build-desktop.mjs',
  'scripts/mac-after-pack.cjs',
  'scripts/build-win7.bat',
  'scripts/build-mac.sh',
  '.github/workflows/build-win.yml',
  '.github/workflows/build-mac.yml',
];

let missing = 0;
for (const rel of requiredFiles) {
  const full = path.join(rootDir, rel);
  if (!fs.existsSync(full) || fs.statSync(full).size === 0) {
    console.error(`[FAIL] Missing or empty required desktop asset: ${rel}`);
    missing++;
  }
}
if (missing > 0) process.exit(1);

execSync('node --check electron/main.cjs', { stdio: 'inherit', cwd: rootDir });
execSync('node --check electron/preload.cjs', { stdio: 'inherit', cwd: rootDir });
execSync('node --check scripts/build-desktop.mjs', { stdio: 'inherit', cwd: rootDir });
execSync('node --check scripts/mac-after-pack.cjs', { stdio: 'inherit', cwd: rootDir });

execSync('npm run build', {
  stdio: 'inherit',
  cwd: rootDir,
  env: { ...process.env, ELECTRON_BUILD: 'true' },
});

const distHtml = fs.readFileSync(path.join(rootDir, 'dist', 'index.html'), 'utf8');
if (!distHtml.includes('./assets/')) {
  console.error('[FAIL] Electron dist/index.html does not use relative ./assets/ paths!');
  process.exit(1);
}

console.log('[OK] Desktop build verification passed for Windows (.exe) & macOS (.dmg).');
