#!/bin/bash
set -e

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if [ -d "$HOME/.nvm/versions/node" ]; then
  LATEST_NVM="$(ls -d "$HOME/.nvm/versions/node/"* 2>/dev/null | sort -V | tail -n 1)"
  if [ -n "$LATEST_NVM" ] && [ -d "$LATEST_NVM/bin" ]; then
    export PATH="$LATEST_NVM/bin:$PATH"
  fi
fi

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT_DIR"

echo "============================================================"
echo " HTNproX X32 - BUILD RIENG FILE .DMG CHO macOS"
echo " Cau hinh: electron-builder.mac.yml"
echo " Dau ra:   release-mac/ (.dmg & .zip)"
echo "============================================================"

if ! command -v node >/dev/null 2>&1; then
  echo "[LOI] May Mac chua cai Node.js! Cai bang: brew install node"
  echo "      Hoac tai Node.js LTS tai: https://nodejs.org"
  exit 1
fi

if [ -f package-lock.json ]; then
  npm ci --legacy-peer-deps || npm install --legacy-peer-deps
else
  npm install --legacy-peer-deps
fi

node scripts/ensure-build-assets.mjs

if [ "$#" -gt 0 ]; then
  node scripts/build-desktop.mjs --mac "$@"
elif [ "${ALL_ARCH:-0}" = "1" ]; then
  node scripts/build-desktop.mjs --mac
else
  echo "[INFO] Dang build nhanh cho chip may hien tai ($(uname -m))."
  echo "       Muon build ca arm64 + x64, chay: ALL_ARCH=1 bash BUILD_MAC_DMG.command"
  node scripts/build-desktop.mjs --mac --current-arch
fi

xattr -cr release-mac/*.dmg release-mac/*.zip release-mac/mac*/*.app 2>/dev/null || true

echo ""
echo "[THANH CONG] File cai dat macOS (.dmg & .zip) nam trong: $ROOT_DIR/release-mac/"
ls -lh release-mac/*.dmg release-mac/*.zip 2>/dev/null || true

if command -v open >/dev/null 2>&1; then
  open "$ROOT_DIR/release-mac" 2>/dev/null || true
fi
