#!/bin/bash
set -e

# Ensure Homebrew / Intel / nvm Node paths are loaded when double-clicked from macOS Finder
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if [ -d "$HOME/.nvm/versions/node" ]; then
  LATEST_NVM="$(ls -d "$HOME/.nvm/versions/node/"* 2>/dev/null | sort -V | tail -n 1)"
  if [ -n "$LATEST_NVM" ] && [ -d "$LATEST_NVM/bin" ]; then
    export PATH="$LATEST_NVM/bin:$PATH"
  fi
fi

echo "============================================================"
echo " HTNproX X32 - Build File Cai Dat .DMG & .APP cho macOS"
echo " (Electron 22.3.27 LTS - Ho tro macOS 10.13 -> 15+)"
echo "============================================================"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$ROOT_DIR"

if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "[LOI] May Mac chua cai Node.js!"
  echo "  - Cach nhanh: brew install node (neu da co Homebrew)"
  echo "  - Hoac tai bo cai dat LTS tai: https://nodejs.org"
  echo ""
  exit 1
fi

echo "[0/3] Node $(node -v) • Arch: $(uname -m)"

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
  echo "[INFO] Dang dong goi nhanh cho kien truc may hien tai ($(uname -m))."
  echo "       (Muon build ca arm64 + x64, chay: ALL_ARCH=1 bash scripts/build-mac.sh)"
  node scripts/build-desktop.mjs --mac --current-arch
fi

# Strip quarantine attributes on generated macOS bundles so local launch is smooth
xattr -cr release-mac/*.dmg release-mac/*.zip release-mac/mac*/*.app 2>/dev/null || true

echo ""
echo "[THANH CONG] Cac file cai dat macOS (.dmg & .zip) da duoc tao trong thu muc:"
ls -lh release-mac/*.dmg release-mac/*.zip 2>/dev/null || true
echo "Thu muc: $ROOT_DIR/release-mac/"

if command -v open >/dev/null 2>&1; then
  open "$ROOT_DIR/release-mac" 2>/dev/null || true
fi
