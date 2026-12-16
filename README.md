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

## Build Desktop App (Windows 7+ & macOS) & Offline Bundle
> **Lưu ý tương thích Windows 7 / 8 / 8.1 / 10 / 11:** Bản build Desktop sử dụng **Electron 22.3.27** (Chromium 108) kèm biên dịch CSS/JS chuẩn Chrome 108, hỗ trợ cả **64-bit (`x64`)** và **32-bit (`ia32`)**.

```bash
npm install
npm test
npm run lint

# Tạo gói chạy Offline HTML + ZIP
npm run build:offline

# Đóng gói cho Windows 7 trở lên (.exe Setup & Portable cho x64 + ia32)
npm install --no-save electron@22.3.27 electron-builder@24.13.3
CSC_IDENTITY_AUTO_DISCOVERY=false npm run build:win
# Hoặc chạy trực tiếp trên Windows: scripts\build-win7.bat

# Đóng gói cho macOS (.dmg & .zip cho arm64 + x64)
CSC_IDENTITY_AUTO_DISCOVERY=false npm run build:mac
```

## Tự động Build trên GitHub Actions
Workflow `.github/workflows/build-mac.yml` tự động chạy kiểm thử (`npm test`, `npm run lint`) và đóng gói:
- **Windows 7 / 8 / 8.1 / 10 / 11** (`x64` 64-bit & `ia32` 32-bit): Setup `.exe` & Portable `.exe` (`Electron 22.3.27`)
- **macOS** (`arm64` + `x64`): `.dmg` & `.zip`
- **Offline Bundle**: `HTNproX-X32-Offline.zip`
- Tự động tạo **GitHub Release** khi push tag dạng `v*` (ví dụ `git tag v1.0.0 && git push origin v1.0.0`).
