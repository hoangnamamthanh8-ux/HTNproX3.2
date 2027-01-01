import React, { useEffect, useRef, useState } from 'react';
import { audioEngine } from '../../audio/audioEngine';
import { MIDI_CONTROLLER_PRESETS, MidiPresetId } from '../../utils/consoleUpgrades';
import {
  AUDIO_BUFFER_OPTIONS,
  detectSoundcardSpec,
  getLatencyHealth,
  inferMixerProfileFromPort,
  MIXER_OSC_PROFILES,
} from '../../utils/hardwareProfiles';
import {
  APP_LOGO_URL,
  OUTPUT_BUS_TARGETS,
} from '../../data/consolePresets';
import { PWAInstallButton } from '../PWAInstallButton';
import {
  AudioBufferSize,
  AudioTelemetrySnapshot,
  ChannelStripPresetId,
  HwConnectionState,
  MidiBinding,
  MixerChannel,
  MultiInputRoute,
  MultiOutputRoute,
  OutputBusTarget,
  ScannedAudioDevice,
  ScannedOutputDevice,
  SceneRecallScope,
  ScribbleColor,
  SetupSubTab,
  StripIconKey,
  WinAudioProfile,
  WinSoundcardMode,
} from '../../types/mixer';

interface SetupViewProps {
  initialSubTab?: SetupSubTab;
  subTabSignal?: number;
  channels: MixerChannel[];
  channel: MixerChannel;
  licenseActivated: boolean;
  hwState: HwConnectionState;
  audioDevices: ScannedAudioDevice[];
  outputDevices: ScannedOutputDevice[];
  multiInputRoutes: MultiInputRoute[];
  multiOutputRoutes: MultiOutputRoute[];
  selectedAudioDeviceId: string;
  usbAudioActive: boolean;
  winAudioProfile: WinAudioProfile;
  audioBufferSamples?: AudioBufferSize;
  customLatencyMs?: number | null;
  winSplitMode: WinSoundcardMode;
  autoHotplug: boolean;
  muteDefaultOut: boolean;
  audioBusy?: boolean;
  audioTelemetry: AudioTelemetrySnapshot;
  midiBindings: MidiBinding[];
  midiLearnTarget: 'fader' | 'mute' | 'pan';
  onChangeMidiLearnTarget: (target: 'fader' | 'mute' | 'pan') => void;
  onDeleteMidiBinding: (idx: number) => void;
  onClearMidiBindings: () => void;
  onApplyMidiPreset?: (presetId: MidiPresetId) => void;
  sidechainKeyChId?: number | null;
  duckDepthDb?: number;
  onChangeSidechainKeyChId?: (chId: number | null) => void;
  onChangeDuckDepthDb?: (db: number) => void;
  onResumeAudio: () => void;
  onToggleMuteDefaultOut: () => void;
  onTestOutputDevice: (deviceId: string, label: string) => void;
  onUpdateHwState: (patch: Partial<HwConnectionState>) => void;
  onDownloadOscBridge: () => void;
  onChangeWinAudioProfile: (profile: WinAudioProfile) => void;
  onChangeAudioBufferSamples?: (bufferSamples: AudioBufferSize) => void;
  onChangeCustomLatencyMs?: (ms: number | null) => void;
  onApplyAudioLatencyNow?: () => void;
  onQuickLowLatency?: () => void;
  onRefreshAudioTelemetry?: () => void;
  onChangeWinSplitMode: (mode: WinSoundcardMode) => void;
  onToggleAutoHotplug: () => void;
  onOpenWinSoundSettings: () => void;
  onScanUsbDevices: () => void;
  onUnlockAndScanDevices: () => void;
  onSelectAudioDeviceId: (deviceId: string) => void;
  onConnectSoundcardInput: (deviceId: string, label: string, chId: number) => void;
  onAutoConnectSoundcardPair: () => void;
  onDisconnectAllSoundcards: () => void;
  onUseBuiltInMic?: () => void;
  onScanMidi: () => void;
  onToggleMidiLearn: () => void;
  onToggleMultiInput: (deviceId: string, label: string, chId: number, enabled: boolean) => void;
  onChangeMultiInputChannel: (deviceId: string, label: string, chId: number) => void;
  onToggleMultiOutput: (deviceId: string, label: string, bus: OutputBusTarget, enabled: boolean) => void;
  onChangeMultiOutputBus: (deviceId: string, label: string, bus: OutputBusTarget) => void;
  onRoutePreferredKind: (kind: 'AUTO' | 'USB18') => void;
  onToggleLan: () => void;
  onToggleWifi: () => void;
  onOpenHwModal: () => void;
  onClearPacketLogs?: () => void;
  onSelectChannel: (chId: number) => void;
  onSetChannelInputSource: (chId: number, src: string) => void;
  onAssignDeviceToChannel: (chId: number, deviceId: string) => void;
  onUploadFileToChannel: (chId: number, file: File) => void;
  onRenameChannel: (name: string) => void;
  onSetPresetColor: (color: ScribbleColor) => void;
  onSetCustomColor: (hex: string | null) => void;
  onSetIcon: (icon: StripIconKey | null) => void;
  onExportShow: () => void;
  onImportShowFile: (file: File) => void;
  onCopyChannel: () => void;
  onPasteChannel: () => void;
  hasCopiedChannel: boolean;
  recallScope: SceneRecallScope;
  currentSceneSlot: number;
  savedSceneSlots?: number[];
  sceneNames?: Record<number, string>;
  onToggleRecallSafe: (chId: number) => void;
  onToggleRecallScope: (key: keyof SceneRecallScope) => void;
  onLoadScene: (slot: number) => void;
  onSaveScene: () => void;
  onRenameScene?: (slot: number, name: string) => void;
  onDeleteScene?: (slot: number) => void;
  onDuplicateScene?: () => void;
  onResetConsole?: () => void;
  onApplyStripPreset: (presetId: ChannelStripPresetId) => void;
}

