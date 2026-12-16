# HTNproX X32 Vintage Console 32CH

Phần mềm bàn mixer kỹ thuật số Web Audio DSP & Desktop App (Electron tương thích **Windows 7 SP1 trở lên** và **macOS**) với 32 kênh Input, DCA/GRP/FX/Matrix, 31-Band Room EQ/RTA, XR12 Effects Rack + Dual Xtec EQ1 và Auto FBE chống hú thời gian thực.

## Tính năng chính
- **Màn hình HOME Full-Width**: Room EQ / Real-Time RTA (dual trace cyan + amber, Target Curves, P1–P5), `PANEL 2: 4-BAND INPUT CHANNEL EQ` và `PANEL 3: 15-BAND MASTER MATRIX EQ` mở rộng toàn màn hình LCD.
- **Kích hoạt Key Offline (Pro DSP)**: Khóa an toàn cho 3 phân hệ **EQ/RTA**, **EFFECTS** và **AUTO FBE** — yêu cầu nhập Activation Key khớp Serial thiết bị để mở khóa DSP & giao diện điều khiển.
- **Kết nối phần cứng**: Quét Soundcard USB / Loopback / ASIO, Multi-Output Bus Routing, Web MIDI Learn, và UDP OSC Bridge (bi-directional trong Electron).

## Tạo Key Kích Hoạt Offline (Dành cho Quản trị / Kỹ thuật)
```bash
node scripts/keygen-offline.mjs HTNPRO-2026-XXXX
```

## Build Desktop App (Windows 7+ .EXE & macOS .DMG) & Offline Bundle
> **Lưu ý tương thích:** Bản build Desktop sử dụng **Electron 22.3.27** (Chromium 108) kèm bộ icon gốc trong `build/` (`icon.ico`, `icon.icns`, `icon.png`, `entitlements.mac.plist`), hỗ trợ:
> - **Windows 7 / 8 / 8.1 / 10 / 11** (`x64` 64-bit & `ia32` 32-bit): Setup `.exe` & Portable `.exe`
> - **macOS 10.13+** (`arm64` Apple Silicon & `x64` Intel): `.dmg` & `.zip`

```bash
npm install --legacy-peer-deps
npm test
npm run lint

# Tạo gói chạy Offline HTML + ZIP (kèm sẵn script build Win/Mac)
npm run build:offline

# Đóng gói file .EXE cho Windows 7 trở lên (Setup & Portable cho x64 + ia32)
npm run build:win
# Hoặc chạy trực tiếp trên Windows: scripts\build-win7.bat

# Đóng gói file .DMG & .ZIP cho macOS (arm64 + x64)
npm run build:mac
# Hoặc chỉ build kiến trúc máy Mac hiện tại: npm run build:mac:local
# Hoặc chạy script trên macOS: bash scripts/build-mac.sh
```

## Tự động Build trên GitHub Actions
Workflow `.github/workflows/build-mac.yml` tự động chạy kiểm thử (`npm test`, `npm run lint`) và đóng gói:
- **Windows 7 / 8 / 8.1 / 10 / 11** (`x64` 64-bit & `ia32` 32-bit): Setup `.exe` & Portable `.exe` (`Electron 22.3.27`)
- **macOS** (`arm64` + `x64`): `.dmg` & `.zip`
- **Offline Bundle**: `HTNproX-X32-Offline.zip`
- Tự động tạo **GitHub Release** khi push tag dạng `v*` (ví dụ `git tag v1.0.0 && git push origin v1.0.0`).
