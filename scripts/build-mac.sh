#!/bin/bash
set -e

echo "============================================================"
echo " HTNproX X32 - Build File Cai Dat .DMG & .ZIP cho macOS"
echo " (Electron 22.3.27 LTS - Ho tro Apple Silicon arm64 + Intel x64)"
echo "============================================================"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$ROOT_DIR"

if ! command -v node >/dev/null 2>&1; then
  echo "[LOI] Khong tim thay Node.js! Hay cai Node.js >= 18 tu https://nodejs.org"
  exit 1
fi

if [ -f package-lock.json ]; then
  npm ci --legacy-peer-deps || npm install --legacy-peer-deps
else
  npm install --legacy-peer-deps
fi

node scripts/ensure-build-assets.mjs
node scripts/build-desktop.mjs --mac "$@"

echo ""
echo "[THANH CONG] Cac file cai dat macOS (.dmg & .zip) da duoc tao trong thu muc:"
ls -lh release/*.dmg release/*.zip 2>/dev/null || true
echo "Thu muc: $ROOT_DIR/release/"
