#!/usr/bin/env node
/**
 * Cross-platform Electron Desktop Builder for HTNproX X32 Console
 * Usage:
 *   node scripts/build-desktop.mjs --win          (Win 7+ x64 & ia32: Setup/Portable .exe on Win/Wine, Portable .zip + unpacked .exe on Linux)
 *   node scripts/build-desktop.mjs --mac          (macOS arm64 & x64: .dmg + .zip on macOS, .app + .zip on Linux/Win)
 *   node scripts/build-desktop.mjs --win --mac    (Build both Windows and macOS targets)
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { ensureBuildAssets } from './ensure-build-assets.mjs';

const args = new Set(process.argv.slice(2));
const isWinTarget = args.has('--win');
const isMacTarget = args.has('--mac');
const currentArchOnly = args.has('--current-arch');
const wantArm64 = args.has('--arm64');
const wantX64 = args.has('--x64');
const wantIa32 = args.has('--ia32');

if (!isWinTarget && !isMacTarget) {
  console.error('Usage: node scripts/build-desktop.mjs [--win] [--mac] [--arm64] [--x64] [--ia32] [--current-arch]');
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

function hasCommand(cmd) {
  try {
    execSync(process.platform === 'win32' ? `where ${cmd}` : `command -v ${cmd}`, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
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
  console.log('[2/3] Installing Electron 22.3.27 LTS & electron-builder 24.13.3 (--no-save --legacy-peer-deps)...');
  execSync('npm install --no-save --legacy-peer-deps --no-audit --no-fund electron@22.3.27 electron-builder@24.13.3', {
    stdio: 'inherit',
    cwd: rootDir,
    env,
  });
} else {
  console.log('[2/3] Electron & electron-builder already installed.');
}

function detachStaleMacVolumes() {
  if (process.platform !== 'darwin') return;
  try {
    const vols = fs.readdirSync('/Volumes').filter((v) => v.startsWith('HTNproX'));
    for (const v of vols) {
      const mountPath = `/Volumes/${v}`;
      console.log(`[macOS] Detaching stale DMG mount: ${mountPath}`);
      try {
        execSync(`hdiutil detach "${mountPath}" -force`, { stdio: 'ignore' });
      } catch {
        // ignore if already detached
      }
    }
  } catch {
    // ignore /Volumes read errors
  }
}

function packageMacFallbackDmgAndZip(arch, version, releaseDir) {
  const macDirCandidates = [
    path.join(releaseDir, `mac-${arch}`),
    path.join(releaseDir, 'mac'),
  ];
  const appSourceDir = macDirCandidates.find((d) => fs.existsSync(path.join(d, 'HTNproX X32.app')));
  if (!appSourceDir) {
    throw new Error(`Could not locate HTNproX X32.app for ${arch} in ${releaseDir}/`);
  }

  const appPath = path.join(appSourceDir, 'HTNproX X32.app');
  try {
    execSync(`codesign --force --deep --sign - "${appPath}"`, { stdio: 'inherit' });
  } catch {
    console.warn(`[WARN] Ad-hoc codesign skipped for ${arch}`);
  }

  const dmgName = `HTNproX X32-${version}-mac-${arch}.dmg`;
  const zipName = `HTNproX X32-${version}-mac-${arch}.zip`;
  const dmgOut = path.join(releaseDir, dmgName);
  const zipOut = path.join(releaseDir, zipName);

  if (!fs.existsSync(zipOut)) {
    console.log(`[fallback] Creating ${zipName} via ditto...`);
    execSync(`ditto -c -k --sequesterRsrc --keepParent "${appPath}" "${zipOut}"`, { stdio: 'inherit' });
  }

  if (!fs.existsSync(dmgOut)) {
    const stageDir = path.join(releaseDir, `_dmg_stage_${arch}`);
    fs.rmSync(stageDir, { recursive: true, force: true });
    fs.mkdirSync(stageDir, { recursive: true });
    execSync(`ditto "${appPath}" "${path.join(stageDir, 'HTNproX X32.app')}"`, { stdio: 'inherit' });
    fs.symlinkSync('/Applications', path.join(stageDir, 'Applications'));
    console.log(`[fallback] Creating ${dmgName} via hdiutil...`);
    execSync(
      `hdiutil create -volname "HTNproX X32 ${version}" -srcfolder "${stageDir}" -ov -format UDZO "${dmgOut}"`,
      { stdio: 'inherit' },
    );
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

const winConfig = fs.existsSync(path.join(rootDir, 'electron-builder.win.yml'))
  ? 'electron-builder.win.yml'
  : 'electron-builder.yml';
const macConfig = fs.existsSync(path.join(rootDir, 'electron-builder.mac.yml'))
  ? 'electron-builder.mac.yml'
  : 'electron-builder.yml';
const winOutDir = winConfig === 'electron-builder.win.yml' ? 'release-win' : 'release';
const macOutDir = macConfig === 'electron-builder.mac.yml' ? 'release-mac' : 'release';

if (isWinTarget) {
  let winArches = ['x64', 'ia32'];
  if (currentArchOnly) {
    winArches = [process.arch === 'ia32' ? 'ia32' : 'x64'];
  } else if (wantX64 || wantIa32) {
    winArches = [
      ...(wantX64 ? ['x64'] : []),
      ...(wantIa32 ? ['ia32'] : []),
    ];
  }
  const archFlags = winArches.map((a) => `--${a}`).join(' ');
  const canRunWineOrWin = process.platform === 'win32' || hasCommand('wine') || hasCommand('wine64');

  if (canRunWineOrWin) {
    console.log(`[3/3] Packaging Windows 7+ Setup & Portable (.exe ${winArches.join(', ')}) using ${winConfig}...`);
    execSync(`npx electron-builder --win nsis portable ${archFlags} --config ${winConfig}`, {
      stdio: 'inherit',
      cwd: rootDir,
      env,
    });
  } else {
    console.log(
      `[3/3] Wine is not installed on ${process.platform}; packaging Windows Portable (.zip + unpacked .exe for ${winArches.join(', ')})...`,
    );
    console.log('      (Run BUILD_WIN_EXE.bat on Windows or trigger GitHub Actions "Build Windows EXE (Separate)" for Setup .exe)');
    execSync(
      `npx electron-builder --win zip ${archFlags} -c.win.signAndEditExecutable=false --config ${winConfig}`,
      {
        stdio: 'inherit',
        cwd: rootDir,
        env,
      },
    );
  }
}

if (isMacTarget) {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const version = pkg.version || '1.0.0';
  let targetArches = ['arm64', 'x64'];
  if (currentArchOnly) {
    targetArches = [process.arch === 'arm64' ? 'arm64' : 'x64'];
  } else if (wantArm64 || wantX64) {
    targetArches = [
      ...(wantArm64 ? ['arm64'] : []),
      ...(wantX64 ? ['x64'] : []),
    ];
  }

  if (process.platform !== 'darwin') {
    console.log(
      `[3/3] Non-macOS host (${process.platform}); packaging macOS App bundles (.app + .zip for ${targetArches.join(', ')}) using ${macConfig}...`,
    );
    console.log('      (Run BUILD_MAC_DMG.command on macOS or trigger GitHub Actions "Build macOS DMG (Separate)" for .dmg)');
    const macArchFlags = targetArches.map((a) => `--${a}`).join(' ');
    execSync(`npx electron-builder --mac zip ${macArchFlags} --config ${macConfig}`, {
      stdio: 'inherit',
      cwd: rootDir,
      env,
    });
  } else {
    const macReleaseDir = path.join(rootDir, macOutDir);
    for (const arch of targetArches) {
      detachStaleMacVolumes();
      console.log(`[3/3] Packaging macOS (${arch}) App (.dmg & .zip) using ${macConfig}...`);
      try {
        execSync(`npx electron-builder --mac dmg zip --${arch} --config ${macConfig}`, {
          stdio: 'inherit',
          cwd: rootDir,
          env,
        });
      } catch {
        console.warn(`[WARN] electron-builder DMG failed for ${arch}, attempting native --dir + hdiutil fallback...`);
        detachStaleMacVolumes();
        const macDirCandidates = [
          path.join(macReleaseDir, `mac-${arch}`, 'HTNproX X32.app'),
          path.join(macReleaseDir, 'mac', 'HTNproX X32.app'),
        ];
        if (!macDirCandidates.some((p) => fs.existsSync(p))) {
          execSync(`npx electron-builder --mac dir --${arch} --config ${macConfig}`, {
            stdio: 'inherit',
            cwd: rootDir,
            env,
          });
        }
        packageMacFallbackDmgAndZip(arch, version, macReleaseDir);
      }
      detachStaleMacVolumes();
    }
  }
}

const dirsToPrint = new Set();
if (isWinTarget) dirsToPrint.add(winOutDir);
if (isMacTarget) dirsToPrint.add(macOutDir);
for (const dirName of dirsToPrint) {
  const fullOutDir = path.join(rootDir, dirName);
  if (fs.existsSync(fullOutDir)) {
    const outputs = fs
      .readdirSync(fullOutDir)
      .filter((f) => /\.(exe|dmg|zip)$/i.test(f) && !f.endsWith('.blockmap'));
    console.log(`\n[DONE] Generated desktop installers/packages in ${dirName}/:`);
    for (const f of outputs) {
      const sizeMb = (fs.statSync(path.join(fullOutDir, f)).size / (1024 * 1024)).toFixed(1);
      console.log(`  - ${dirName}/${f} (${sizeMb} MB)`);
    }
  }
}
