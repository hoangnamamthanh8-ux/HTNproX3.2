#!/usr/bin/env node
/**
 * Cross-platform Electron Desktop Builder for HTNproX X32 Console
 * Usage:
 *   node scripts/build-desktop.mjs --win   (Builds Win 7+ x64 & ia32 Setup .exe + Portable .exe)
 *   node scripts/build-desktop.mjs --mac   (Builds macOS arm64 & x64 .dmg + .zip)
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { ensureBuildAssets } from './ensure-build-assets.mjs';

const args = new Set(process.argv.slice(2));
const isWinTarget = args.has('--win');
const isMacTarget = args.has('--mac');
const currentArchOnly = args.has('--current-arch');

if (!isWinTarget && !isMacTarget) {
  console.error('Usage: node scripts/build-desktop.mjs [--win | --mac] [--current-arch]');
  process.exit(1);
}

const rootDir = process.cwd();
ensureBuildAssets(rootDir);

const requiredAssets = [
  'build/icon.png',
  'build/icon.ico',
  'build/icon.icns',
  'build/entitlements.mac.plist',
];

for (const rel of requiredAssets) {
  const full = path.join(rootDir, rel);
  if (!fs.existsSync(full) || fs.statSync(full).size === 0) {
    console.error(`[ERROR] Missing build resource: ${rel}`);
    process.exit(1);
  }
}

const env = {
  ...process.env,
  ELECTRON_BUILD: 'true',
  CSC_IDENTITY_AUTO_DISCOVERY: process.env.CSC_IDENTITY_AUTO_DISCOVERY || 'false',
};

console.log('[1/3] Building Vite production bundle (ELECTRON_BUILD=true)...');
execSync('npm run build', { stdio: 'inherit', cwd: rootDir, env });

const hasElectron = fs.existsSync(path.join(rootDir, 'node_modules', 'electron'));
const hasBuilder = fs.existsSync(path.join(rootDir, 'node_modules', 'electron-builder'));
if (!hasElectron || !hasBuilder) {
  console.log('[2/3] Installing Electron 22.3.27 LTS & electron-builder 24.13.3 (--no-save)...');
  execSync('npm install --no-save electron@22.3.27 electron-builder@24.13.3', {
    stdio: 'inherit',
    cwd: rootDir,
    env,
  });
} else {
  console.log('[2/3] Electron & electron-builder already installed.');
}

if (isWinTarget) {
  const archFlags = currentArchOnly ? '' : '--x64 --ia32';
  console.log('[3/3] Packaging Windows 7+ Setup & Portable (.exe)...');
  execSync(`npx electron-builder --win nsis portable ${archFlags} --config electron-builder.yml`, {
    stdio: 'inherit',
    cwd: rootDir,
    env,
  });
}

if (isMacTarget) {
  if (process.platform !== 'darwin') {
    console.error('[ERROR] macOS .dmg packaging must be run on macOS (or via GitHub Actions macos-14 runner).');
    process.exit(1);
  }
  const archFlags = currentArchOnly ? '' : '--arm64 --x64';
  console.log('[3/3] Packaging macOS Universal App (.dmg & .zip)...');
  execSync(`npx electron-builder --mac dmg zip ${archFlags} --config electron-builder.yml`, {
    stdio: 'inherit',
    cwd: rootDir,
    env,
  });
}

const releaseDir = path.join(rootDir, 'release');
if (fs.existsSync(releaseDir)) {
  const outputs = fs
    .readdirSync(releaseDir)
    .filter((f) => /\.(exe|dmg|zip)$/i.test(f));
  console.log('\n[DONE] Generated desktop installers in release/:');
  for (const f of outputs) {
    const sizeMb = (fs.statSync(path.join(releaseDir, f)).size / (1024 * 1024)).toFixed(1);
    console.log(`  - release/${f} (${sizeMb} MB)`);
  }
}