export const SetupView: React.FC<SetupViewProps> = ({
  initialSubTab = 'connect',
  subTabSignal = 0,
  channels,
  channel: ch,
  licenseActivated: _licenseActivated,
  hwState,
  audioDevices,
  outputDevices,
  multiInputRoutes,
  multiOutputRoutes,
  selectedAudioDeviceId,
  usbAudioActive,
  winAudioProfile,
  audioBufferSamples = 0,
  customLatencyMs = null,
  winSplitMode,
  autoHotplug,
  muteDefaultOut,
  audioBusy = false,
  audioTelemetry,
  midiBindings,
  midiLearnTarget,
  onChangeMidiLearnTarget,
  onDeleteMidiBinding,
  onClearMidiBindings,
  onApplyMidiPreset,
  sidechainKeyChId = null,
  duckDepthDb = 10,
  onChangeSidechainKeyChId,
  onChangeDuckDepthDb,
  onResumeAudio,
  onToggleMuteDefaultOut,
  onTestOutputDevice,
  onUpdateHwState,
  onDownloadOscBridge,
  onChangeWinAudioProfile,
  onChangeAudioBufferSamples,
  onChangeCustomLatencyMs,
  onApplyAudioLatencyNow,
  onQuickLowLatency,
  onRefreshAudioTelemetry,
  onChangeWinSplitMode,
  onToggleAutoHotplug,
  onOpenWinSoundSettings,
  onScanUsbDevices,
  onUnlockAndScanDevices,
  onSelectAudioDeviceId,
  onConnectSoundcardInput: _onConnectSoundcardInput,
  onAutoConnectSoundcardPair,
  onDisconnectAllSoundcards,
  onUseBuiltInMic,
  onScanMidi,
  onToggleMidiLearn,
  onToggleMultiInput,
  onChangeMultiInputChannel,
  onToggleMultiOutput,
  onChangeMultiOutputBus,
  onRoutePreferredKind,
  onToggleLan,
  onToggleWifi,
  onOpenHwModal: _onOpenHwModal,
  onClearPacketLogs,
  onSelectChannel: _onSelectChannel,
  onSetChannelInputSource: _onSetChannelInputSource,
  onAssignDeviceToChannel: _onAssignDeviceToChannel,
  onUploadFileToChannel: _onUploadFileToChannel,
  onRenameChannel: _onRenameChannel,
  onSetPresetColor: _onSetPresetColor,
  onSetCustomColor: _onSetCustomColor,
  onSetIcon: _onSetIcon,
  onExportShow,
  onImportShowFile,
  onCopyChannel: _onCopyChannel,
  onPasteChannel: _onPasteChannel,
  hasCopiedChannel: _hasCopiedChannel,
  recallScope,
  currentSceneSlot,
  savedSceneSlots = [],
  sceneNames = {},
  onToggleRecallSafe: _onToggleRecallSafe,
  onToggleRecallScope,
  onLoadScene,
  onSaveScene,
  onRenameScene,
  onDeleteScene,
  onDuplicateScene,
  onResetConsole,
  onApplyStripPreset: _onApplyStripPreset,
}) => {
  const [subTab, setSubTab] = useState<'connect' | 'scenes'>(
    initialSubTab === 'scenes' ? 'scenes' : 'connect',
  );
  const [confirmReset, setConfirmReset] = useState(false);
  const [micPermission, setMicPermission] = useState<'granted' | 'prompt' | 'denied' | 'unknown'>('unknown');
  const [liveInSignalMap, setLiveInSignalMap] = useState<Record<number, number>>({});
  const [showMidiList, setShowMidiList] = useState(false);
  const [selectedOscProfile, setSelectedOscProfile] = useState<'x32_m32' | 'xr12_mr12' | 'xr18_mr18'>(() =>
    inferMixerProfileFromPort(hwState.lanPort),
  );
  const [lanPortDraft, setLanPortDraft] = useState<string>(String(hwState.lanPort));
  const [openDrawer, setOpenDrawer] = useState<'none' | 'network' | 'log'>('none');
  const confirmResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setLanPortDraft(String(hwState.lanPort));
    setSelectedOscProfile((prev) => {
      const inferred = inferMixerProfileFromPort(hwState.lanPort);
      if (inferred === 'x32_m32') return 'x32_m32';
      return prev === 'xr18_mr18' ? 'xr18_mr18' : inferred;
    });
  }, [hwState.lanPort]);

  useEffect(() => {
    return () => {
      if (confirmResetTimerRef.current) clearTimeout(confirmResetTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setSubTab(initialSubTab === 'scenes' ? 'scenes' : 'connect');
  }, [initialSubTab, subTabSignal]);

  useEffect(() => {
    if (!selectedAudioDeviceId && audioDevices[0]?.deviceId) {
      onSelectAudioDeviceId(audioDevices[0].deviceId);
    }
  }, [audioDevices, selectedAudioDeviceId, onSelectAudioDeviceId]);

  // Check real microphone permission state
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) return;
    let mounted = true;
    navigator.permissions
      .query({ name: 'microphone' as PermissionName })
      .then((status) => {
        if (!mounted) return;
        setMicPermission(status.state);
        status.onchange = () => {
          if (mounted) setMicPermission(status.state);
        };
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [audioDevices.length]);

  // Live RMS signal indicator for active soundcard input routes (stable key avoids recreating interval each render)
  const activeInputRoutes = multiInputRoutes.filter((r) => r.enabled);
  const activeInputKey = activeInputRoutes.map((r) => `${r.deviceId}:${r.chId}`).join('|');
  useEffect(() => {
    if (subTab !== 'connect' || !activeInputKey) return;
    const chIds = Array.from(
      new Set(
        activeInputKey
          .split('|')
          .map((pair) => Number(pair.split(':')[1]))
          .filter((n) => Number.isFinite(n) && n > 0),
      ),
    );
    const id = setInterval(() => {
      const next: Record<number, number> = {};
      chIds.forEach((chId) => {
        next[chId] = Math.round(audioEngine.getChannelSignalDb(chId));
      });
      setLiveInSignalMap(next);
    }, 220);
    return () => clearInterval(id);
  }, [subTab, activeInputKey]);

  const inputChannels = channels.filter((c) => c.kind === 'input');

  const effectiveOutDevices: ScannedOutputDevice[] = outputDevices;

  const activeInCount = activeInputRoutes.length;
  const activeOutputRoutes = multiOutputRoutes.filter((r) => r.enabled);
  const activeOutCount = activeOutputRoutes.length;
  const anyAudioActive = usbAudioActive || activeInCount > 0 || activeOutCount > 0;
  const primaryInChId = activeInputRoutes[0]?.chId ?? (ch.id >= 1 && ch.id <= 32 ? ch.id : 1);
  const hasMainOut = activeOutputRoutes.some((r) => r.bus === 'MAIN_LR');
  const hasIemOrMtxOut = activeOutputRoutes.some((r) => r.bus === 'IEM1' || r.bus === 'MTX1');
  const hasMonOut = activeOutputRoutes.some((r) => r.bus.startsWith('MON'));

  const effectiveInDev =
    audioDevices.find((d) => d.deviceId === selectedAudioDeviceId) || audioDevices[0] || null;
  const effectiveOutDev = outputDevices[0] || null;

  const isMacHost =
    typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent || '');

  const lanStatus = hwState.lanStatus ?? (hwState.lanConnected ? 'connected' : 'disconnected');
  const wifiStatus = hwState.wifiStatus ?? (hwState.wifiConnected ? 'connected' : 'disconnected');
  const netAnyConnected =
    lanStatus === 'connected' || wifiStatus === 'connected' || hwState.midiInputs.length > 0;

  const toggleDrawer = (id: 'network' | 'log') => {
    setOpenDrawer((cur) => (cur === id ? 'none' : id));
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-y-auto pr-1">
      {/* 4D Unified Header: Title + Sub-Tabs + Live Telemetry + Chunky 3D Actions */}
      <div className="io4d-card px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={`io4d-led ${anyAudioActive ? 'bg-emerald-400 io4d-led-blink-fast' : 'bg-sky-400 io4d-led-blink'}`}
              style={{ boxShadow: anyAudioActive ? '0 0 10px #22c55e' : '0 0 10px #38bdf8' }}
            />
            <span className="text-[10px] font-extrabold tracking-wide text-white whitespace-nowrap">
              HTNproX · Cài đặt I/O
            </span>
          </div>

          <div
            className="flex items-center gap-1 bg-black/45 border border-sky-400/25 rounded-lg p-0.5"
            role="tablist"
            aria-label="Setup & Connectivity Sections"
          >
            {(
              [
                ['connect', '🔌 Kết nối'],
                ['scenes', '💾 Show & Scenes'],
              ] as const
            ).map(([id, lbl]) => {
              const active = subTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSubTab(id)}
                  className={`io4d-chip px-2 py-0.5 text-[7.5px] whitespace-nowrap shrink-0 ${
                    active ? 'is-blue' : ''
                  }`}
                >
                  {lbl}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 text-[7px] font-mono-tech font-extrabold tabular-nums">
            <span className={`io4d-chip px-2 py-0.5 pointer-events-none ${activeInCount > 0 ? 'is-green' : ''}`}>
              IN {activeInCount}
            </span>
            <span className={`io4d-chip px-2 py-0.5 pointer-events-none ${activeOutCount > 0 ? 'is-blue' : ''}`}>
              OUT {activeOutCount}
            </span>
            <span className="px-2 py-0.5 rounded-md border border-sky-400/40 bg-black/45 text-sky-200 whitespace-nowrap">
              {(audioTelemetry.sampleRate / 1000).toFixed(1).replace(/\.0$/, '')}kHz
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {audioTelemetry.state === 'suspended' && (
            <button
              type="button"
              onClick={onResumeAudio}
              className="io4d-btn3d io4d-btn-green px-2.5 py-1 text-[7.5px] whitespace-nowrap shrink-0"
              title="Đánh thức AudioContext đang tạm ngủ"
            >
              ▶ Bật DSP
            </button>
          )}
          <button
            type="button"
            disabled={audioBusy}
            onClick={onAutoConnectSoundcardPair}
            className={`io4d-btn3d io4d-btn-lime px-3 py-1 text-[7.8px] whitespace-nowrap shrink-0 ${audioBusy ? 'opacity-65 cursor-wait' : ''}`}
            title="Tự động nhận diện & kết nối Soundcard USB thật đang cắm cho cả Input & Output"
          >
            {audioBusy ? '⏳ Đang nối...' : '⚡ Kết nối nhanh'}
          </button>
          <button
            type="button"
            disabled={audioBusy}
            onClick={() => {
              onScanUsbDevices();
              onScanMidi();
            }}
            className={`io4d-btn3d io4d-btn-dark px-2.5 py-1 text-[7.5px] text-sky-200 whitespace-nowrap shrink-0 ${audioBusy ? 'opacity-60 cursor-wait' : ''}`}
          >
            🔍 Quét
          </button>
          {anyAudioActive && (
            <button
              type="button"
              onClick={onDisconnectAllSoundcards}
              className="io4d-btn3d io4d-btn-red px-2.5 py-1 text-[7.5px] whitespace-nowrap shrink-0"
              title="Ngắt tất cả Soundcard IN/OUT đang kết nối"
            >
              ⏹ Ngắt
            </button>
          )}
        </div>
      </div>

      {/* SUB-TAB 1: 4D CONNECTIVITY & SOUNDCARD */}
      {subTab === 'connect' && (
        <div className="flex-1 min-h-0 flex flex-col gap-2">
          {/* 4D Live Animated SVG Wiring Diagram */}
          <div className="io4d-card px-2 py-1.5 shrink-0 overflow-hidden">
            <svg
              viewBox="0 0 800 124"
              className="w-full h-[88px] md:h-[98px] select-none"
              role="img"
              aria-label="Sơ đồ đấu nối USB Soundcard IN vào Mixer HTNproX và xuất ra USB Soundcard OUT"
            >
              <defs>
                <linearGradient id="io4d-g-in" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#fde68a" stopOpacity="0.24" />
                  <stop offset="100%" stopColor="#854d0e" stopOpacity="0.16" />
                </linearGradient>
                <linearGradient id="io4d-g-mix" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#0f2947" stopOpacity="0.65" />
                </linearGradient>
                <linearGradient id="io4d-g-out" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#60a5fa" stopOpacity="0.24" />
                  <stop offset="100%" stopColor="#1e3a8a" stopOpacity="0.22" />
                </linearGradient>
              </defs>

              {/* Animated Signal Wires */}
              <path
                d="M172 62 C215 62 215 62 252 62"
                fill="none"
                stroke={activeInCount > 0 ? '#4ade80' : '#475569'}
                strokeWidth="3.5"
                strokeLinecap="round"
                className={activeInCount > 0 ? 'io4d-wire-flow' : 'io4d-wire-idle'}
              />
              <path
                d="M332 62 L354 62"
                fill="none"
                stroke={activeInCount > 0 ? '#22d3ee' : '#475569'}
                strokeWidth="3.5"
                strokeLinecap="round"
                className={activeInCount > 0 ? 'io4d-wire-flow' : 'io4d-wire-idle'}
              />
              <path
                d="M446 62 C472 62 472 28 506 28"
                fill="none"
                stroke={hasMainOut ? '#3b82f6' : '#475569'}
                strokeWidth="3"
                strokeLinecap="round"
                className={hasMainOut ? 'io4d-wire-flow' : 'io4d-wire-idle'}
              />
              <path
                d="M446 62 L506 62"
                fill="none"
                stroke={hasIemOrMtxOut ? '#22d3ee' : '#475569'}
                strokeWidth="2.5"
                strokeLinecap="round"
                className={hasIemOrMtxOut ? 'io4d-wire-flow' : 'io4d-wire-idle'}
              />
              <path
                d="M446 62 C472 62 472 96 506 96"
                fill="none"
                stroke={hasMonOut ? '#a855f7' : '#475569'}
                strokeWidth="2.5"
                strokeLinecap="round"
                className={hasMonOut ? 'io4d-wire-flow' : 'io4d-wire-idle'}
              />
              <path
                d="M588 28 C616 28 616 62 636 62"
                fill="none"
                stroke={hasMainOut ? '#60a5fa' : '#475569'}
                strokeWidth="3"
                strokeLinecap="round"
                className={hasMainOut ? 'io4d-wire-flow' : 'io4d-wire-idle'}
              />
              <path
                d="M588 62 L636 62"
                fill="none"
                stroke={hasIemOrMtxOut ? '#38bdf8' : '#475569'}
                strokeWidth="2.5"
                strokeLinecap="round"
                className={hasIemOrMtxOut ? 'io4d-wire-flow' : 'io4d-wire-idle'}
              />
              <path
                d="M588 96 C616 96 616 62 636 62"
                fill="none"
                stroke={hasMonOut ? '#818cf8' : '#475569'}
                strokeWidth="2.5"
                strokeLinecap="round"
                className={hasMonOut ? 'io4d-wire-flow' : 'io4d-wire-idle'}
              />

              {/* Left Node: USB Soundcard IN */}
              <rect x="14" y="22" width="158" height="80" rx="12" fill="url(#io4d-g-in)" stroke="#facc15" strokeWidth="1.8" />
              <circle cx="38" cy="52" r="10" fill="#0f172a" stroke="#fde047" strokeWidth="1.5" />
              <circle cx="34" cy="50" r="1.6" fill="#fef08a" />
              <circle cx="42" cy="50" r="1.6" fill="#fef08a" />
              <circle cx="38" cy="56" r="1.6" fill="#fef08a" />
              <text x="56" y="48" fill="#fef08a" fontSize="10.5" fontWeight="800">USB Soundcard IN</text>
              <text x="56" y="63" fill="#e2e8f0" fontSize="8.5" fontWeight="600">
                {(effectiveInDev?.shortLabel || 'Chưa chọn').slice(0, 18)}
              </text>
              <text x="26" y="88" fill={activeInCount > 0 ? '#86efac' : '#94a3b8'} fontSize="8.5" fontWeight="700">
                ● {activeInCount > 0 ? `${activeInCount} thiết bị LIVE` : 'XLR / TRS Chờ kết nối'}
              </text>

              {/* Channel Pill */}
              <rect x="252" y="42" width="80" height="40" rx="10" fill="#06281a" stroke="#4ade80" strokeWidth="1.6" />
              <text x="292" y="59" textAnchor="middle" fill="#86efac" fontSize="10.5" fontWeight="800">
                CH{String(primaryInChId).padStart(2, '0')}
              </text>
              <text x="292" y="73" textAnchor="middle" fill="#bbf7d0" fontSize="7.5" fontWeight="700">
                {winSplitMode === 'STEREO_SPLIT' ? 'L/R → 2CH' : winSplitMode === 'MULTI_CH' ? 'USB 1–8' : 'MONO'}
              </text>

              {/* Center Node: MIXER HTNproX */}
              <rect x="354" y="20" width="92" height="84" rx="14" fill="url(#io4d-g-mix)" stroke="#22d3ee" strokeWidth="2.2" />
              <text x="400" y="50" textAnchor="middle" fill="#cffafe" fontSize="10.5" fontWeight="900">MIXER</text>
              <text x="400" y="65" textAnchor="middle" fill="#ffffff" fontSize="11.5" fontWeight="900">HTNproX</text>
              <text x="400" y="82" textAnchor="middle" fill="#7dd3fc" fontSize="8" fontWeight="700">
                {Math.round(audioTelemetry.sampleRate / 1000)}kHz · {audioTelemetry.baseLatencyMs}ms
              </text>

              {/* Output Bus Pills */}
              <rect x="506" y="14" width="82" height="28" rx="8" fill="#0d2a5c" stroke={hasMainOut ? '#60a5fa' : '#334155'} strokeWidth="1.5" />
              <text x="547" y="32" textAnchor="middle" fill="#dbeafe" fontSize="9.5" fontWeight="800">MAIN L/R</text>

              <rect x="506" y="48" width="82" height="28" rx="8" fill="#082f49" stroke={hasIemOrMtxOut ? '#22d3ee' : '#334155'} strokeWidth="1.5" />
              <text x="547" y="66" textAnchor="middle" fill="#cffafe" fontSize="9.5" fontWeight="800">IEM / MTX</text>

              <rect x="506" y="82" width="82" height="28" rx="8" fill="#1e1b4b" stroke={hasMonOut ? '#a855f7' : '#334155'} strokeWidth="1.5" />
              <text x="547" y="100" textAnchor="middle" fill="#e9d5ff" fontSize="9.5" fontWeight="800">MON</text>

              {/* Right Node: USB Soundcard OUT */}
              <rect x="636" y="22" width="150" height="80" rx="12" fill="url(#io4d-g-out)" stroke="#60a5fa" strokeWidth="1.8" />
              <circle cx="660" cy="52" r="10" fill="#0f172a" stroke="#93c5fd" strokeWidth="1.5" />
              <circle cx="656" cy="50" r="1.6" fill="#bfdbfe" />
              <circle cx="664" cy="50" r="1.6" fill="#bfdbfe" />
              <circle cx="660" cy="56" r="1.6" fill="#bfdbfe" />
              <text x="678" y="48" fill="#bfdbfe" fontSize="10" fontWeight="800">Soundcard OUT</text>
              <text x="678" y="63" fill="#e2e8f0" fontSize="8.5" fontWeight="600">
                {(effectiveOutDev?.shortLabel || 'Chưa chọn').slice(0, 16)}
              </text>
              <text x="648" y="88" fill={activeOutCount > 0 ? '#93c5fd' : '#94a3b8'} fontSize="8.5" fontWeight="700">
                ● {activeOutCount > 0 ? `${activeOutCount} ngõ ra đang bật` : 'FOH / IEM Chờ kết nối'}
              </text>
            </svg>
          </div>

          {/* 2-Column 4D IN & OUT Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2 shrink-0">
            {/* LEFT: 4D INPUT CARD */}
            <div className={`io4d-card io4d-card-in p-2.5 flex flex-col gap-2 ${activeInCount > 0 ? 'is-live' : ''}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`io4d-led ${activeInCount > 0 ? 'bg-emerald-400 io4d-led-blink-fast' : 'bg-amber-400'}`}
                    style={{ boxShadow: activeInCount > 0 ? '0 0 10px #22c55e' : '0 0 8px #facc15' }}
                  />
                  <span className="text-[8.5px] font-extrabold text-emerald-200 uppercase tracking-wide">
                    Ngõ vào · IN ({activeInCount}/{audioDevices.length})
                  </span>
                </div>
                <button
                  type="button"
                  disabled={audioBusy}
                  onClick={() => onRoutePreferredKind('USB18')}
                  className={`io4d-chip is-yellow text-[6.8px] ${audioBusy ? 'opacity-55 cursor-wait' : ''}`}
                >
                  USB 1–8
                </button>
              </div>

              {/* Real Multi-Input Device List or 4D Radar Empty State */}
              <div className="space-y-1 max-h-[168px] overflow-y-auto pr-0.5">
                {audioDevices.length === 0 ? (
                  <div className="io4d-dashed-box px-3 py-2.5 flex items-center gap-3">
                    <div className="io4d-radar">
                      <div className="io4d-radar-sweep" />
                    </div>
                    <div className="text-[7.5px] text-slate-300 leading-snug">
                      <div className="font-extrabold text-emerald-200 mb-0.5">
                        Đang chờ Soundcard Input...
                      </div>
                      Cắm cáp USB và bấm <strong>Quét</strong> hoặc <strong>Cấp quyền Mic</strong>.
                    </div>
                  </div>
                ) : (
                  audioDevices.map((d, idx) => {
                    const route = multiInputRoutes.find((r) => r.deviceId === d.deviceId);
                    const enabled = Boolean(route?.enabled);
                    const targetChId = route?.chId ?? Math.min(32, idx + 1);
                    const sigDb = enabled ? liveInSignalMap[targetChId] ?? -96 : -96;
                    const sigPct = enabled ? Math.max(0, Math.min(100, Math.round(((sigDb + 66) / 60) * 100))) : 0;
                    const spec = detectSoundcardSpec(d.label);
                    return (
                      <div
                        key={d.deviceId || `in-${idx}`}
                        className={`flex items-center justify-between gap-1.5 rounded-lg border px-2 py-1 ${
                          enabled ? 'bg-emerald-950/45 border-emerald-400/65' : 'bg-black/35 border-slate-700/70'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <span
                            className={`io4d-led !w-[6px] !h-[6px] ${
                              enabled ? 'bg-emerald-400 io4d-led-blink-fast' : 'bg-slate-600'
                            }`}
                          />
                          <span
                            className="text-[7.6px] font-bold text-slate-100 truncate"
                            title={`${d.label}${d.usbVidPid ? ` • ${d.usbVidPid}` : ''} — ${spec.hint}`}
                          >
                            {d.shortLabel}
                          </span>
                          <span className="px-1 py-0.2 rounded border border-slate-700 bg-slate-900 text-[5.6px] font-mono-tech font-bold text-sky-300 shrink-0 hidden sm:inline">
                            {spec.brand}
                          </span>
                          {spec.tier !== 'generic' && (
                            <button
                              type="button"
                              disabled={audioBusy}
                              onClick={() => {
                                onChangeWinAudioProfile(spec.recommendedProfile);
                                onChangeWinSplitMode(spec.recommendedSplit);
                              }}
                              title={`Tự động tối ưu cho ${d.shortLabel}: ${spec.hint}`}
                              className={`io4d-chip text-[5.8px] !py-[1px] !px-1.5 hidden md:inline ${audioBusy ? 'opacity-55 cursor-wait' : ''}`}
                            >
                              Tối ưu
                            </button>
                          )}
                        </div>
                        {enabled && (
                          <div
                            className="w-10 h-1.5 bg-slate-900 rounded overflow-hidden shrink-0 border border-slate-700"
                            title={`Tín hiệu vào: ${sigDb} dBFS`}
                          >
                            <div className="h-full bg-emerald-400" style={{ width: `${sigPct}%` }} />
                          </div>
                        )}
                        <select
                          aria-label={`Kênh cho Input ${d.shortLabel}`}
                          disabled={audioBusy}
                          value={targetChId}
                          onChange={(e) =>
                            onChangeMultiInputChannel(d.deviceId, d.shortLabel, Number(e.target.value))
                          }
                          className="io4d-sel !py-0.5 !px-1.5 text-[7px] font-mono-tech text-amber-300 shrink-0 max-w-[88px]"
                        >
                          {inputChannels.map((ic) => (
                            <option key={ic.id} value={ic.id}>
                              {ic.code} {ic.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={audioBusy}
                          aria-label={`Bật Input ${d.shortLabel}`}
                          aria-pressed={enabled}
                          onClick={() =>
                            onToggleMultiInput(d.deviceId, d.shortLabel, targetChId, !enabled)
                          }
                          className={`io4d-chip text-[6.8px] whitespace-nowrap shrink-0 ${
                            enabled ? 'is-green' : ''
                          } ${audioBusy ? 'opacity-55 cursor-wait' : ''}`}
                        >
                          {enabled ? 'LIVE' : 'Nối'}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* RIGHT: 4D OUTPUT CARD */}
            <div className={`io4d-card io4d-card-out p-2.5 flex flex-col gap-2 ${activeOutCount > 0 ? 'is-live' : ''}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`io4d-led ${activeOutCount > 0 ? 'bg-sky-400 io4d-led-blink-fast' : 'bg-slate-500'}`}
                    style={activeOutCount > 0 ? { boxShadow: '0 0 10px #38bdf8' } : undefined}
                  />
                  <span className="text-[8.5px] font-extrabold text-sky-200 uppercase tracking-wide">
                    Ngõ ra · OUT ({activeOutCount}/{effectiveOutDevices.length})
                  </span>
                </div>
                <span className="io4d-chip text-[6.8px] pointer-events-none">
                  {audioTelemetry.setSinkIdSupported ? 'Multi-Out' : 'Default Out'}
                </span>
              </div>

              {/* Real Multi-Output Device List or 4D Radar Empty State */}
              <div className="space-y-1 max-h-[168px] overflow-y-auto pr-0.5">
                {effectiveOutDevices.length === 0 ? (
                  <div className="io4d-dashed-box px-3 py-2.5 flex items-center gap-3">
                    <div className="io4d-radar">
                      <div className="io4d-radar-sweep" />
                    </div>
                    <div className="text-[7.5px] text-slate-300 leading-snug">
                      <div className="font-extrabold text-sky-200 mb-0.5">
                        Đang chờ Soundcard Output...
                      </div>
                      Tự ẩn thiết bị ảo Loopback / BlackHole. Cắm Soundcard thật để xuất âm.
                    </div>
                  </div>
                ) : (
                  effectiveOutDevices.map((d, idx) => {
                    const route = multiOutputRoutes.find((r) => r.deviceId === d.deviceId);
                    const enabled = Boolean(route?.enabled);
                    const targetBus: OutputBusTarget =
                      route?.bus ?? OUTPUT_BUS_TARGETS[idx % OUTPUT_BUS_TARGETS.length].id;
                    return (
                      <div
                        key={d.deviceId || `out-${idx}`}
                        className={`flex items-center justify-between gap-1.5 rounded-lg border px-2 py-1 ${
                          enabled ? 'bg-sky-950/50 border-sky-400/65' : 'bg-black/35 border-slate-700/70'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <span
                            className={`io4d-led !w-[6px] !h-[6px] ${
                              enabled ? 'bg-sky-400 io4d-led-blink-fast' : 'bg-slate-600'
                            }`}
                          />
                          <span
                            className="text-[7.6px] font-bold text-slate-100 truncate"
                            title={route?.error || `${d.label}${d.usbVidPid ? ` • ${d.usbVidPid}` : ''}`}
                          >
                            {d.shortLabel}
                          </span>
                        </div>
                        <select
                          aria-label={`Bus cho Output ${d.shortLabel}`}
                          disabled={audioBusy}
                          value={targetBus}
                          onChange={(e) =>
                            onChangeMultiOutputBus(
                              d.deviceId,
                              d.shortLabel,
                              e.target.value as OutputBusTarget,
                            )
                          }
                          className="io4d-sel !py-0.5 !px-1.5 text-[7px] font-mono-tech text-sky-300 shrink-0"
                        >
                          {OUTPUT_BUS_TARGETS.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={audioBusy}
                          onClick={() => onTestOutputDevice(d.deviceId, d.shortLabel)}
                          title={`Phát thử tiếng Ping kiểm tra cổng ${d.shortLabel}`}
                          className={`io4d-chip is-yellow text-[6.8px] whitespace-nowrap shrink-0 ${audioBusy ? 'opacity-55 cursor-wait' : ''}`}
                        >
                          Ping
                        </button>
                        <button
                          type="button"
                          disabled={audioBusy}
                          aria-label={`Bật Output ${d.shortLabel}`}
                          aria-pressed={enabled}
                          onClick={() =>
                            onToggleMultiOutput(d.deviceId, d.shortLabel, targetBus, !enabled)
                          }
                          className={`io4d-chip text-[6.8px] whitespace-nowrap shrink-0 ${
                            enabled ? 'is-blue' : ''
                          } ${audioBusy ? 'opacity-55 cursor-wait' : ''}`}
                        >
                          {enabled ? 'ON' : 'Nối'}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* 4D Audio Options & Low-Latency Control Card */}
          {(() => {
            const latHealth = getLatencyHealth(audioTelemetry.baseLatencyMs);
            const inMs = audioTelemetry.ctxBaseLatencyMs ?? audioTelemetry.baseLatencyMs;
            const outMs = audioTelemetry.outputLatencyMs ?? 0;
            const hasActiveDevices = activeInCount > 0 || activeOutCount > 0;
            const latBarCls =
              latHealth.tier === 'ultra'
                ? 'text-emerald-300 border-emerald-400/45 bg-emerald-950/40'
                : latHealth.tier === 'low'
                  ? 'text-sky-200 border-sky-400/40 bg-sky-950/35'
                  : latHealth.tier === 'mid'
                    ? 'text-amber-200 border-amber-400/45 bg-amber-950/35'
                    : 'text-rose-200 border-rose-400/50 bg-rose-950/40';
            return (
              <div className="io4d-card px-2.5 py-2 flex flex-col gap-1.5 shrink-0">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      aria-label="Audio Driver Profile"
                      disabled={audioBusy}
                      value={winAudioProfile}
                      onChange={(e) => onChangeWinAudioProfile(e.target.value as WinAudioProfile)}
                      className="io4d-sel !py-1 text-[7.3px] font-mono-tech text-emerald-300"
                    >
                      <option value="ULTRA_LOW_LATENCY">Ultra-Low 48kHz (~2.7ms)</option>
                      <option value="LOW_LATENCY">Low-Latency 48kHz (5ms)</option>
                      <option value="WASAPI_48K">WASAPI 48kHz (10ms)</option>
                      <option value="WASAPI_44K">USB 1.1 · 44.1kHz (Ổn định)</option>
                    </select>
                    <select
                      aria-label="Audio Buffer Size"
                      disabled={audioBusy}
                      value={audioBufferSamples}
                      onChange={(e) =>
                        onChangeAudioBufferSamples?.(Number(e.target.value) as AudioBufferSize)
                      }
                      title="Kích thước bộ đệm mẫu (buffer) — càng nhỏ tiếng càng ít trễ, nếu nghe rè hãy tăng lên 256/512"
                      className="io4d-sel !py-1 text-[7.3px] font-mono-tech text-cyan-200"
                    >
                      {AUDIO_BUFFER_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          Buf: {opt.label}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="USB Channel Split Mode"
                      disabled={audioBusy}
                      value={winSplitMode}
                      onChange={(e) => onChangeWinSplitMode(e.target.value as WinSoundcardMode)}
                      className="io4d-sel !py-1 text-[7.3px] font-mono-tech text-amber-300"
                    >
                      <option value="STEREO_SPLIT">Split L/R → 2CH</option>
                      <option value="MULTI_CH">Multi-CH (1..8)</option>
                      <option value="MONO">Mono 1→1</option>
                    </select>
                    <button
                      type="button"
                      onClick={onToggleMuteDefaultOut}
                      aria-pressed={muteDefaultOut}
                      title="Tắt loa mặc định hệ thống khi xuất qua Soundcard ngoài"
                      className={`io4d-btn3d io4d-btn-dark px-2.5 py-1 text-[7.3px] whitespace-nowrap shrink-0 ${
                        muteDefaultOut ? 'is-toggle-on text-amber-200' : 'text-slate-200'
                      }`}
                    >
                      {muteDefaultOut ? '🔇 Tắt loa máy' : '🔈 Loa máy ON'}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {onQuickLowLatency && (
                      <button
                        type="button"
                        disabled={audioBusy}
                        onClick={onQuickLowLatency}
                        title="Tự chọn Profile + Buffer trễ thấp an toàn theo đúng Soundcard đang kết nối và khởi động lại DSP giữ nguyên cổng IN/OUT"
                        className={`io4d-btn3d io4d-btn-green px-2.5 py-1 text-[7.3px] whitespace-nowrap shrink-0 ${audioBusy ? 'opacity-60 cursor-wait' : ''}`}
                      >
                        ⚡ Giảm trễ ngay
                      </button>
                    )}
                    {audioTelemetry.pendingRestart && onApplyAudioLatencyNow && (
                      <button
                        type="button"
                        disabled={audioBusy}
                        onClick={onApplyAudioLatencyNow}
                        title="Khởi động lại AudioContext với Profile/Buffer mới và tự nối lại toàn bộ Soundcard đang bật"
                        className={`io4d-btn3d io4d-btn-dark px-2.5 py-1 text-[7.3px] text-amber-200 border border-amber-400/70 whitespace-nowrap shrink-0 animate-pulse ${audioBusy ? 'opacity-60 cursor-wait' : ''}`}
                      >
                        ↻ Áp dụng ngay
                      </button>
                    )}
                    {micPermission !== 'granted' && (
                      <button
                        type="button"
                        disabled={audioBusy}
                        onClick={onUnlockAndScanDevices}
                        className={`io4d-btn3d io4d-btn-dark px-2.5 py-1 text-[7.3px] text-amber-200 whitespace-nowrap shrink-0 ${audioBusy ? 'opacity-60 cursor-wait' : ''}`}
                      >
                        Cấp quyền Mic
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onToggleAutoHotplug}
                      aria-pressed={autoHotplug}
                      className={`io4d-btn3d io4d-btn-dark px-2.5 py-1 text-[7.3px] whitespace-nowrap shrink-0 ${
                        autoHotplug ? 'is-toggle-on text-emerald-200' : 'text-slate-300'
                      }`}
                    >
                      Hotplug {autoHotplug ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={onOpenWinSoundSettings}
                      className="io4d-btn3d io4d-btn-dark px-2.5 py-1 text-[7.3px] text-sky-200 whitespace-nowrap shrink-0"
                    >
                      {isMacHost ? 'Audio MIDI' : 'Win Sound'}
                    </button>
                    {onUseBuiltInMic && (
                      <button
                        type="button"
                        disabled={audioBusy}
                        onClick={onUseBuiltInMic}
                        title="Dùng trực tiếp micro của điện thoại, iPad hoặc máy tính đưa vào CH01 (không cần soundcard USB) — nên đeo tai nghe để tránh hú"
                        className={`io4d-btn3d io4d-btn-dark px-2.5 py-1 text-[7.3px] text-cyan-200 border border-cyan-400/50 whitespace-nowrap shrink-0 ${audioBusy ? 'opacity-60 cursor-wait' : ''}`}
                      >
                        🎤 Mic máy
                      </button>
                    )}
                    <PWAInstallButton />
                  </div>
                </div>

                {/* Custom user-adjustable latency slider */}
                {onChangeCustomLatencyMs && (() => {
                  const sliderVal =
                    customLatencyMs !== null
                      ? customLatencyMs
                      : Math.max(0.5, Math.min(40, audioTelemetry.targetLatencyMs ?? 2.7));
                  const sr = audioTelemetry.sampleRate || 48000;
                  const estSmp = Math.max(24, Math.round((sliderVal / 1000) * sr));
                  const quickPresets: { ms: number | null; label: string }[] = [
                    { ms: 0.7, label: '0.7ms' },
                    { ms: 1.3, label: '1.3ms' },
                    { ms: 2.7, label: '2.7ms' },
                    { ms: 5.3, label: '5.3ms' },
                    { ms: 10.0, label: '10ms' },
                    { ms: null, label: 'Auto' },
                  ];
                  return (
                    <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-800/70 text-[6.9px] font-mono-tech">
                      <span className="text-slate-300 font-bold whitespace-nowrap">
                        Tuỳ chỉnh độ trễ:
                      </span>
                      <input
                        type="range"
                        aria-label="Độ trễ tuỳ chỉnh (ms)"
                        disabled={audioBusy}
                        min={0.5}
                        max={40}
                        step={0.1}
                        value={sliderVal}
                        onChange={(e) => onChangeCustomLatencyMs(Number(e.target.value))}
                        className="flex-1 min-w-[110px] max-w-[240px] accent-emerald-400 cursor-pointer"
                      />
                      <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-emerald-500/40 text-emerald-300 font-extrabold tabular-nums whitespace-nowrap">
                        {customLatencyMs !== null ? `${sliderVal.toFixed(1)}ms (~${estSmp} smp)` : `Auto (${sliderVal.toFixed(1)}ms)`}
                      </span>
                      <div className="flex flex-wrap items-center gap-1">
                        {quickPresets.map((p) => {
                          const isAct =
                            p.ms === null
                              ? customLatencyMs === null
                              : customLatencyMs !== null && Math.abs(customLatencyMs - p.ms) < 0.06;
                          return (
                            <button
                              key={p.label}
                              type="button"
                              disabled={audioBusy}
                              onClick={() => onChangeCustomLatencyMs(p.ms)}
                              className={`io4d-chip text-[6.3px] !py-[1px] !px-1.5 tabular-nums ${
                                isAct ? '!border-emerald-400/70 !text-emerald-200 !bg-emerald-950/60' : ''
                              }`}
                            >
                              {p.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                {/* Real measured latency telemetry strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/70 text-[6.9px] font-mono-tech tabular-nums">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`px-1.5 py-0.5 rounded border font-extrabold ${latBarCls}`}>
                      ĐỘ TRỄ: {latHealth.label} · {audioTelemetry.baseLatencyMs}ms
                    </span>
                    <span className="text-slate-300">
                      In/Core <b className="text-sky-200">{inMs}ms</b>
                    </span>
                    <span className="text-slate-500">+</span>
                    <span className="text-slate-300">
                      Out <b className="text-cyan-200">{outMs}ms</b>
                    </span>
                    <span className="text-slate-500">·</span>
                    <span className="text-slate-300">
                      Buf <b className="text-emerald-200">~{audioTelemetry.bufferFrames ?? 256} smp</b>
                    </span>
                    {audioTelemetry.streamLatencyMs != null && (
                      <>
                        <span className="text-slate-500">·</span>
                        <span className="text-slate-300">
                          USB <b className="text-amber-200">{audioTelemetry.streamLatencyMs}ms</b>
                        </span>
                      </>
                    )}
                    <span className="text-slate-500">·</span>
                    <span className="text-slate-400">
                      {audioTelemetry.latencyMeasured ? 'Đo trực tiếp từ AudioContext' : 'Ước tính (chờ bật DSP)'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {audioTelemetry.sampleRateMismatch && (
                      <span className="text-amber-300 font-bold">
                        ⚠ Lệch {(audioTelemetry.inputSampleRate ?? 0) / 1000}kHz ≠ {audioTelemetry.sampleRate / 1000}kHz
                      </span>
                    )}
                    {audioTelemetry.pendingRestart && (
                      <span className="text-amber-200 font-bold">
                        ● Chờ áp dụng cấu hình mới
                      </span>
                    )}
                    {!audioTelemetry.pendingRestart && hasActiveDevices && activeOutCount > 0 && (
                      <span
                        className="text-slate-400 hidden xl:inline"
                        title="Cổng setSinkId tạo thêm 1 bộ đệm phụ. Nếu cần trễ thấp nhất khi dùng 1 Soundcard, đặt làm Default Output trong hệ điều hành."
                      >
                        Mẹo: Default Out trực tiếp giảm thêm trễ
                      </span>
                    )}
                    {onRefreshAudioTelemetry && (
                      <button
                        type="button"
                        onClick={onRefreshAudioTelemetry}
                        className="io4d-chip text-[6.4px] !py-[1px] !px-1.5"
                        title="Cập nhật lại thông số độ trễ trực tiếp từ AudioContext"
                      >
                        Đo lại
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Collapsible 4D Advanced Drawers Toggle Bar */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0 pt-0.5">
            <button
              type="button"
              onClick={() => toggleDrawer('network')}
              aria-expanded={openDrawer === 'network'}
              className={`io4d-btn3d io4d-btn-dark px-3 py-1 text-[7.5px] flex items-center gap-1.5 whitespace-nowrap ${
                openDrawer === 'network' ? 'is-toggle-on text-sky-200' : 'text-slate-200'
              }`}
            >
              <span
                className={`io4d-led !w-[6px] !h-[6px] ${netAnyConnected ? 'bg-emerald-400 io4d-led-blink-fast' : 'bg-slate-600'}`}
              />
              <span>MIDI / LAN / Wi-Fi OSC</span>
              <span className="text-[7px] opacity-80">{openDrawer === 'network' ? '▴' : '▾'}</span>
            </button>

            <button
              type="button"
              onClick={() => toggleDrawer('log')}
              aria-expanded={openDrawer === 'log'}
              className={`io4d-btn3d io4d-btn-dark px-3 py-1 text-[7.5px] flex items-center gap-1.5 whitespace-nowrap ${
                openDrawer === 'log' ? 'is-toggle-on text-sky-200' : 'text-slate-200'
              }`}
            >
              <span>Nhật ký ({hwState.packetLogs.length})</span>
              <span className="text-[7px] opacity-80">{openDrawer === 'log' ? '▴' : '▾'}</span>
            </button>
          </div>

          {/* Drawer 1: MIDI / LAN OSC / Wi-Fi WS OSC */}
          {openDrawer === 'network' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 shrink-0">
              {/* MIDI Card */}
              <div className="bg-[#080c14] border border-slate-800 rounded p-2 flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[8px] font-extrabold gap-1">
                  <span className="text-emerald-300 whitespace-nowrap">USB / MIDI</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={onScanMidi}
                      className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[7px] font-bold text-sky-300 whitespace-nowrap"
                    >
                      Quét MIDI
                    </button>
                    <button
                      type="button"
                      onClick={onToggleMidiLearn}
                      aria-pressed={hwState.midiLearnActive}
                      className={`px-1.5 py-0.5 rounded text-[7px] font-extrabold whitespace-nowrap ${
                        hwState.midiLearnActive ? 'bg-amber-400 text-black' : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {hwState.midiLearnActive ? 'LEARN ON' : 'LEARN'}
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-1 text-[7px] font-mono-tech text-slate-300">
                  <span className="truncate">
                    In:{hwState.midiInputs.length} · Out:{hwState.midiOutputs.length} · Map:{midiBindings.length}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <select
                      aria-label="Mục tiêu MIDI Learn"
                      value={midiLearnTarget}
                      onChange={(e) => onChangeMidiLearnTarget(e.target.value as 'fader' | 'mute' | 'pan')}
                      className="bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-[7px] text-amber-300"
                    >
                      <option value="fader">Fader</option>
                      <option value="mute">Mute</option>
                      <option value="pan">Pan</option>
                    </select>
                    {midiBindings.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowMidiList((v) => !v)}
                        className="px-1.5 py-0.5 rounded bg-slate-800 text-[7px] text-cyan-300"
                      >
                        {showMidiList ? 'Ẩn' : 'Xem'}
                      </button>
                    )}
                  </div>
                </div>
                {hwState.lastMidiCc && (
                  <div className="text-[7px] font-mono-tech text-amber-300 truncate">
                    CC cuối: {hwState.lastMidiCc}
                  </div>
                )}
                {showMidiList && midiBindings.length > 0 && (
                  <div className="border-t border-slate-800 pt-1 space-y-0.5 max-h-16 overflow-y-auto text-[7px] font-mono-tech">
                    {midiBindings.map((b, i) => (
                      <div key={`${b.midiChannel}-${b.cc}-${b.chId}-${b.target}-${i}`} className="flex items-center justify-between text-slate-300">
                        <span>
                          CC{b.cc} (Ch{b.midiChannel}) → CH{String(b.chId).padStart(2, '0')} {b.target.toUpperCase()}
                        </span>
                        <button
                          type="button"
                          onClick={() => onDeleteMidiBinding(i)}
                          className="text-rose-400 hover:text-rose-300 px-1"
                          aria-label={`Xóa gán MIDI CC${b.cc}`}
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={onClearMidiBindings}
                      className="text-[7px] text-rose-300 underline"
                    >
                      Xóa hết MIDI Map
                    </button>
                  </div>
                )}
                {onApplyMidiPreset && (
                  <div className="flex items-center gap-1 pt-1 border-t border-slate-800/80 flex-wrap">
                    <span className="text-[6.2px] text-slate-400 font-bold">Preset:</span>
                    {MIDI_CONTROLLER_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => onApplyMidiPreset(p.id)}
                        title={p.desc}
                        className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 hover:border-emerald-400 text-[6.5px] font-bold text-emerald-200 cursor-pointer"
                      >
                        {p.shortLabel}
                      </button>
                    ))}
                  </div>
                )}
                {onChangeSidechainKeyChId && (
                  <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-800/80 text-[6.5px] font-mono-tech">
                    <span className="text-amber-300 font-bold whitespace-nowrap">SC KEY:</span>
                    <select
                      aria-label="Kênh kích Sidechain Ducking"
                      value={sidechainKeyChId ?? ''}
                      onChange={(e) =>
                        onChangeSidechainKeyChId(e.target.value ? Number(e.target.value) : null)
                      }
                      className="bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-[6.5px] text-slate-200 min-w-0 flex-1"
                    >
                      <option value="">Auto Vocal</option>
                      {channels
                        .filter((c) => c.kind === 'input')
                        .slice(0, 16)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.code} · {c.name}
                          </option>
                        ))}
                    </select>
                    {onChangeDuckDepthDb && (
                      <select
                        aria-label="Độ giảm Sidechain Ducking"
                        value={duckDepthDb}
                        onChange={(e) => onChangeDuckDepthDb(Number(e.target.value))}
                        className="bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-[6.5px] text-amber-200 shrink-0"
                      >
                        {[3, 6, 9, 10, 12, 15, 18].map((db) => (
                          <option key={db} value={db}>
                            -{db}dB
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
              </div>

              {/* LAN UDP OSC Card (X32 / M32 / XR12 / MR12 / XR18 / MR18) */}
              <div className="bg-[#080c14] border border-slate-800 rounded p-2 flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[8px] font-extrabold gap-1">
                  <span className="text-sky-300 whitespace-nowrap">LAN OSC · MIXER</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={onDownloadOscBridge}
                      title="Tải osc_bridge.js chạy Node.js trên máy kết nối mixer X32/M32/XR12/MR12"
                      className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[7px] font-bold text-amber-300 whitespace-nowrap"
                    >
                      ⬇ Bridge
                    </button>
                    <button
                      type="button"
                      onClick={onToggleLan}
                      disabled={lanStatus === 'connecting'}
                      className={`px-1.5 py-0.5 rounded text-[7px] font-extrabold whitespace-nowrap ${
                        lanStatus === 'connected'
                          ? 'bg-sky-500 text-black'
                          : lanStatus === 'connecting'
                            ? 'bg-amber-500 text-black'
                            : lanStatus === 'error'
                              ? 'bg-rose-600 text-white'
                              : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {lanStatus === 'connected'
                        ? `ON ${hwState.lanLatencyMs ? `${hwState.lanLatencyMs}ms` : ''}`
                        : lanStatus === 'connecting'
                          ? 'Đang thử...'
                          : 'Kết nối'}
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-1 flex-wrap">
                  {MIXER_OSC_PROFILES.map((prof) => {
                    const isSelected = selectedOscProfile === prof.id && hwState.lanPort === prof.udpPort;
                    return (
                      <button
                        key={prof.id}
                        type="button"
                        onClick={() => {
                          setSelectedOscProfile(prof.id);
                          onUpdateHwState({
                            lanPort: prof.udpPort,
                            lanIp: hwState.lanIp?.trim() ? hwState.lanIp : prof.defaultApIp,
                          });
                        }}
                        title={`${prof.label} — ${prof.desc}`}
                        className={`px-1.5 py-0.5 rounded border text-[6.3px] font-bold cursor-pointer whitespace-nowrap ${
                          isSelected
                            ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                            : 'bg-slate-900 border-slate-700 text-slate-400 hover:border-sky-500/60 hover:text-slate-200'
                        }`}
                      >
                        {prof.shortLabel} ({prof.udpPort})
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    aria-label="LAN Mixer IP"
                    value={hwState.lanIp}
                    onChange={(e) => onUpdateHwState({ lanIp: e.target.value })}
                    placeholder={hwState.lanPort === 10024 ? '192.168.1.1 (XR/MR)' : '192.168.1.50 (X32/M32)'}
                    className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded px-2 py-0.5 text-[7.5px] font-mono-tech text-white"
                  />
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    aria-label="LAN OSC Port"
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
                    className="w-16 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[7.5px] font-mono-tech text-sky-300"
                  />
                </div>
                <div className="text-[6.2px] font-mono-tech text-slate-400 truncate">
                  {hwState.lanPort === 10024
                    ? 'XR12/MR12/XR18/MR18 · UDP 10024 · AP mặc định 192.168.1.1'
                    : 'X32/M32/M32R · UDP 10023 · 32CH / 16 Bus / 6 MTX'}
                </div>
                {hwState.lanError && (
                  <div className="text-[7px] font-mono-tech text-amber-300 truncate" title={hwState.lanError}>
                    {hwState.lanError}
                  </div>
                )}
              </div>

              {/* Wi-Fi WebSocket OSC Card */}
              <div className="bg-[#080c14] border border-slate-800 rounded p-2 flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[8px] font-extrabold gap-1">
                  <span className="text-purple-300 whitespace-nowrap">WI-FI WS OSC</span>
                  <div className="flex items-center gap-1">
                    <label className="flex items-center gap-1 text-[7px] text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hwState.wifiAutoReconnect}
                        onChange={(e) => onUpdateHwState({ wifiAutoReconnect: e.target.checked })}
                        className="accent-purple-400"
                      />
                      Auto
                    </label>
                    <button
                      type="button"
                      onClick={onToggleWifi}
                      className={`px-1.5 py-0.5 rounded text-[7px] font-extrabold whitespace-nowrap ${
                        wifiStatus === 'connected'
                          ? 'bg-emerald-500 text-black'
                          : wifiStatus === 'connecting'
                            ? 'bg-amber-500 text-black'
                            : wifiStatus === 'error'
                              ? 'bg-rose-600 text-white'
                              : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {wifiStatus === 'connected'
                        ? `ON ${hwState.wifiLatencyMs ? `${hwState.wifiLatencyMs}ms` : ''}`
                        : wifiStatus === 'connecting'
                          ? 'Đang nối...'
                          : 'Kết nối'}
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  aria-label="Wi-Fi WebSocket Host"
                  value={hwState.wifiHost}
                  onChange={(e) => onUpdateHwState({ wifiHost: e.target.value })}
                  placeholder="ws://192.168.1.50:8080"
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-0.5 text-[7.5px] font-mono-tech text-white"
                />
                {hwState.wifiError && (
                  <div className="text-[7px] font-mono-tech text-amber-300 truncate" title={hwState.wifiError}>
                    {hwState.wifiError}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Drawer 2: Live Packet Log */}
          {openDrawer === 'log' && (
            <div className="bg-[#04060a] border border-slate-800 rounded p-2 max-h-[120px] flex flex-col shrink-0">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[7.5px] font-bold text-slate-400 uppercase">
                  Nhật ký Audio I/O, MIDI &amp; OSC
                </span>
                {onClearPacketLogs && hwState.packetLogs.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearPacketLogs}
                    className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[7px] font-bold text-slate-300"
                  >
                    Xóa Log
                  </button>
                )}
              </div>
              <div className="flex-1 overflow-y-auto space-y-0.5 font-mono-tech text-[7.5px]">
                {hwState.packetLogs.length === 0 ? (
                  <div className="text-slate-500">Chưa có sự kiện nào.</div>
                ) : (
                  hwState.packetLogs.slice(0, 12).map((p) => (
                    <div key={p.id} className="flex items-center gap-2 text-slate-300">
                      <span className="text-slate-500 shrink-0">{p.ts}</span>
                      <span className={p.dir === 'TX' ? 'text-sky-400 shrink-0' : 'text-emerald-400 shrink-0'}>
                        {p.dir}
                      </span>
                      <span className="text-amber-300 shrink-0">[{p.transport}]</span>
                      <span className="truncate">{p.msg}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 2: SHOW & SCENES */}
      {subTab === 'scenes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 flex-1 min-h-0">
          {/* Left: Show File Export / Import & Reset */}
          <div className="lg:col-span-4 bg-[#080c14] border border-slate-800 rounded-md p-2.5 flex flex-col gap-2">
            <div className="flex items-center gap-2 text-[9px] font-extrabold text-emerald-300 uppercase border-b border-slate-800 pb-1.5">
              <img
                src={APP_LOGO_URL}
                alt="HTNpro"
                className="w-6 h-6 object-contain drop-shadow-[0_0_6px_rgba(56,189,248,0.45)] shrink-0"
              />
              <span>File Show (.JSON)</span>
            </div>
            <button
              type="button"
              onClick={onExportShow}
              className="hw-btn py-2 rounded text-[8.5px] font-extrabold text-emerald-300"
            >
              💾 Lưu toàn bộ Show
            </button>
            <label className="hw-btn py-2 rounded text-[8.5px] font-extrabold text-sky-300 text-center cursor-pointer flex items-center justify-center">
              📂 Nạp Show (.JSON)
              <input
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onImportShowFile(f);
                  e.currentTarget.value = '';
                }}
              />
            </label>
            <p className="text-[7.5px] text-slate-400 leading-relaxed">
              Bao gồm 32 kênh, Matrix MR32, FX1–8, EQ 15-Band, Pro-Q và cấu hình Soundcard.
            </p>
            {onResetConsole && (
              <div className="mt-auto border-t border-slate-800 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    if (!confirmReset) {
                      setConfirmReset(true);
                      if (confirmResetTimerRef.current) clearTimeout(confirmResetTimerRef.current);
                      confirmResetTimerRef.current = setTimeout(() => {
                        confirmResetTimerRef.current = null;
                        setConfirmReset(false);
                      }, 3200);
                    } else {
                      if (confirmResetTimerRef.current) {
                        clearTimeout(confirmResetTimerRef.current);
                        confirmResetTimerRef.current = null;
                      }
                      setConfirmReset(false);
                      onResetConsole();
                    }
                  }}
                  className={`hw-btn w-full py-1.5 rounded text-[7.5px] font-extrabold whitespace-nowrap ${
                    confirmReset ? 'active-red' : 'text-rose-300'
                  }`}
                >
                  {confirmReset ? 'XÁC NHẬN RESET?' : '↺ INIT CONSOLE'}
                </button>
              </div>
            )}
          </div>

          {/* Right: Scene Recall Scope & 8 Show Scenes */}
          <div className="lg:col-span-8 bg-[#080c14] border border-slate-800 rounded-md p-2.5 flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-800 pb-1.5">
              <span className="text-[9px] font-extrabold text-amber-300 uppercase">
                Scenes · <span className="text-emerald-300">{savedSceneSlots.length}/8 đã lưu</span>
              </span>
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    ['faders', 'Faders'],
                    ['eq', 'EQ'],
                    ['dynamics', 'Dyn'],
                    ['fxRouting', 'FX/Route'],
                    ['preampNames', 'Preamp'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => onToggleRecallScope(k)}
                    aria-pressed={recallScope[k]}
                    className={`hw-btn px-2 py-0.5 rounded text-[7px] font-bold ${
                      recallScope[k] ? 'active-blue' : 'opacity-55'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((slot) => {
                const hasSaved = savedSceneSlots.includes(slot);
                const isCur = currentSceneSlot === slot;
                const sTitle = sceneNames[slot] || `Scene ${slot}`;
                return (
                  <button
                    key={slot}
                    type="button"
                    onClick={() => onLoadScene(slot)}
                    aria-pressed={isCur}
                    title={hasSaved ? `SC0${slot}: ${sTitle} (Đã lưu)` : `SC0${slot}: ${sTitle} (Trống)`}
                    className={`hw-btn py-2 px-1.5 rounded text-[8px] font-extrabold flex flex-col items-center gap-0.5 ${
                      isCur
                        ? 'active-blue'
                        : hasSaved
                          ? 'text-emerald-300 border-b-2 border-b-emerald-400'
                          : 'text-slate-400'
                    }`}
                  >
                    <span className="flex items-center gap-1">
                      {hasSaved && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
                      SC0{slot}
                    </span>
                    <span className="text-[7px] font-normal text-slate-300 truncate max-w-full">
                      {sTitle}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-800/80 mt-auto">
              <span className="text-[8px] font-mono-tech font-bold text-amber-300 shrink-0">
                SC0{currentSceneSlot}:
              </span>
              {onRenameScene && (
                <input
                  type="text"
                  maxLength={16}
                  aria-label={`Tên Scene SC0${currentSceneSlot}`}
                  placeholder={`Scene ${currentSceneSlot}`}
                  value={sceneNames[currentSceneSlot] ?? `Scene ${currentSceneSlot}`}
                  onChange={(e) => onRenameScene(currentSceneSlot, e.target.value)}
                  onBlur={(e) => {
                    const trimmed = e.target.value.replace(/\s+/g, ' ').trim().slice(0, 16);
                    onRenameScene(currentSceneSlot, trimmed || `Scene ${currentSceneSlot}`);
                  }}
                  className="flex-1 min-w-[120px] bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[8.5px] font-mono-tech font-bold text-amber-200"
                />
              )}
              <button
                type="button"
                onClick={onSaveScene}
                className="hw-btn px-3 py-1 rounded text-[8px] font-extrabold active-green shrink-0"
              >
                SAVE SC0{currentSceneSlot}
              </button>
              {onDuplicateScene && (
                <button
                  type="button"
                  disabled={savedSceneSlots.length >= 8}
                  onClick={onDuplicateScene}
                  title="Nhân bản Scene hiện tại sang slot trống kế tiếp"
                  className={`hw-btn px-2 py-1 rounded text-[7.5px] font-extrabold text-cyan-300 shrink-0 ${
                    savedSceneSlots.length >= 8 ? 'opacity-40 cursor-not-allowed' : ''
                  }`}
                >
                  NHÂN BẢN
                </button>
              )}
              {onDeleteScene && savedSceneSlots.includes(currentSceneSlot) && (
                <button
                  type="button"
                  onClick={() => onDeleteScene(currentSceneSlot)}
                  className="hw-btn px-2 py-1 rounded text-[7.5px] font-extrabold text-rose-300 shrink-0"
                >
                  XÓA
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
