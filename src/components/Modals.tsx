import React, { useEffect, useState } from 'react';
import {
  AudioBufferSize,
  AudioTelemetrySnapshot,
  HwConnectionState,
  LicenseState,
  MixerChannel,
  ScannedAudioDevice,
  WinAudioProfile,
  WinSoundcardMode,
} from '../types/mixer';
import { AUDIO_BUFFER_OPTIONS } from '../utils/hardwareProfiles';
import { APP_LOGO_URL } from '../data/consolePresets';
import {
  computeMachineFingerprint,
  generateSerialFromDevice,
  normalizeSerialInput,
} from '../utils/dspMath';

export type ActiveModalType = 'hw' | 'mac' | 'license' | 'shortcuts' | 'about' | null;

interface ConsoleModalsProps {
  activeModal: ActiveModalType;
  onClose: () => void;
  hwState: HwConnectionState;
  audioDevices: ScannedAudioDevice[];
  selectedAudioDeviceId: string;
  selectedChannel: MixerChannel;
  winAudioProfile: WinAudioProfile;
  audioBufferSamples?: AudioBufferSize;
  customLatencyMs?: number | null;
  winSplitMode: WinSoundcardMode;
  autoHotplug: boolean;
  audioBusy?: boolean;
  audioTelemetry: AudioTelemetrySnapshot;
  onChangeWinAudioProfile: (profile: WinAudioProfile) => void;
  onChangeAudioBufferSamples?: (bufferSamples: AudioBufferSize) => void;
  onChangeCustomLatencyMs?: (ms: number | null) => void;
  onApplyAudioLatencyNow?: () => void;
  onQuickLowLatency?: () => void;
  onChangeWinSplitMode: (mode: WinSoundcardMode) => void;
  onToggleAutoHotplug: () => void;
  onOpenWinSoundSettings: () => void;
  onScanUsbDevices: () => void;
  onSelectAudioDevice: (id: string) => void;
  onUpdateHwState: (patch: Partial<HwConnectionState>) => void;
  onToggleLan: () => void;
  onToggleWifi: () => void;
  onDownloadOscBridge: () => void;
  onDownloadMacCommand: () => void;
  onDownloadWinExeBuilder: () => void;
  onDownloadOfflineHtml: () => void;
  onDownloadStandaloneHtml: () => void;
  licenseState: LicenseState;
  onActivateLicense: (serial: string, code: string) => { ok: boolean; msg: string };
  onDeactivateLicense?: () => void;
  onOpenModal?: (modal: ActiveModalType) => void;
}

