# HTNproX X32 Vintage Console 32CH

Phần mềm bàn mixer kỹ thuật số Web Audio DSP & Desktop App (Electron cho macOS & Windows) với 32 kênh Input, DCA/GRP/FX/Matrix, 31-Band Room EQ/RTA, XR12 Effects Rack + Dual Xtec EQ1 và Auto FBE chống hú thời gian thực.

## Tính năng chính
- **Màn hình HOME Full-Width**: Room EQ / Real-Time RTA (dual trace cyan + amber, Target Curves, P1–P5), `PANEL 2: 4-BAND INPUT CHANNEL EQ` và `PANEL 3: 15-BAND MASTER MATRIX EQ` mở rộng toàn màn hình LCD.
- **Kích hoạt Key Offline (Pro DSP)**: Khóa an toàn cho 3 phân hệ **EQ/RTA**, **EFFECTS** và **AUTO FBE** — yêu cầu nhập Activation Key khớp Serial thiết bị để mở khóa DSP & giao diện điều khiển.
- **Kết nối phần cứng**: Quét Soundcard USB / Loopback / ASIO, Multi-Output Bus Routing, Web MIDI Learn, và UDP OSC Bridge (bi-directional trong Electron).

## Tạo Key Kích Hoạt Offline (Dành cho Quản trị / Kỹ thuật)
```bash
node scripts/keygen-offline.mjs HTNPRO-2026-XXXX
```

## Build Desktop App & Offline Bundle
```bash
npm install
npm test
npm run lint

# Tạo gói chạy Offline HTML + ZIP
npm run build:offline

# Đóng gói Electron macOS (.dmg / .zip) hoặc Windows (.exe)
npm install --no-save electron electron-builder
CSC_IDENTITY_AUTO_DISCOVERY=false npm run build:mac
CSC_IDENTITY_AUTO_DISCOVERY=false npm run build:win
```

## Tự động Build trên GitHub Actions
Workflow `.github/workflows/build-mac.yml` tự động chạy kiểm thử (`npm test`, `npm run lint`) và đóng gói:
- **macOS** (`arm64` + `x64`): `.dmg` & `.zip`
- **Windows** (`x64`): Setup `.exe` & Portable `.exe`
- **Offline Bundle**: `HTNproX-X32-Offline.zip`
- Tự động tạo **GitHub Release** khi push tag dạng `v*` (ví dụ `git tag v1.0.0 && git push origin v1.0.0`).
