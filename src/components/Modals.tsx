import React, { useEffect, useState } from 'react';
import {
  HwConnectionState,
  LicenseState,
  MixerChannel,
  ScannedAudioDevice,
} from '../types/mixer';
import {
  computeMachineFingerprint,
  generateSerialFromDevice,
  normalizeSerialInput,
} from '../utils/dspMath';

export type ActiveModalType = 'hw' | 'mac' | 'license' | null;

interface ConsoleModalsProps {
  activeModal: ActiveModalType;
  onClose: () => void;
  hwState: HwConnectionState;
  audioDevices: ScannedAudioDevice[];
  selectedAudioDeviceId: string;
  selectedChannel: MixerChannel;
  onScanUsbDevices: () => void;
  onSelectAudioDevice: (id: string) => void;
  onUpdateHwState: (patch: Partial<HwConnectionState>) => void;
  onToggleLan: () => void;
  onToggleWifi: () => void;
  onDownloadOscBridge: () => void;
  onDownloadMacCommand: () => void;
  onDownloadOfflineHtml: () => void;
  licenseState: LicenseState;
  onActivateLicense: (serial: string, code: string) => { ok: boolean; msg: string };
  onDeactivateLicense?: () => void;
}

export const ConsoleModals: React.FC<ConsoleModalsProps> = ({
  activeModal,
  onClose,
  hwState,
  audioDevices,
  selectedAudioDeviceId,
  selectedChannel,
  onScanUsbDevices,
  onSelectAudioDevice,
  onUpdateHwState,
  onToggleLan,
  onToggleWifi,
  onDownloadOscBridge,
  onDownloadMacCommand,
  onDownloadOfflineHtml,
  licenseState,
  onActivateLicense,
  onDeactivateLicense,
}) => {
  const [hwTab, setHwTab] = useState<'usb' | 'lan' | 'wifi' | 'mon'>('usb');
  const [serialInput, setSerialInput] = useState(licenseState.serial || generateSerialFromDevice());
  const [codeInput, setCodeInput] = useState(licenseState.activationCode || '');
  const [licMsg, setLicMsg] = useState<string | null>(null);
  const fp = computeMachineFingerprint();

  useEffect(() => {
    if (activeModal === 'license') {
      setSerialInput(licenseState.serial || generateSerialFromDevice());
      setCodeInput(licenseState.activationCode || '');
      setLicMsg(null);
    }
  }, [activeModal, licenseState.serial, licenseState.activationCode]);

  if (!activeModal) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3"
    >
      {activeModal === 'hw' && (
        <div className="w-full max-w-2xl mixer-module p-4 flex flex-col gap-3 max-h-[90vh] overflow-y-auto">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <div>
              <h2 className="text-sm font-extrabold text-amber-300">
                Hardware I/O Manager • USB / MIDI / LAN OSC / Wi-Fi
              </h2>
              <p className="text-[11px] text-slate-400">
                Quét Soundcard USB, bộ điều khiển MIDI &amp; đồng bộ hóa mixer X32/XR12 qua mạng LAN/Wi-Fi.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng I/O Manager"
              className="hw-btn px-2.5 py-1 rounded text-xs font-bold"
            >
              ✕ Đóng
            </button>
          </div>

          <div className="flex gap-1.5">
            {(
              [
                ['usb', 'USB & MIDI'],
                ['lan', 'LAN OSC'],
                ['wifi', 'Wi-Fi OSC'],
                ['mon', 'Telemetry Monitor'],
              ] as const
            ).map(([t, label]) => (
              <button
                key={t}
                type="button"
                onClick={() => setHwTab(t)}
                aria-pressed={hwTab === t}
                className={`hw-btn px-2.5 py-1 rounded text-[11px] font-bold ${hwTab === t ? 'active-blue' : ''}`}
              >
                {label}
              </button>
            ))}
          </div>

          {hwTab === 'usb' && (
            <div className="flex flex-col gap-2 text-xs">
              <div className="flex items-center justify-between bg-[#080c14] border border-slate-800 rounded p-2.5">
                <div>
                  <div className="font-bold text-white">Thiết bị Audio Đầu vào ({selectedChannel.code})</div>
                  <div className="text-[11px] text-slate-400">
                    Tìm thấy {audioDevices.length} thiết bị audio / loopback
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onScanUsbDevices}
                  className="hw-btn px-3 py-1 rounded text-xs font-extrabold active-green"
                >
                  🔍 Quét Thiết bị
                </button>
              </div>
              <select
                aria-label="Audio Device List"
                value={selectedAudioDeviceId}
                onChange={(e) => onSelectAudioDevice(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono-tech text-sky-300"
              >
                <option value="">-- Chọn Soundcard / Micro / Loopback --</option>
                {audioDevices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    [{d.driverKind}] {d.shortLabel}
                  </option>
                ))}
              </select>
              <div className="bg-[#080c14] border border-slate-800 rounded p-2.5 flex items-center justify-between">
                <span>MIDI Learn Fader/Mute:</span>
                <button
                  type="button"
                  onClick={() => onUpdateHwState({ midiLearnActive: !hwState.midiLearnActive })}
                  className={`hw-btn px-2.5 py-1 rounded text-xs font-bold ${hwState.midiLearnActive ? 'active-yellow' : ''}`}
                >
                  {hwState.midiLearnActive ? 'ĐANG HỌC MIDI...' : 'Bật MIDI Learn'}
                </button>
              </div>
            </div>
          )}

          {hwTab === 'lan' && (
            <div className="flex flex-col gap-2 text-xs bg-[#080c14] border border-slate-800 rounded p-3">
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-slate-400">Địa chỉ IP Mixer (OSC):</span>
                  <input
                    type="text"
                    value={hwState.lanIp}
                    onChange={(e) => onUpdateHwState({ lanIp: e.target.value })}
                    className="bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono-tech text-white"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-slate-400">Cổng OSC UDP:</span>
                  <input
                    type="number"
                    value={hwState.lanPort}
                    onChange={(e) => onUpdateHwState({ lanPort: Number(e.target.value) || 10023 })}
                    className="bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono-tech text-white"
                  />
                </label>
              </div>
              <div className="flex items-center justify-between mt-1">
                <button
                  type="button"
                  onClick={onDownloadOscBridge}
                  className="hw-btn px-2.5 py-1 rounded text-xs font-bold text-amber-300"
                >
                  ⬇ Tải osc_bridge.js (Node.js)
                </button>
                <button
                  type="button"
                  onClick={onToggleLan}
                  className={`hw-btn px-3 py-1 rounded text-xs font-extrabold ${hwState.lanConnected ? 'active-green' : 'active-blue'}`}
                >
                  {hwState.lanConnected ? 'Ngắt LAN OSC' : 'Kết nối LAN OSC'}
                </button>
              </div>
            </div>
          )}

          {hwTab === 'wifi' && (
            <div className="flex flex-col gap-2 text-xs bg-[#080c14] border border-slate-800 rounded p-3">
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-slate-400">Wi-Fi SSID:</span>
                  <input
                    type="text"
                    value={hwState.wifiSsid}
                    onChange={(e) => onUpdateHwState({ wifiSsid: e.target.value })}
                    className="bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono-tech text-white"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-slate-400">WS Bridge Host:</span>
                  <input
                    type="text"
                    value={hwState.wifiHost}
                    onChange={(e) => onUpdateHwState({ wifiHost: e.target.value })}
                    className="bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono-tech text-white"
                  />
                </label>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onToggleWifi}
                  className={`hw-btn px-3 py-1 rounded text-xs font-extrabold ${hwState.wifiConnected ? 'active-green' : 'active-blue'}`}
                >
                  {hwState.wifiConnected ? 'Ngắt Wi-Fi OSC' : 'Kết nối Wi-Fi OSC'}
                </button>
              </div>
            </div>
          )}

          {hwTab === 'mon' && (
            <div className="bg-[#04060a] border border-slate-800 rounded p-2.5 max-h-48 overflow-y-auto font-mono-tech text-[11px] space-y-1">
              {hwState.packetLogs.length === 0 ? (
                <div className="text-slate-500">Chưa có sự kiện I/O nào.</div>
              ) : (
                hwState.packetLogs.map((p) => (
                  <div key={p.id} className="text-slate-300">
                    <span className="text-slate-500">{p.ts}</span> [{p.transport}] {p.dir}: {p.msg}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {activeModal === 'mac' && (
        <div className="w-full max-w-lg mixer-module p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <h2 className="text-sm font-extrabold text-amber-300">
              🍎 Build macOS .APP Launcher &amp; Offline Snapshot
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng Build Mac"
              className="hw-btn px-2.5 py-1 rounded text-xs font-bold"
            >
              ✕ Đóng
            </button>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            Xuất file script <span className="font-mono-tech text-sky-300">HTNproX_MacApp_Builder.command</span> để đóng gói bàn mixer thành ứng dụng độc lập trên macOS Dock, hoặc xuất bản sao lưu Offline HTML.
          </p>
          <div className="flex flex-wrap gap-2 justify-end">
            <button
              type="button"
              onClick={onDownloadOfflineHtml}
              className="hw-btn px-3 py-1.5 rounded text-xs font-bold text-sky-300"
            >
              ⬇ Tải HTML Gốc
            </button>
            <button
              type="button"
              onClick={onDownloadMacCommand}
              className="hw-btn px-3 py-1.5 rounded text-xs font-extrabold active-green"
            >
              🍎 Tải Mac .command Builder
            </button>
          </div>
        </div>
      )}

      {activeModal === 'license' && (
        <div className="w-full max-w-md mixer-module p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <h2 className="text-sm font-extrabold text-emerald-300">
              🔑 Kích Hoạt Key Offline • EQ/RTA, Effects &amp; Auto FBE
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng License"
              className="hw-btn px-2.5 py-1 rounded text-xs font-bold"
            >
              ✕ Đóng
            </button>
          </div>

          <div className="bg-[#080c14] border border-slate-800 rounded p-2.5 text-xs space-y-1.5">
            <div className="flex justify-between">
              <span className="text-slate-400">Trạng thái:</span>
              <span className={licenseState.activated ? 'text-emerald-400 font-bold' : 'text-amber-300 font-bold'}>
                {licenseState.activated ? '🔓 ĐÃ MỞ KHÓA FULL DSP' : '🔒 ĐANG KHÓA EQ/RTA • EFFECTS • AUTO FBE'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Device Fingerprint:</span>
              <span className="font-mono-tech text-sky-300">{fp}</span>
            </div>
          </div>

          <label className="flex flex-col gap-1 text-xs">
            <span className="text-slate-300 font-bold">Serial Thiết Bị:</span>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={serialInput}
                onChange={(e) => setSerialInput(e.target.value)}
                aria-label="Serial Thiết Bị"
                className="flex-1 bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono-tech text-white"
              />
              <button
                type="button"
                onClick={() => {
                  const s = normalizeSerialInput(serialInput) || generateSerialFromDevice();
                  setSerialInput(s);
                  if (navigator.clipboard?.writeText) {
                    void navigator.clipboard.writeText(s);
                  }
                  setLicMsg(`Đã sao chép Serial ${s}. Nhập mã kích hoạt tương ứng bên dưới.`);
                }}
                className="hw-btn px-2.5 py-1 rounded text-xs font-extrabold text-sky-300"
              >
                📋 Copy Serial
              </button>
            </div>
          </label>

          <label className="flex flex-col gap-1 text-xs">
            <span className="text-slate-300 font-bold">Mã Kích Hoạt Offline (Activation Key):</span>
            <input
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              placeholder="HTN12-2026-XXXX-XXXX"
              aria-label="Mã Kích Hoạt Offline"
              className="bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono-tech text-emerald-300 uppercase"
            />
          </label>

          <p className="text-[11px] text-slate-400 leading-relaxed">
            Nhập đúng mã kích hoạt Offline khớp với Serial thiết bị để mở khóa vĩnh viễn EQ/RTA 31-Band, Effects FX1–FX4, Xtec EQ1 và Auto FBE trên máy này.
          </p>

          {licMsg && (
            <div
              role="status"
              className={`text-xs font-bold rounded px-2.5 py-1.5 border ${
                licMsg.includes('thành công')
                  ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/40'
                  : 'text-amber-300 bg-amber-500/10 border-amber-500/30'
              }`}
            >
              {licMsg}
            </div>
          )}

          <div className="flex flex-wrap justify-between gap-2">
            {licenseState.activated && onDeactivateLicense ? (
              <button
                type="button"
                onClick={() => {
                  onDeactivateLicense();
                  setCodeInput('');
                  setLicMsg('Đã khóa lại EQ/RTA, Effects & Auto FBE trên thiết bị này.');
                }}
                className="hw-btn px-3 py-1.5 rounded text-xs font-bold text-rose-300"
              >
                🔒 Khóa lại Key
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={() => {
                const res = onActivateLicense(serialInput, codeInput);
                setLicMsg(res.msg);
              }}
              className="hw-btn px-4 py-1.5 rounded text-xs font-extrabold active-green"
            >
              Xác thực &amp; Kích hoạt
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