export const ConsoleModals: React.FC<ConsoleModalsProps> = ({
  activeModal,
  onClose,
  hwState,
  audioDevices,
  selectedAudioDeviceId,
  selectedChannel,
  winAudioProfile,
  audioBufferSamples = 0,
  customLatencyMs = null,
  winSplitMode,
  autoHotplug,
  audioBusy = false,
  audioTelemetry,
  onChangeWinAudioProfile,
  onChangeAudioBufferSamples,
  onChangeCustomLatencyMs,
  onApplyAudioLatencyNow,
  onQuickLowLatency,
  onChangeWinSplitMode,
  onToggleAutoHotplug,
  onOpenWinSoundSettings,
  onScanUsbDevices,
  onSelectAudioDevice,
  onUpdateHwState,
  onToggleLan,
  onToggleWifi,
  onDownloadOscBridge,
  onDownloadMacCommand,
  onDownloadWinExeBuilder,
  onDownloadOfflineHtml,
  onDownloadStandaloneHtml,
  licenseState,
  onActivateLicense,
  onDeactivateLicense,
  onOpenModal,
}) => {
  const [hwTab, setHwTab] = useState<'usb' | 'lan' | 'wifi' | 'mon'>('usb');
  const [lanPortDraft, setLanPortDraft] = useState<string>(String(hwState.lanPort));
  const [serialInput, setSerialInput] = useState(licenseState.serial || generateSerialFromDevice());
  const [codeInput, setCodeInput] = useState(licenseState.activationCode || '');
  const [licMsg, setLicMsg] = useState<string | null>(null);

  useEffect(() => {
    setLanPortDraft(String(hwState.lanPort));
  }, [hwState.lanPort]);
  const [desktopInfo, setDesktopInfo] = useState<{
    platform: string;
    arch: string;
    release: string;
    electronVersion: string;
  } | null>(null);
  const CURRENT_APP_VERSION = '2.1.0';
  const [updateState, setUpdateState] = useState<{
    status: 'idle' | 'checking' | 'up-to-date' | 'available' | 'offline';
    remoteVersion?: string;
    remoteLabel?: string;
    buildDate?: string;
    offlineZipUrl?: string;
    notes: string[];
    message?: string;
  }>({ status: 'idle', notes: [] });

  const compareSemver = (a: string, b: string): number => {
    const pa = a.split('.').map((n) => Number.parseInt(n, 10) || 0);
    const pb = b.split('.').map((n) => Number.parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const diff = (pa[i] || 0) - (pb[i] || 0);
      if (diff !== 0) return diff;
    }
    return 0;
  };

  const handleCheckForUpdates = async () => {
    setUpdateState((prev) => ({ ...prev, status: 'checking', message: 'Đang kiểm tra máy chủ...' }));
    try {
      const res = await fetch(`/api/app/version?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP error');
      const data = (await res.json()) as {
        ok?: boolean;
        version?: string;
        label?: string;
        buildDate?: string;
        offlineZipUrl?: string;
        notes?: string[];
      };
      if (!data.ok || !data.version) throw new Error('Invalid payload');
      const isNewer = compareSemver(data.version, CURRENT_APP_VERSION) > 0;
      setUpdateState({
        status: isNewer ? 'available' : 'up-to-date',
        remoteVersion: data.version,
        remoteLabel: data.label || `v${data.version}`,
        buildDate: data.buildDate,
        offlineZipUrl: data.offlineZipUrl || '/downloads/HTNproX-X32-Offline.zip',
        notes: Array.isArray(data.notes) ? data.notes.slice(0, 4) : [],
        message: isNewer
          ? `Có bản cập nhật mới: ${data.label || `v${data.version}`}`
          : `Đang dùng phiên bản mới nhất (${data.label || `v${data.version}`})`,
      });
    } catch {
      setUpdateState({
        status: 'offline',
        offlineZipUrl: '/downloads/HTNproX-X32-Offline.zip',
        notes: [
          'Không kết nối được máy chủ kiểm tra phiên bản (chế độ Offline/Desktop).',
          'Bạn vẫn có thể tải gói cài đặt Offline mới nhất hoặc làm mới ứng dụng.',
        ],
        message: 'Chế độ Offline — không kiểm tra trực tuyến được',
      });
    }
  };

  const fp = computeMachineFingerprint();
  const isMacHost =
    desktopInfo?.platform === 'darwin' ||
    (typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent || ''));

  useEffect(() => {
    if (activeModal === 'license') {
      setSerialInput(licenseState.serial || generateSerialFromDevice());
      setCodeInput(licenseState.activationCode || '');
      setLicMsg(null);
    }
    if ((activeModal === 'mac' || activeModal === 'hw') && window.htnproxDesktop?.getSystemInfo) {
      void window.htnproxDesktop.getSystemInfo().then(setDesktopInfo).catch(() => {});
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
            <div className="flex items-center gap-2.5">
              <img
                src={APP_LOGO_URL}
                alt="HTNpro"
                className="w-10 h-10 object-contain drop-shadow-[0_0_10px_rgba(56,189,248,0.45)] shrink-0"
              />
              <div>
                <h2 className="text-sm font-extrabold text-amber-300">
                  Hardware I/O Manager • USB / MIDI / LAN OSC / Wi-Fi
                </h2>
                <p className="text-[11px] text-slate-400">
                  Quét Soundcard USB, bộ điều khiển MIDI &amp; đồng bộ hóa mixer X32/XR12 qua mạng LAN/Wi-Fi.
                </p>
              </div>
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
                  <div className="font-bold text-white">
                    Thiết bị Audio Đầu vào ({selectedChannel.code}) • {Math.round(audioTelemetry.sampleRate / 1000)}kHz / {audioTelemetry.baseLatencyMs}ms
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Đang kết nối {audioDevices.length} Soundcard (đã bỏ qua Loopback, BlackHole, ASIO ảo)
                  </div>
                </div>
                <button
                  type="button"
                  disabled={audioBusy}
                  onClick={onScanUsbDevices}
                  className={`hw-btn px-3 py-1 rounded text-xs font-extrabold active-green ${audioBusy ? 'opacity-60 cursor-wait' : ''}`}
                >
                  🔍 Quét Soundcard
                </button>
              </div>
              <select
                aria-label="Audio Device List"
                disabled={audioBusy}
                value={selectedAudioDeviceId}
                onChange={(e) => onSelectAudioDevice(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono-tech text-sky-300"
              >
                <option value="">-- Chọn Soundcard đang kết nối --</option>
                {audioDevices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    [{d.driverKind}{d.usbVidPid ? ` ${d.usbVidPid}` : ''}] {d.shortLabel}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 bg-[#080c14] border border-slate-800 rounded p-2.5">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-slate-400">Audio Driver Profile:</span>
                  <select
                    aria-label="Modal Windows Audio Profile"
                    disabled={audioBusy}
                    value={winAudioProfile}
                    onChange={(e) => onChangeWinAudioProfile(e.target.value as WinAudioProfile)}
                    className="bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono-tech text-emerald-300"
                  >
                    <option value="ULTRA_LOW_LATENCY">Ultra-Low 48kHz (~2.7ms)</option>
                    <option value="LOW_LATENCY">Low-Latency 48kHz (5ms)</option>
                    <option value="WASAPI_48K">WASAPI 48kHz (10ms)</option>
                    <option value="WASAPI_44K">Sync 44.1kHz (USB 1.0/1.1)</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-slate-400">Bộ đệm Buffer:</span>
                  <select
                    aria-label="Modal Audio Buffer Size"
                    disabled={audioBusy}
                    value={audioBufferSamples}
                    onChange={(e) =>
                      onChangeAudioBufferSamples?.(Number(e.target.value) as AudioBufferSize)
                    }
                    className="bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono-tech text-cyan-300"
                  >
                    {AUDIO_BUFFER_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-slate-400">Phân kênh USB Soundcard (Split):</span>
                  <select
                    aria-label="Modal USB Split Mode"
                    disabled={audioBusy}
                    value={winSplitMode}
                    onChange={(e) => onChangeWinSplitMode(e.target.value as WinSoundcardMode)}
                    className="bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono-tech text-amber-300"
                  >
                    <option value="STEREO_SPLIT">Split L/R → 2 Kênh liền kề</option>
                    <option value="MULTI_CH">Multi-CH (1..8 kênh Soundcard)</option>
                    <option value="MONO">1→1 Mono Mix</option>
                  </select>
                </label>
              </div>
              {onChangeCustomLatencyMs && (() => {
                const sliderVal =
                  customLatencyMs !== null
                    ? customLatencyMs
                    : Math.max(0.5, Math.min(40, audioTelemetry.targetLatencyMs ?? 2.7));
                const estSmp = Math.max(24, Math.round((sliderVal / 1000) * (audioTelemetry.sampleRate || 48000)));
                return (
                  <div className="flex flex-wrap items-center gap-2 bg-[#080c14] border border-slate-800 rounded px-2.5 py-2 text-[11px] font-mono-tech">
                    <span className="text-slate-300 whitespace-nowrap">Tuỳ chỉnh độ trễ:</span>
                    <input
                      type="range"
                      aria-label="Modal Custom Latency Slider"
                      disabled={audioBusy}
                      min={0.5}
                      max={40}
                      step={0.1}
                      value={sliderVal}
                      onChange={(e) => onChangeCustomLatencyMs(Number(e.target.value))}
                      className="flex-1 min-w-[120px] accent-emerald-400 cursor-pointer"
                    />
                    <span className="text-emerald-300 font-bold tabular-nums whitespace-nowrap">
                      {customLatencyMs !== null ? `${sliderVal.toFixed(1)}ms (~${estSmp} smp)` : `Auto (${sliderVal.toFixed(1)}ms)`}
                    </span>
                    <button
                      type="button"
                      disabled={audioBusy}
                      onClick={() => onChangeCustomLatencyMs(null)}
                      className="px-2 py-0.5 rounded bg-slate-800 border border-slate-600 text-[10px] text-slate-200 hover:bg-slate-700"
                    >
                      Auto
                    </button>
                  </div>
                );
              })()}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#080c14] border border-slate-800 rounded px-2.5 py-1.5 text-[11px] font-mono-tech">
                <span className="text-slate-300">
                  In/Core <b className="text-sky-300">{audioTelemetry.ctxBaseLatencyMs ?? audioTelemetry.baseLatencyMs}ms</b> + Out{' '}
                  <b className="text-cyan-300">{audioTelemetry.outputLatencyMs ?? 0}ms</b> (~{audioTelemetry.bufferFrames ?? 256} smp)
                </span>
                <div className="flex items-center gap-1.5">
                  {onQuickLowLatency && (
                    <button
                      type="button"
                      disabled={audioBusy}
                      onClick={onQuickLowLatency}
                      className={`hw-btn px-2.5 py-1 rounded text-[11px] font-extrabold active-green ${audioBusy ? 'opacity-60 cursor-wait' : ''}`}
                    >
                      ⚡ Giảm trễ ngay
                    </button>
                  )}
                  {audioTelemetry.pendingRestart && onApplyAudioLatencyNow && (
                    <button
                      type="button"
                      disabled={audioBusy}
                      onClick={onApplyAudioLatencyNow}
                      className={`hw-btn px-2.5 py-1 rounded text-[11px] font-extrabold border border-amber-400 text-amber-200 ${audioBusy ? 'opacity-60 cursor-wait' : ''}`}
                    >
                      ↻ Áp dụng ngay
                    </button>
                  )}
                </div>
              </div>
              <div className="bg-[#080c14] border border-slate-800 rounded p-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onToggleAutoHotplug}
                    className={`hw-btn px-2.5 py-1 rounded text-xs font-bold ${autoHotplug ? 'active-green' : ''}`}
                  >
                    {autoHotplug ? '🔌 Auto-Hotplug ON' : '🔌 Auto-Hotplug OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={onOpenWinSoundSettings}
                    className="hw-btn px-2.5 py-1 rounded text-xs font-bold text-sky-300"
                  >
                    {isMacHost ? '🍎 Audio MIDI Setup' : '🎛 Win Sound (mmsys.cpl)'}
                  </button>
                </div>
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
                    min={1}
                    max={65535}
                    value={lanPortDraft}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setLanPortDraft(raw);
                      const parsed = Number(raw);
                      if (Number.isInteger(parsed) && parsed >= 1024 && parsed <= 65535) {
                        onUpdateHwState({ lanPort: parsed });
                      }
                    }}
                    onBlur={() => {
                      const parsed = Math.round(Number(lanPortDraft));
                      const clamped = Number.isFinite(parsed) && parsed >= 1 && parsed <= 65535 ? parsed : 10023;
                      setLanPortDraft(String(clamped));
                      onUpdateHwState({ lanPort: clamped });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur();
                    }}
                    className="bg-slate-950 border border-slate-700 rounded px-2 py-1 font-mono-tech text-white"
                  />
                </label>
              </div>
              <div className="flex items-center justify-between gap-2 mt-1">
                <button
                  type="button"
                  onClick={onDownloadOscBridge}
                  className="hw-btn px-2.5 py-1 rounded text-xs font-bold text-amber-300"
                >
                  ⬇ Tải osc_bridge.js (Node.js)
                </button>
                <div className="flex items-center gap-2">
                  {hwState.lanLatencyMs !== null && (
                    <span className="font-mono-tech text-[11px] text-emerald-300">
                      {hwState.lanLatencyMs}ms
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={onToggleLan}
                    className={`hw-btn px-3 py-1 rounded text-xs font-extrabold ${
                      hwState.lanConnected ? 'active-green' : hwState.lanStatus === 'error' ? 'active-red' : 'active-blue'
                    }`}
                  >
                    {hwState.lanConnected
                      ? 'Ngắt LAN OSC'
                      : hwState.lanStatus === 'connecting'
                        ? 'Đang Ping...'
                        : 'Ping & Kết nối LAN OSC'}
                  </button>
                </div>
              </div>
              {hwState.lanError && (
                <div className="text-[11px] font-mono-tech text-amber-300 bg-amber-950/30 border border-amber-500/30 rounded px-2 py-1">
                  {hwState.lanError}
                </div>
              )}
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
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hwState.wifiAutoReconnect}
                    onChange={(e) => onUpdateHwState({ wifiAutoReconnect: e.target.checked })}
                    className="accent-purple-400"
                  />
                  Tự động kết nối lại khi mất mạng (Auto-Reconnect)
                </label>
                <button
                  type="button"
                  onClick={onToggleWifi}
                  className={`hw-btn px-3 py-1 rounded text-xs font-extrabold ${
                    hwState.wifiConnected ? 'active-green' : hwState.wifiStatus === 'error' ? 'active-red' : 'active-blue'
                  }`}
                >
                  {hwState.wifiConnected
                    ? `Ngắt Wi-Fi (${hwState.wifiLatencyMs ?? '?'}ms)`
                    : hwState.wifiStatus === 'connecting'
                      ? 'Đang kết nối WS...'
                      : 'Kết nối Wi-Fi OSC'}
                </button>
              </div>
              {hwState.wifiError && (
                <div className="text-[11px] font-mono-tech text-amber-300 bg-amber-950/30 border border-amber-500/30 rounded px-2 py-1">
                  {hwState.wifiError}
                </div>
              )}
            </div>
          )}

          {hwTab === 'mon' && (
            <div className="bg-[#04060a] border border-slate-800 rounded p-2.5 flex flex-col gap-1.5">
              <div className="flex items-center justify-between border-b border-slate-800 pb-1">
                <span className="text-[11px] font-bold text-slate-400 uppercase">
                  Audio / MIDI / OSC Telemetry ({hwState.packetLogs.length})
                </span>
                {hwState.packetLogs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onUpdateHwState({ packetLogs: [] })}
                    className="hw-btn px-2 py-0.5 rounded text-[10px] font-bold text-slate-300"
                  >
                    Xóa Log
                  </button>
                )}
              </div>
              <div className="max-h-44 overflow-y-auto font-mono-tech text-[11px] space-y-1">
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
            </div>
          )}
        </div>
      )}

      {activeModal === 'mac' && (
        <div className="w-full max-w-xl mixer-module p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <div className="flex items-center gap-2">
              <img
                src={APP_LOGO_URL}
                alt="HTNpro"
                className="w-8 h-8 object-contain drop-shadow-[0_0_8px_rgba(56,189,248,0.45)] shrink-0"
              />
              <h2 className="text-sm font-extrabold text-cyan-300">
                ⊞ Xuất File Cài Đặt Windows (.EXE) • macOS (.DMG) • Offline ZIP
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng Desktop Installer"
              className="hw-btn px-2.5 py-1 rounded text-xs font-bold"
            >
              ✕ Đóng
            </button>
          </div>
          <div className="bg-[#080c14] border border-slate-800 rounded p-3 text-xs text-slate-300 space-y-2 leading-relaxed">
            {desktopInfo && (
              <div className="bg-emerald-950/40 border border-emerald-500/40 rounded px-2.5 py-1.5 text-[11px] font-mono-tech text-emerald-300 flex items-center justify-between">
                <span>
                  🖥️ DESKTOP APP ACTIVE ({desktopInfo.platform === 'darwin' ? 'macOS' : desktopInfo.platform === 'win32' ? 'Windows' : desktopInfo.platform} {desktopInfo.arch})
                </span>
                <span>Electron {desktopInfo.electronVersion}</span>
              </div>
            )}
            <div>
              <span className="font-extrabold text-emerald-300">1. Xuất file .EXE cài đặt Windows 7 / 8 / 10 / 11 (x64 &amp; 32-bit):</span>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Tải <span className="font-mono-tech text-sky-300">HTNproX-X32-Offline.zip</span>, giải nén và nhấn đúp{' '}
                <span className="font-mono-tech text-amber-300">TAO_FILE_EXE_WIN.bat</span> (hoặc{' '}
                <span className="font-mono-tech text-cyan-300">scripts\build-win7.bat</span>). Tạo tự động{' '}
                <span className="font-mono-tech text-emerald-300">HTNproX X32-1.0.0-win7plus-x64-setup.exe</span> &amp;{' '}
                <span className="font-mono-tech text-emerald-300">portable.exe</span> trong thư mục{' '}
                <span className="font-mono-tech text-white">release\</span>.
              </div>
            </div>
            <div>
              <span className="font-extrabold text-cyan-300">2. Xuất file .DMG cài đặt macOS (Apple Silicon M1–M4 &amp; Intel x64):</span>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Giải nén <span className="font-mono-tech text-sky-300">HTNproX-X32-Offline.zip</span> trên máy Mac và nhấn đúp{' '}
                <span className="font-mono-tech text-amber-300">TAO_FILE_DMG_MAC.command</span> (hoặc chạy{' '}
                <span className="font-mono-tech text-cyan-300">npm run build:mac</span>). Tạo tự động{' '}
                <span className="font-mono-tech text-emerald-300">HTNproX X32-1.0.0-mac-arm64.dmg</span> &amp;{' '}
                <span className="font-mono-tech text-emerald-300">mac-x64.dmg</span> kèm icon Retina &amp; quyền CoreAudio.
              </div>
            </div>
            <div>
              <span className="font-extrabold text-sky-300">3. Tự động build .EXE &amp; .DMG trên GitHub Actions:</span>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Workflow <span className="font-mono-tech text-sky-300">.github/workflows/build-mac.yml</span> đã tích hợp đầy đủ{' '}
                <span className="font-mono-tech text-sky-300">build/icon.ico</span>,{' '}
                <span className="font-mono-tech text-sky-300">build/icon.icns</span> &amp;{' '}
                <span className="font-mono-tech text-sky-300">entitlements.mac.plist</span> để tự xuất bản cài đặt Windows + macOS khi push lên GitHub.
              </div>
            </div>
            <div>
              <span className="font-extrabold text-amber-300">4. Chạy Offline ngay không cần cài đặt:</span>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Mở trực tiếp <span className="font-mono-tech text-white">HTNproX_X32_32CH_Offline.html</span> (hoặc{' '}
                <span className="font-mono-tech text-white">MO_APP_MAC_OFFLINE.command</span> trên Mac) bằng Chrome/Edge/Safari.
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 justify-end">
            <button
              type="button"
              onClick={onDownloadMacCommand}
              className="hw-btn px-3 py-1.5 rounded text-xs font-extrabold text-amber-300 border-amber-500/40"
            >
              🍎 Tải Script Build .DMG (.command)
            </button>
            <button
              type="button"
              onClick={onDownloadWinExeBuilder}
              className="hw-btn px-3 py-1.5 rounded text-xs font-extrabold text-cyan-300 border-cyan-500/50"
            >
              ⊞ Tải Script Build .EXE (.bat)
            </button>
            <button
              type="button"
              onClick={onDownloadStandaloneHtml}
              className="hw-btn px-3 py-1.5 rounded text-xs font-extrabold text-emerald-300 border-emerald-500/50"
            >
              ⚡ Tải App Chạy Ngay (.HTML Offline)
            </button>
            <button
              type="button"
              onClick={onDownloadOfflineHtml}
              className="hw-btn px-3 py-1.5 rounded text-xs font-extrabold active-green"
            >
              ⬇ Tải Gói Đóng Gói Trực Tiếp (.ZIP)
            </button>
          </div>
        </div>
      )}

      {activeModal === 'shortcuts' && (
        <div className="w-full max-w-lg mixer-module p-4 flex flex-col gap-3 max-h-[88vh] overflow-y-auto">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <div className="flex items-center gap-2.5">
              <img
                src={APP_LOGO_URL}
                alt="HTNpro"
                className="w-9 h-9 object-contain drop-shadow-[0_0_8px_rgba(56,189,248,0.45)] shrink-0"
              />
              <div>
                <h2 className="text-sm font-extrabold text-sky-300">
                  Phím tắt &amp; Điều khiển chính xác (Pro Console)
                </h2>
                <p className="text-[11px] text-slate-400">
                  Thao tác nhanh trên bàn mixer HTNproX X32 32CH.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng hướng dẫn phím tắt"
              className="hw-btn px-2.5 py-1 rounded text-xs font-bold"
            >
              ✕ Đóng
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            {[
              ['F1 – F8', 'Chuyển nhanh 8 trang LCD (gộp SETUP/IO + MATRIX MR32)'],
              ['← / →', 'Chọn kênh kế tiếp / trước đó'],
              ['M / S', 'Mute / Solo kênh đang chọn'],
              ['F', 'Bật / Tắt Auto FBE chống hú'],
              ['R', 'Bật / Dừng thu âm Master Stereo .WAV'],
              ['Alt + 1..8', 'Gọi nhanh Scene SC01 – SC08'],
              ['Shift + Kéo / Lăn', 'Tinh chỉnh mịn 4x (Fader & Knob)'],
              ['Double-Click Fader', 'Đưa về 0.0 dB Unity (hoặc 0% SOF)'],
              ['Ctrl/Cmd + Z', 'Hoàn tác (Undo) thao tác mixer'],
              ['Ctrl/Cmd + Shift + Z', 'Làm lại (Redo) thao tác mixer'],
              ['Ctrl/Cmd + S', 'Lưu nhanh Scene hiện tại'],
              ['? / Esc', 'Mở bảng phím tắt / Đóng hộp thoại'],
            ].map(([keyLbl, desc]) => (
              <div
                key={keyLbl}
                className="flex items-center justify-between gap-2 bg-[#080c14] border border-slate-800 rounded px-2.5 py-1.5"
              >
                <span className="font-mono-tech font-extrabold text-amber-300 shrink-0">{keyLbl}</span>
                <span className="text-slate-300 text-right">{desc}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeModal === 'about' && (
        <div className="w-full max-w-md mixer-module p-5 flex flex-col items-center gap-3 text-center">
          <img
            src={APP_LOGO_URL}
            alt="HTNpro Logo"
            className="w-32 h-32 object-contain drop-shadow-[0_0_24px_rgba(56,189,248,0.5)]"
          />
          <div>
            <h2 className="text-lg font-extrabold tracking-wide text-white">
              HTNproX X32 Vintage Console
            </h2>
            <p className="text-xs text-sky-300 font-semibold">
              32CH Digital Live Mixer &amp; Real-Time Audio DSP Workstation
            </p>
          </div>
          <div className="w-full grid grid-cols-2 gap-1.5 text-[11px] text-left bg-[#080c14] border border-slate-800 rounded-lg p-2.5">
            <div>
              <span className="text-slate-500 block">Phiên bản</span>
              <span className="font-mono-tech font-bold text-slate-100">v2.1 Pro DSP</span>
            </div>
            <div>
              <span className="text-slate-500 block">Sample Rate</span>
              <span
                className={`font-mono-tech font-bold ${
                  audioTelemetry.sampleRateMismatch ? 'text-amber-300' : 'text-emerald-300'
                }`}
              >
                {(audioTelemetry.sampleRate / 1000).toFixed(1)} kHz
                {audioTelemetry.sampleRateMismatch ? ' (Lệch!)' : ''}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Bản quyền DSP</span>
              <span
                className={`font-bold ${
                  licenseState.activated ? 'text-emerald-400' : 'text-amber-300'
                }`}
              >
                {licenseState.activated ? 'Full Unlocked' : 'Standard Mode'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Cổng Audio</span>
              <span className="font-mono-tech font-bold text-sky-300">
                {audioTelemetry.activeInputCount} IN / {audioTelemetry.activeOutputCount} OUT
              </span>
            </div>
          </div>
          <div className="w-full text-left bg-[#080c14] border border-sky-900/60 rounded-lg p-2.5 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-[10px] uppercase tracking-wider text-sky-400 font-extrabold block">
                  Cập nhật phần mềm
                </span>
                <span
                  className={`text-[11px] font-semibold ${
                    updateState.status === 'available'
                      ? 'text-amber-300'
                      : updateState.status === 'up-to-date'
                        ? 'text-emerald-300'
                        : updateState.status === 'offline'
                          ? 'text-slate-300'
                          : 'text-slate-400'
                  }`}
                >
                  {updateState.message || `Hiện tại: v${CURRENT_APP_VERSION} (Nhấn để kiểm tra)`}
                </span>
              </div>
              <button
                type="button"
                disabled={updateState.status === 'checking'}
                onClick={() => void handleCheckForUpdates()}
                className={`hw-btn px-2.5 py-1 rounded text-[11px] font-bold shrink-0 ${
                  updateState.status === 'checking'
                    ? 'opacity-60 cursor-wait text-slate-400'
                    : 'text-sky-200 hover:text-white active-blue'
                }`}
              >
                {updateState.status === 'checking' ? 'Đang kiểm...' : '↻ Kiểm tra mới'}
              </button>
            </div>
            {updateState.notes.length > 0 && (
              <ul className="text-[10.5px] leading-snug text-slate-300 space-y-0.5 pl-3.5 list-disc border-t border-slate-800/80 pt-1.5">
                {updateState.notes.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            )}
            {(updateState.status === 'available' ||
              updateState.status === 'up-to-date' ||
              updateState.status === 'offline') && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <a
                  href={updateState.offlineZipUrl || '/downloads/HTNproX-X32-Offline.zip'}
                  download="HTNproX-X32-Offline.zip"
                  className="hw-btn px-2.5 py-1 rounded text-[10.5px] font-bold text-emerald-300 no-underline"
                >
                  ↓ Tải gói Offline (.zip)
                </a>
                <button
                  type="button"
                  onClick={() => {
                    if (typeof caches !== 'undefined') {
                      void caches
                        .keys()
                        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
                        .finally(() => window.location.reload());
                    } else {
                      window.location.reload();
                    }
                  }}
                  className={`hw-btn px-2.5 py-1 rounded text-[10.5px] font-bold ${
                    updateState.status === 'available' ? 'text-amber-300 active-amber' : 'text-sky-300'
                  }`}
                >
                  ⟲ {updateState.status === 'available' ? 'Cập nhật & Tải lại' : 'Làm mới ứng dụng'}
                </button>
                {updateState.buildDate && (
                  <span className="ml-auto text-[10px] font-mono-tech text-slate-500">
                    Build {updateState.buildDate}
                  </span>
                )}
              </div>
            )}
          </div>
          <div className="w-full flex flex-wrap items-center justify-center gap-1.5 pt-1">
            {onOpenModal && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenModal('license')}
                  className="hw-btn px-2.5 py-1 rounded text-[11px] font-bold text-emerald-300"
                >
                  🔑 Bản quyền
                </button>
                <button
                  type="button"
                  onClick={() => onOpenModal('shortcuts')}
                  className="hw-btn px-2.5 py-1 rounded text-[11px] font-bold text-sky-300"
                >
                  ⌨ Phím tắt
                </button>
                <button
                  type="button"
                  onClick={() => onOpenModal('hw')}
                  className="hw-btn px-2.5 py-1 rounded text-[11px] font-bold text-amber-300"
                >
                  🔌 Audio I/O
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="hw-btn px-3 py-1 rounded text-[11px] font-extrabold active-blue"
            >
              Đóng
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
