import React, { useEffect, useState } from 'react';
import { audioEngine } from '../../audio/audioEngine';
import {
  APP_LOGO_URL,
  CHANNEL_INPUT_SOURCES,
  OUTPUT_BUS_TARGETS,
  STRIP_ICON_META,
} from '../../data/consolePresets';
import {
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
import { StripIconSvg } from '../StripIcons';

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
  winSplitMode: WinSoundcardMode;
  autoHotplug: boolean;
  muteDefaultOut: boolean;
  audioTelemetry: {
    sampleRate: number;
    baseLatencyMs: number;
    state?: string;
    activeInputCount: number;
    activeOutputCount: number;
    workletActive?: boolean;
    setSinkIdSupported?: boolean;
    midiSupported?: boolean;
    defaultOutputMuted?: boolean;
  };
  midiBindings: MidiBinding[];
  midiLearnTarget: 'fader' | 'mute' | 'pan';
  onChangeMidiLearnTarget: (target: 'fader' | 'mute' | 'pan') => void;
  onDeleteMidiBinding: (idx: number) => void;
  onClearMidiBindings: () => void;
  onResumeAudio: () => void;
  onToggleMuteDefaultOut: () => void;
  onTestOutputDevice: (deviceId: string, label: string) => void;
  onUpdateHwState: (patch: Partial<HwConnectionState>) => void;
  onDownloadOscBridge: () => void;
  onChangeWinAudioProfile: (profile: WinAudioProfile) => void;
  onChangeWinSplitMode: (mode: WinSoundcardMode) => void;
  onToggleAutoHotplug: () => void;
  onOpenWinSoundSettings: () => void;
  onScanUsbDevices: () => void;
  onUnlockAndScanDevices: () => void;
  onSelectAudioDeviceId: (deviceId: string) => void;
  onConnectSoundcardInput: (deviceId: string, label: string, chId: number) => void;
  onAutoConnectSoundcardPair: () => void;
  onDisconnectAllSoundcards: () => void;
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

const PRESET_SWATCHES: { color: ScribbleColor; hex: string; label: string }[] = [
  { color: 'blue', hex: '#2563eb', label: 'Xanh dương' },
  { color: 'cyan', hex: '#06b6d4', label: 'Cyan' },
  { color: 'amber', hex: '#f59e0b', label: 'Vàng hổ phách' },
  { color: 'purple', hex: '#8b5cf6', label: 'Tím' },
  { color: 'green', hex: '#22c55e', label: 'Xanh lá' },
  { color: 'red', hex: '#ef4444', label: 'Đỏ' },
];

const EXTRA_HEX_SWATCHES = ['#ec4899', '#f97316', '#84cc16', '#14b8a6'];

export const SetupView: React.FC<SetupViewProps> = ({
  initialSubTab = 'connect',
  subTabSignal = 0,
  channels,
  channel: ch,
  licenseActivated,
  hwState,
  audioDevices,
  outputDevices,
  multiInputRoutes,
  multiOutputRoutes,
  selectedAudioDeviceId,
  usbAudioActive,
  winAudioProfile,
  winSplitMode,
  autoHotplug,
  muteDefaultOut,
  audioTelemetry,
  midiBindings,
  midiLearnTarget,
  onChangeMidiLearnTarget,
  onDeleteMidiBinding,
  onClearMidiBindings,
  onResumeAudio,
  onToggleMuteDefaultOut,
  onTestOutputDevice,
  onUpdateHwState,
  onDownloadOscBridge,
  onChangeWinAudioProfile,
  onChangeWinSplitMode,
  onToggleAutoHotplug,
  onOpenWinSoundSettings,
  onScanUsbDevices,
  onUnlockAndScanDevices,
  onSelectAudioDeviceId,
  onConnectSoundcardInput,
  onAutoConnectSoundcardPair,
  onDisconnectAllSoundcards,
  onScanMidi,
  onToggleMidiLearn,
  onToggleMultiInput,
  onChangeMultiInputChannel,
  onToggleMultiOutput,
  onChangeMultiOutputBus,
  onRoutePreferredKind,
  onToggleLan,
  onToggleWifi,
  onOpenHwModal,
  onClearPacketLogs,
  onSelectChannel,
  onSetChannelInputSource,
  onAssignDeviceToChannel,
  onUploadFileToChannel,
  onRenameChannel,
  onSetPresetColor,
  onSetCustomColor,
  onSetIcon,
  onExportShow,
  onImportShowFile,
  onCopyChannel,
  onPasteChannel,
  hasCopiedChannel,
  recallScope,
  currentSceneSlot,
  savedSceneSlots = [],
  sceneNames = {},
  onToggleRecallSafe,
  onToggleRecallScope,
  onLoadScene,
  onSaveScene,
  onRenameScene,
  onDeleteScene,
  onDuplicateScene,
  onResetConsole,
  onApplyStripPreset,
}) => {
  const [subTab, setSubTab] = useState<SetupSubTab>(initialSubTab);
  const [bankPage, setBankPage] = useState<'1-16' | '17-32'>(ch.id >= 17 && ch.id <= 32 ? '17-32' : '1-16');
  const [confirmReset, setConfirmReset] = useState(false);
  const [quickInChId, setQuickInChId] = useState<number>(ch.id <= 32 ? ch.id : 1);
  const [selectedOutDeviceId, setSelectedOutDeviceId] = useState<string>('');
  const [quickOutBus, setQuickOutBus] = useState<OutputBusTarget>('MAIN_LR');
  const [micPermission, setMicPermission] = useState<'granted' | 'prompt' | 'denied' | 'unknown'>('unknown');
  const [liveInSignalMap, setLiveInSignalMap] = useState<Record<number, number>>({});
  const [showMidiList, setShowMidiList] = useState(false);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab, subTabSignal]);

  useEffect(() => {
    if (ch.id >= 1 && ch.id <= 32) {
      setQuickInChId(ch.id);
    }
  }, [ch.id]);

  useEffect(() => {
    if (!selectedAudioDeviceId && audioDevices[0]?.deviceId) {
      onSelectAudioDeviceId(audioDevices[0].deviceId);
    }
  }, [audioDevices, selectedAudioDeviceId, onSelectAudioDeviceId]);

  useEffect(() => {
    if (!selectedOutDeviceId && outputDevices[0]?.deviceId) {
      setSelectedOutDeviceId(outputDevices[0].deviceId);
    } else if (
      selectedOutDeviceId &&
      outputDevices.length > 0 &&
      !outputDevices.some((d) => d.deviceId === selectedOutDeviceId)
    ) {
      setSelectedOutDeviceId(outputDevices[0].deviceId);
    }
  }, [outputDevices, selectedOutDeviceId]);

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

  // Live RMS signal indicator for active soundcard input routes
  const activeInputRoutes = multiInputRoutes.filter((r) => r.enabled);
  useEffect(() => {
    if (subTab !== 'connect' || activeInputRoutes.length === 0) return;
    const id = setInterval(() => {
      const next: Record<number, number> = {};
      activeInputRoutes.forEach((r) => {
        next[r.chId] = Math.round(audioEngine.getChannelSignalDb(r.chId));
      });
      setLiveInSignalMap(next);
    }, 180);
    return () => clearInterval(id);
  }, [subTab, activeInputRoutes]);

  const inputChannels = channels.filter((c) => c.kind === 'input');
  const visibleChannels = inputChannels.filter((c) =>
    bankPage === '1-16' ? c.id >= 1 && c.id <= 16 : c.id >= 17 && c.id <= 32,
  );

  const effectiveOutDevices: ScannedOutputDevice[] = outputDevices;

  const activeInCount = activeInputRoutes.length;
  const activeOutCount = multiOutputRoutes.filter((r) => r.enabled).length;

  const effectiveInDev =
    audioDevices.find((d) => d.deviceId === selectedAudioDeviceId) || audioDevices[0] || null;
  const effectiveInRoute = effectiveInDev
    ? multiInputRoutes.find((r) => r.deviceId === effectiveInDev.deviceId)
    : undefined;
  const isQuickInConnected = Boolean(effectiveInRoute?.enabled);

  const effectiveOutDev =
    outputDevices.find((d) => d.deviceId === selectedOutDeviceId) || outputDevices[0] || null;
  const effectiveOutRoute = effectiveOutDev
    ? multiOutputRoutes.find((r) => r.deviceId === effectiveOutDev.deviceId)
    : undefined;
  const isQuickOutConnected = Boolean(effectiveOutRoute?.enabled);

  const isMacHost =
    typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent || '');
  const hasDesktopBridge = typeof window !== 'undefined' && Boolean(window.htnproxDesktop?.isDesktop);
  const mediaApiSupported =
    typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.enumerateDevices);

  const lanStatus = hwState.lanStatus ?? (hwState.lanConnected ? 'connected' : 'disconnected');
  const wifiStatus = hwState.wifiStatus ?? (hwState.wifiConnected ? 'connected' : 'disconnected');

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-1.5 overflow-y-auto pr-1">
      {/* Persistent Unified Header + Live Metrics + Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-800 pb-1 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-extrabold text-amber-300 uppercase whitespace-nowrap">
            Setup &amp; Kết Nối I/O • {ch.code} ({ch.name})
          </span>
          <span
            className={`px-1.5 py-0.5 rounded text-[7px] font-mono-tech font-extrabold whitespace-nowrap tabular-nums ${
              usbAudioActive || activeInCount > 0 || activeOutCount > 0
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'bg-slate-800 text-slate-300'
            }`}
          >
            IN:{activeInCount} • OUT:{activeOutCount} • {Math.round(audioTelemetry.sampleRate / 1000)}kHz / {audioTelemetry.baseLatencyMs}ms
          </span>
          <span className="text-[7px] font-mono-tech text-slate-400 whitespace-nowrap">
            {licenseActivated ? 'PRO OK' : 'DEMO'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {audioTelemetry.state === 'suspended' && (
            <button
              type="button"
              onClick={onResumeAudio}
              className="hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold active-green whitespace-nowrap shrink-0"
              title="Đánh thức AudioContext đang tạm ngủ"
            >
              ▶ Bật DSP
            </button>
          )}
          <button
            type="button"
            onClick={onAutoConnectSoundcardPair}
            className="hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold active-green whitespace-nowrap shrink-0"
            title="Tự động nhận diện & kết nối Soundcard USB thật đang cắm cho cả Input & Output"
          >
            ⚡ Kết nối nhanh Soundcard
          </button>
          <button
            type="button"
            onClick={() => {
              onScanUsbDevices();
              onScanMidi();
            }}
            className="hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold text-sky-300 whitespace-nowrap shrink-0"
          >
            🔍 Quét Audio + MIDI
          </button>
          <button
            type="button"
            onClick={onUnlockAndScanDevices}
            className="hw-btn px-2 py-0.5 rounded text-[7.5px] font-bold text-amber-300 whitespace-nowrap shrink-0"
          >
            Cấp quyền Mic
          </button>
          <button
            type="button"
            onClick={onOpenHwModal}
            className="hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold text-cyan-300 whitespace-nowrap shrink-0"
          >
            I/O Manager
          </button>
        </div>
      </div>

      {/* Unified Sub-Tab Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 shrink-0">
        <div className="flex items-center gap-1" role="tablist" aria-label="Setup & Connectivity Sections">
          {(
            [
              ['connect', '🔌 Kết nối & Soundcard'],
              ['channels', '🎛 Kênh & Input CH1–32'],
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
                className={`hw-btn px-2.5 py-1 rounded text-[7.5px] font-extrabold whitespace-nowrap shrink-0 ${
                  active ? 'active-blue' : 'text-slate-300'
                }`}
              >
                {lbl}
              </button>
            );
          })}
        </div>

        {(usbAudioActive || activeInCount > 0 || activeOutCount > 0) && (
          <button
            type="button"
            onClick={onDisconnectAllSoundcards}
            className="hw-btn px-2 py-0.5 rounded text-[7px] font-extrabold active-red whitespace-nowrap shrink-0"
          >
            ⏹ Ngắt tất cả Soundcard
          </button>
        )}
      </div>

      {/* SUB-TAB 1: CONNECTIVITY & SOUNDCARD */}
      {subTab === 'connect' && (
        <div className="flex-1 min-h-0 flex flex-col gap-1.5">
          {/* Quick Soundcard Direct Connect */}
          <div className="bg-[#080d17] border border-emerald-500/35 rounded p-1.5 flex flex-col gap-1.5 shrink-0">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-1.5">
              {/* Quick IN */}
              <div className="flex items-center gap-1 bg-slate-950/90 border border-slate-800 rounded px-1.5 py-1">
                <span className="text-[7px] font-extrabold text-amber-300 shrink-0">IN:</span>
                <select
                  aria-label="Chọn Soundcard Input"
                  value={effectiveInDev?.deviceId || ''}
                  onChange={(e) => onSelectAudioDeviceId(e.target.value)}
                  className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[7.5px] font-mono-tech text-sky-200"
                >
                  {audioDevices.length === 0 ? (
                    <option value="">-- Chưa có Soundcard IN đang cắm --</option>
                  ) : (
                    audioDevices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        [{d.driverKind}{d.usbVidPid ? ` ${d.usbVidPid}` : ''}] {d.shortLabel}
                      </option>
                    ))
                  )}
                </select>
                <select
                  aria-label="Kênh Soundcard Input"
                  value={quickInChId}
                  onChange={(e) => setQuickInChId(Number(e.target.value))}
                  className="bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-[7px] font-mono-tech font-bold text-amber-300 shrink-0"
                >
                  {inputChannels.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    if (!effectiveInDev) {
                      onAutoConnectSoundcardPair();
                      return;
                    }
                    if (isQuickInConnected) {
                      onToggleMultiInput(
                        effectiveInDev.deviceId,
                        effectiveInDev.shortLabel,
                        effectiveInRoute?.chId ?? quickInChId,
                        false,
                      );
                    } else {
                      onConnectSoundcardInput(effectiveInDev.deviceId, effectiveInDev.shortLabel, quickInChId);
                    }
                  }}
                  className={`hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold whitespace-nowrap shrink-0 ${
                    isQuickInConnected ? 'active-red' : 'active-green'
                  }`}
                >
                  {isQuickInConnected ? '⏹ Ngắt IN' : '🔌 Kết nối IN'}
                </button>
              </div>

              {/* Quick OUT */}
              <div className="flex items-center gap-1 bg-slate-950/90 border border-slate-800 rounded px-1.5 py-1">
                <span className="text-[7px] font-extrabold text-emerald-300 shrink-0">OUT:</span>
                <select
                  aria-label="Chọn Soundcard Output"
                  value={effectiveOutDev?.deviceId || ''}
                  onChange={(e) => setSelectedOutDeviceId(e.target.value)}
                  className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[7.5px] font-mono-tech text-emerald-200"
                >
                  {outputDevices.length === 0 ? (
                    <option value="">-- Chưa có Soundcard OUT đang cắm --</option>
                  ) : (
                    outputDevices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        [OUT{d.usbVidPid ? ` ${d.usbVidPid}` : ''}] {d.shortLabel}
                      </option>
                    ))
                  )}
                </select>
                <select
                  aria-label="Bus Soundcard Output"
                  value={quickOutBus}
                  onChange={(e) => setQuickOutBus(e.target.value as OutputBusTarget)}
                  className="bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-[7px] font-mono-tech font-bold text-sky-300 shrink-0"
                >
                  {OUTPUT_BUS_TARGETS.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    if (!effectiveOutDev) {
                      onUnlockAndScanDevices();
                      return;
                    }
                    onToggleMultiOutput(
                      effectiveOutDev.deviceId,
                      effectiveOutDev.shortLabel,
                      effectiveOutRoute?.bus ?? quickOutBus,
                      !isQuickOutConnected,
                    );
                  }}
                  className={`hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold whitespace-nowrap shrink-0 ${
                    isQuickOutConnected ? 'active-red' : 'active-blue'
                  }`}
                >
                  {isQuickOutConnected ? '⏹ Ngắt OUT' : '🔊 Kết nối OUT'}
                </button>
              </div>
            </div>

            {/* Audio Profile, Split Mode, Diagnostics & Default Speaker Mute */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-800/80 pt-1">
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[7px] font-extrabold text-sky-300 uppercase">Driver:</span>
                <select
                  aria-label="Audio Driver Profile"
                  value={winAudioProfile}
                  onChange={(e) => onChangeWinAudioProfile(e.target.value as WinAudioProfile)}
                  className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[7px] font-mono-tech font-bold text-emerald-300"
                >
                  <option value="WASAPI_48K">WASAPI Raw 48kHz</option>
                  <option value="LOW_LATENCY">Low-Latency 48kHz</option>
                  <option value="WASAPI_44K">Sync 44.1kHz (USB 1.1)</option>
                </select>
                <select
                  aria-label="USB Channel Split Mode"
                  value={winSplitMode}
                  onChange={(e) => onChangeWinSplitMode(e.target.value as WinSoundcardMode)}
                  className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[7px] font-mono-tech font-bold text-amber-300"
                >
                  <option value="STEREO_SPLIT">Split L/R → 2CH</option>
                  <option value="MULTI_CH">Multi-CH (1..8)</option>
                  <option value="MONO">1→1 Mono</option>
                </select>
                <button
                  type="button"
                  onClick={onToggleMuteDefaultOut}
                  aria-pressed={muteDefaultOut}
                  title="Tắt loa mặc định hệ thống khi đang xuất qua Soundcard ngoài để tránh phát trùng tiếng"
                  className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-bold whitespace-nowrap shrink-0 ${
                    muteDefaultOut ? 'active-yellow' : 'text-slate-300'
                  }`}
                >
                  {muteDefaultOut ? '🔇 Đã tắt Loa Mặc Định' : '🔈 Loa Mặc Định ON'}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={onToggleAutoHotplug}
                  aria-pressed={autoHotplug}
                  className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold whitespace-nowrap shrink-0 ${
                    autoHotplug ? 'active-green' : 'text-slate-400'
                  }`}
                >
                  {autoHotplug ? '🔌 Hotplug ON' : '🔌 Hotplug OFF'}
                </button>
                <button
                  type="button"
                  onClick={onOpenWinSoundSettings}
                  className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-bold text-sky-300 whitespace-nowrap shrink-0"
                >
                  {isMacHost ? 'Audio MIDI Setup' : 'Win Sound (mmsys)'}
                </button>
              </div>
            </div>

            {/* Real Environment Diagnostics Strip */}
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-800/70 pt-1 text-[6.8px] font-mono-tech text-slate-300">
              <span className="text-slate-400 font-bold uppercase">Diagnostics:</span>
              <span className={mediaApiSupported ? 'text-emerald-300' : 'text-rose-300'}>
                {mediaApiSupported ? '✓ MediaDevices' : '✕ MediaDevices'}
              </span>
              <span
                className={
                  micPermission === 'granted'
                    ? 'text-emerald-300'
                    : micPermission === 'denied'
                      ? 'text-rose-300'
                      : 'text-amber-300'
                }
              >
                Mic: {micPermission.toUpperCase()}
              </span>
              <span className={audioTelemetry.setSinkIdSupported ? 'text-emerald-300' : 'text-amber-300'}>
                {audioTelemetry.setSinkIdSupported ? '✓ Multi-Out setSinkId' : '⚠ Default Out Only'}
              </span>
              <span className={audioTelemetry.midiSupported ? 'text-emerald-300' : 'text-slate-400'}>
                {audioTelemetry.midiSupported ? '✓ Web MIDI' : '— No MIDI API'}
              </span>
              <span className={hasDesktopBridge ? 'text-cyan-300' : 'text-sky-300'}>
                {hasDesktopBridge ? '✓ Desktop UDP OSC' : '✓ Server/WS OSC'}
              </span>
              <span
                className={
                  audioTelemetry.state === 'running'
                    ? 'text-emerald-300'
                    : audioTelemetry.state === 'suspended'
                      ? 'text-amber-300'
                      : 'text-slate-400'
                }
              >
                DSP: {(audioTelemetry.state || 'idle').toUpperCase()}
              </span>
            </div>
          </div>

          {/* Multi-Input & Multi-Output Simultaneous Routing */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-1.5 shrink-0">
            {/* Multi-Input Devices */}
            <div className="bg-[#080c14] border border-slate-800 rounded p-2 flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[8.5px] font-extrabold text-amber-300 uppercase">
                  Soundcard Input ({audioDevices.length} đang cắm)
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onScanUsbDevices()}
                    className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-bold text-sky-300 whitespace-nowrap"
                  >
                    Quét lại
                  </button>
                  <button
                    type="button"
                    onClick={() => onRoutePreferredKind('USB18')}
                    className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-bold text-emerald-300 whitespace-nowrap"
                  >
                    USB 1-8
                  </button>
                </div>
              </div>

              <div className="space-y-1 max-h-[112px] overflow-y-auto pr-0.5">
                {audioDevices.length === 0 ? (
                  <div className="text-[7.5px] font-mono-tech text-slate-400 bg-slate-950 border border-slate-800 rounded p-2">
                    Chưa có Soundcard Input nào đang cắm. Cắm Soundcard USB và nhấn <strong>🔍 Quét Audio + MIDI</strong> hoặc <strong>Cấp quyền Mic</strong>.
                  </div>
                ) : (
                  audioDevices.map((d, idx) => {
                    const route = multiInputRoutes.find((r) => r.deviceId === d.deviceId);
                    const enabled = Boolean(route?.enabled);
                    const targetChId = route?.chId ?? Math.min(32, idx + 1);
                    const sigDb = enabled ? liveInSignalMap[targetChId] ?? -96 : -96;
                    const sigPct = enabled ? Math.max(0, Math.min(100, Math.round(((sigDb + 66) / 60) * 100))) : 0;
                    return (
                      <div
                        key={d.deviceId || `in-${idx}`}
                        className={`flex items-center justify-between gap-1 rounded border px-1.5 py-1 ${
                          enabled ? 'bg-emerald-950/35 border-emerald-500/50' : 'bg-slate-950 border-slate-800'
                        }`}
                      >
                        <label className="flex items-center gap-1 min-w-0 flex-1 cursor-pointer">
                          <input
                            type="checkbox"
                            aria-label={`Bật Input ${d.shortLabel}`}
                            checked={enabled}
                            onChange={(e) =>
                              onToggleMultiInput(d.deviceId, d.shortLabel, targetChId, e.target.checked)
                            }
                            className="accent-emerald-400 shrink-0"
                          />
                          <span className="px-1 rounded bg-slate-800 text-[6.5px] font-mono-tech text-sky-300 shrink-0">
                            {d.driverKind}
                          </span>
                          {d.usbVidPid && (
                            <span className="px-1 rounded bg-amber-500/15 text-[6px] font-mono-tech text-amber-300 shrink-0">
                              {d.usbVidPid}
                            </span>
                          )}
                          <span className="text-[7.5px] font-bold text-slate-200 truncate">
                            {d.shortLabel}
                          </span>
                        </label>
                        {enabled && (
                          <div
                            className="w-8 h-1.5 bg-slate-900 rounded overflow-hidden shrink-0 border border-slate-700"
                            title={`Tín hiệu vào: ${sigDb} dBFS`}
                          >
                            <div
                              className="h-full bg-emerald-400"
                              style={{ width: `${sigPct}%` }}
                            />
                          </div>
                        )}
                        <select
                          aria-label={`Kênh cho Input ${d.shortLabel}`}
                          value={targetChId}
                          onChange={(e) =>
                            onChangeMultiInputChannel(d.deviceId, d.shortLabel, Number(e.target.value))
                          }
                          className="bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-[7px] font-mono-tech font-bold text-amber-300 shrink-0"
                        >
                          {inputChannels.map((ic) => (
                            <option key={ic.id} value={ic.id}>
                              {ic.code} {ic.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            onToggleMultiInput(d.deviceId, d.shortLabel, targetChId, !enabled)
                          }
                          className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold whitespace-nowrap shrink-0 ${
                            enabled ? 'active-green' : 'text-emerald-300'
                          }`}
                        >
                          {enabled ? '● LIVE' : 'Kết nối'}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Multi-Output Devices */}
            <div className="bg-[#080c14] border border-slate-800 rounded p-2 flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[8.5px] font-extrabold text-emerald-300 uppercase">
                  Audio Output ({activeOutCount} Active)
                </span>
                <span className="text-[7px] font-mono-tech text-slate-400">
                  {audioTelemetry.setSinkIdSupported ? 'Multi-Out Ready' : 'System Default Sink'}
                </span>
              </div>

              <div className="space-y-1 max-h-[112px] overflow-y-auto pr-0.5">
                {effectiveOutDevices.length === 0 ? (
                  <div className="text-[7.5px] font-mono-tech text-slate-400 bg-slate-950 border border-slate-800 rounded p-2">
                    Chưa có Soundcard Output nào đang cắm. Chỉ hiển thị Soundcard thật khi kết nối (đã ẩn Loopback / BlackHole / ASIO ảo).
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
                      className={`flex items-center justify-between gap-1 rounded border px-1.5 py-1 ${
                        enabled ? 'bg-sky-950/40 border-sky-500/60' : 'bg-slate-950 border-slate-800'
                      }`}
                    >
                      <label className="flex items-center gap-1 min-w-0 flex-1 cursor-pointer">
                        <input
                          type="checkbox"
                          aria-label={`Bật Output ${d.shortLabel}`}
                          checked={enabled}
                          onChange={(e) =>
                            onToggleMultiOutput(d.deviceId, d.shortLabel, targetBus, e.target.checked)
                          }
                          className="accent-sky-400 shrink-0"
                        />
                        <span className="px-1 rounded bg-slate-800 text-[6.5px] font-mono-tech text-emerald-300 shrink-0">
                          OUT
                        </span>
                        {d.usbVidPid && (
                          <span className="px-1 rounded bg-amber-500/15 text-[6px] font-mono-tech text-amber-300 shrink-0">
                            {d.usbVidPid}
                          </span>
                        )}
                        <span className="text-[7.5px] font-bold text-slate-200 truncate" title={route?.error || d.label}>
                          {d.shortLabel}
                        </span>
                      </label>
                      <select
                        aria-label={`Bus cho Output ${d.shortLabel}`}
                        value={targetBus}
                        onChange={(e) =>
                          onChangeMultiOutputBus(
                            d.deviceId,
                            d.shortLabel,
                            e.target.value as OutputBusTarget,
                          )
                        }
                        className="bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-[7px] font-mono-tech font-bold text-sky-300 shrink-0"
                      >
                        {OUTPUT_BUS_TARGETS.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => onTestOutputDevice(d.deviceId, d.shortLabel)}
                        title={`Phát thử tiếng Ping kiểm tra cổng ${d.shortLabel}`}
                        className="hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-bold text-amber-300 whitespace-nowrap shrink-0"
                      >
                        Ping
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onToggleMultiOutput(d.deviceId, d.shortLabel, targetBus, !enabled)
                        }
                        className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold whitespace-nowrap shrink-0 ${
                          enabled ? 'active-blue' : 'text-sky-300'
                        }`}
                      >
                        {enabled ? '● ON' : 'Kết nối'}
                      </button>
                    </div>
                  );
                  })
                )}
              </div>
            </div>
          </div>

          {/* 3 Real Transport Cards: USB/MIDI, LAN UDP OSC, Wi-Fi WS OSC */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-1.5 shrink-0">
            {/* MIDI Card */}
            <div className="bg-[#080c14] border border-slate-800 rounded p-1.5 flex flex-col gap-1">
              <div className="flex items-center justify-between text-[8px] font-extrabold gap-1">
                <span className="text-emerald-300 whitespace-nowrap">USB / MIDI BRIDGE</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={onScanMidi}
                    className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[6.5px] font-extrabold text-sky-300 whitespace-nowrap"
                  >
                    Quét MIDI
                  </button>
                  <button
                    type="button"
                    onClick={onToggleMidiLearn}
                    aria-pressed={hwState.midiLearnActive}
                    className={`px-1.5 py-0.5 rounded text-[6.5px] font-extrabold whitespace-nowrap ${
                      hwState.midiLearnActive ? 'bg-amber-400 text-black' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {hwState.midiLearnActive ? 'LEARN ON' : 'LEARN'}
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between gap-1 text-[7px] font-mono-tech text-slate-300">
                <span className="truncate">
                  MIDI In:{hwState.midiInputs.length} • Out:{hwState.midiOutputs.length} • Map:{midiBindings.length}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <select
                    aria-label="Mục tiêu MIDI Learn"
                    value={midiLearnTarget}
                    onChange={(e) => onChangeMidiLearnTarget(e.target.value as 'fader' | 'mute' | 'pan')}
                    className="bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-[6.5px] text-amber-300"
                  >
                    <option value="fader">Learn: Fader</option>
                    <option value="mute">Learn: Mute</option>
                    <option value="pan">Learn: Pan</option>
                  </select>
                  {midiBindings.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowMidiList((v) => !v)}
                      className="px-1 py-0.5 rounded bg-slate-800 text-[6.5px] text-cyan-300"
                    >
                      {showMidiList ? 'Ẩn' : 'Xem'}
                    </button>
                  )}
                </div>
              </div>
              {hwState.lastMidiCc && (
                <div className="text-[6.5px] font-mono-tech text-amber-300 truncate">
                  Last CC: {hwState.lastMidiCc}
                </div>
              )}
              {showMidiList && midiBindings.length > 0 && (
                <div className="border-t border-slate-800 pt-1 space-y-0.5 max-h-14 overflow-y-auto text-[6.5px] font-mono-tech">
                  {midiBindings.map((b, i) => (
                    <div key={`${b.midiChannel}-${b.cc}-${b.chId}-${b.target}`} className="flex items-center justify-between text-slate-300">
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
                    className="text-[6.5px] text-rose-300 underline"
                  >
                    Xóa hết MIDI Map
                  </button>
                </div>
              )}
            </div>

            {/* LAN UDP OSC Card */}
            <div className="bg-[#080c14] border border-slate-800 rounded p-1.5 flex flex-col gap-1">
              <div className="flex items-center justify-between text-[8px] font-extrabold gap-1">
                <span className="text-sky-300 whitespace-nowrap">LAN OSC (X32/XR)</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={onDownloadOscBridge}
                    title="Tải osc_bridge.js chạy Node.js trên máy kết nối mixer"
                    className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[6.5px] font-bold text-amber-300 whitespace-nowrap"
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
                      ? `ONLINE ${hwState.lanLatencyMs ? `${hwState.lanLatencyMs}ms` : ''}`
                      : lanStatus === 'connecting'
                        ? 'PROBING...'
                        : 'PING / CONNECT'}
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  aria-label="LAN Mixer IP"
                  value={hwState.lanIp}
                  onChange={(e) => onUpdateHwState({ lanIp: e.target.value })}
                  placeholder="192.168.1.50"
                  className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[7px] font-mono-tech text-white"
                />
                <input
                  type="number"
                  aria-label="LAN OSC Port"
                  value={hwState.lanPort}
                  onChange={(e) => onUpdateHwState({ lanPort: Number(e.target.value) || 10023 })}
                  className="w-14 bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-[7px] font-mono-tech text-sky-300"
                />
              </div>
              {hwState.lanError && (
                <div className="text-[6.5px] font-mono-tech text-amber-300 truncate" title={hwState.lanError}>
                  {hwState.lanError}
                </div>
              )}
            </div>

            {/* Wi-Fi WebSocket OSC Card */}
            <div className="bg-[#080c14] border border-slate-800 rounded p-1.5 flex flex-col gap-1">
              <div className="flex items-center justify-between text-[8px] font-extrabold gap-1">
                <span className="text-purple-300 whitespace-nowrap">WI-FI WS OSC</span>
                <div className="flex items-center gap-1">
                  <label className="flex items-center gap-0.5 text-[6.5px] text-slate-400 cursor-pointer">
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
                      ? `ONLINE ${hwState.wifiLatencyMs ? `${hwState.wifiLatencyMs}ms` : ''}`
                      : wifiStatus === 'connecting'
                        ? 'CONNECTING...'
                        : 'CONNECT'}
                  </button>
                </div>
              </div>
              <input
                type="text"
                aria-label="Wi-Fi WebSocket Host"
                value={hwState.wifiHost}
                onChange={(e) => onUpdateHwState({ wifiHost: e.target.value })}
                placeholder="ws://192.168.1.50:8080"
                className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[7px] font-mono-tech text-white"
              />
              {hwState.wifiError && (
                <div className="text-[6.5px] font-mono-tech text-amber-300 truncate" title={hwState.wifiError}>
                  {hwState.wifiError}
                </div>
              )}
            </div>
          </div>

          {/* Live Packet Log */}
          <div className="bg-[#04060a] border border-slate-800 rounded p-1.5 flex-1 min-h-[48px] flex flex-col">
            <div className="flex items-center justify-between mb-0.5">
              <span className="text-[7px] font-bold text-slate-400 uppercase">
                Live Audio I/O, MIDI &amp; OSC Telemetry
              </span>
              {onClearPacketLogs && hwState.packetLogs.length > 0 && (
                <button
                  type="button"
                  onClick={onClearPacketLogs}
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[6.5px] font-bold text-slate-300"
                >
                  Xóa Log
                </button>
              )}
            </div>
            <div className="flex-1 overflow-y-auto space-y-0.5 font-mono-tech text-[7px]">
              {hwState.packetLogs.length === 0 ? (
                <div className="text-slate-500">
                  Nhấn ⚡ Kết nối nhanh Soundcard hoặc PING / CONNECT để kiểm tra đường truyền thực tế.
                </div>
              ) : (
                hwState.packetLogs.slice(0, 10).map((p) => (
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
        </div>
      )}

      {/* SUB-TAB 2: CHANNELS & INPUT MATRIX */}
      {subTab === 'channels' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-1.5 flex-1 min-h-0">
          {/* Left: Rename + Scribble Color + Icon + Presets + Copy/Paste */}
          <div className="bg-[#080c14] border border-slate-800 rounded p-2 flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 text-[9px] font-bold text-slate-300">
              <label className="flex items-center gap-2 min-w-0">
                <span>Tên kênh ({ch.code}):</span>
                <input
                  type="text"
                  maxLength={8}
                  value={ch.name}
                  onChange={(e) => onRenameChannel(e.target.value.toUpperCase())}
                  placeholder="Tên tối đa 8 ký tự"
                  aria-label="Channel name"
                  className="w-28 bg-slate-950 border border-slate-700 rounded px-2 py-0.5 text-[9.5px] font-mono-tech font-bold text-white"
                />
              </label>
              <button
                type="button"
                onClick={() => onToggleRecallSafe(ch.id)}
                aria-pressed={Boolean(ch.recallSafe)}
                className={`hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold shrink-0 ${
                  ch.recallSafe ? 'active-yellow' : 'text-slate-300'
                }`}
              >
                {ch.recallSafe ? '🔒 SAFE ON' : '🔓 RECALL SAFE'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {PRESET_SWATCHES.map((s) => (
                <button
                  key={s.color}
                  type="button"
                  aria-label={`Scribble color ${s.label}`}
                  onClick={() => onSetPresetColor(s.color)}
                  className={`setup-swatch-btn ${!ch.customColor && ch.color === s.color ? 'is-active' : ''}`}
                  style={{ backgroundColor: s.hex }}
                />
              ))}
              {EXTRA_HEX_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Custom color ${hex}`}
                  onClick={() => onSetCustomColor(hex)}
                  className={`setup-swatch-btn ${ch.customColor === hex ? 'is-active' : ''}`}
                  style={{ backgroundColor: hex }}
                />
              ))}
              <input
                type="color"
                aria-label="Chọn màu tự do"
                value={ch.customColor || '#38bdf8'}
                onChange={(e) => onSetCustomColor(e.target.value)}
                className="w-5 h-5 rounded bg-transparent border border-slate-700 cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-7 gap-1">
              {STRIP_ICON_META.map((ic) => {
                const active = (ch.icon || 'auto') === ic.key;
                return (
                  <button
                    key={ic.key}
                    type="button"
                    onClick={() => onSetIcon(ic.key === 'auto' ? null : ic.key)}
                    aria-pressed={active}
                    className={`setup-icon-btn ${active ? 'is-active' : ''}`}
                  >
                    <StripIconSvg iconKey={ic.key} size={10} />
                    <span>{ic.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="border-t border-slate-800/80 pt-1 flex flex-col gap-1">
              <div className="flex items-center justify-between text-[7px] font-extrabold text-cyan-300 uppercase">
                <span>Preset Soundcheck Nhanh ({ch.code})</span>
                <span className="text-[6.5px] font-mono-tech text-slate-400">HPF+EQ+Gate+Comp</span>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    ['vocal_male', 'Vox Nam'],
                    ['vocal_female', 'Vox Nữ'],
                    ['mc_speech', 'MC Talk'],
                    ['kick', 'Kick'],
                    ['snare', 'Snare'],
                    ['acoustic', 'Guitar'],
                    ['music_dj', 'Music'],
                    ['flat', 'Flat'],
                  ] as [ChannelStripPresetId, string][]
                ).map(([pid, lbl]) => (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => onApplyStripPreset(pid)}
                    className={`hw-btn py-0.5 px-1 rounded text-[6.8px] font-extrabold ${
                      pid === 'flat' ? 'text-rose-300' : 'text-sky-200'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1 border-t border-slate-800/80 pt-1">
              <button
                type="button"
                onClick={onCopyChannel}
                className="hw-btn py-1 rounded text-[7.5px] font-bold"
              >
                📋 Copy {ch.code}
              </button>
              <button
                type="button"
                onClick={onPasteChannel}
                disabled={!hasCopiedChannel}
                className={`hw-btn py-1 rounded text-[7.5px] font-bold ${
                  !hasCopiedChannel ? 'opacity-40 cursor-not-allowed' : 'text-amber-300'
                }`}
              >
                📥 Paste vào {ch.code}
              </button>
            </div>
          </div>

          {/* Right: Per-Channel Input Selection Matrix */}
          <div className="bg-[#080c14] border border-slate-800 rounded p-2 flex flex-col gap-1.5 min-h-0">
            <div className="flex flex-wrap items-center justify-between gap-1 border-b border-slate-800 pb-1">
              <span className="text-[8.5px] font-extrabold text-sky-300 uppercase">
                Chọn Input Cho Từng CH
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setBankPage('1-16')}
                  aria-pressed={bankPage === '1-16'}
                  className={`hw-btn px-1.5 py-0.5 rounded text-[7.5px] font-extrabold ${
                    bankPage === '1-16' ? 'active-blue' : ''
                  }`}
                >
                  CH 1-16
                </button>
                <button
                  type="button"
                  onClick={() => setBankPage('17-32')}
                  aria-pressed={bankPage === '17-32'}
                  className={`hw-btn px-1.5 py-0.5 rounded text-[7.5px] font-extrabold ${
                    bankPage === '17-32' ? 'active-blue' : ''
                  }`}
                >
                  CH 17-32
                </button>
              </div>
            </div>

            <div className="bg-slate-950/90 border border-slate-800 rounded p-1.5 flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5">
                <span className="text-[8px] font-extrabold text-amber-300">
                  {ch.code} ({ch.name}):
                </span>
                <select
                  aria-label={`Nguồn Input cho ${ch.code}`}
                  value={ch.inputSource}
                  onChange={(e) => onSetChannelInputSource(ch.id, e.target.value)}
                  className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[8px] font-mono-tech font-bold text-emerald-300"
                >
                  {CHANNEL_INPUT_SOURCES.map((src) => (
                    <option key={src} value={src}>
                      {src}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1">
                <select
                  aria-label={`Thiết bị Audio vào ${ch.code}`}
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) onAssignDeviceToChannel(ch.id, e.target.value);
                  }}
                  className="max-w-[130px] bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[7.5px] font-mono-tech text-sky-200"
                >
                  <option value="">-- Thiết bị Live --</option>
                  {audioDevices.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      [{d.driverKind}] {d.shortLabel}
                    </option>
                  ))}
                </select>
                <label className="hw-btn px-1.5 py-0.5 rounded text-[7.5px] font-extrabold text-amber-300 cursor-pointer whitespace-nowrap">
                  🎵 File
                  <input
                    type="file"
                    accept="audio/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) onUploadFileToChannel(ch.id, f);
                      e.currentTarget.value = '';
                    }}
                  />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 overflow-y-auto flex-1 pr-0.5">
              {visibleChannels.map((c) => {
                const isSel = c.id === ch.id;
                return (
                  <div
                    key={c.id}
                    className={`rounded border p-1 flex flex-col gap-0.5 ${
                      isSel ? 'bg-sky-950/50 border-sky-400' : 'bg-[#04060a] border-slate-800'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectChannel(c.id)}
                      className="flex items-center justify-between text-[7.5px] font-extrabold text-left cursor-pointer"
                    >
                      <span className={isSel ? 'text-amber-300' : 'text-sky-300'}>
                        {c.code}{c.recallSafe ? ' 🔒' : ''}
                      </span>
                      <span className="text-slate-300 truncate max-w-[54px]">{c.name}</span>
                    </button>
                    <select
                      aria-label={`Input ${c.code}`}
                      value={c.inputSource}
                      onChange={(e) => onSetChannelInputSource(c.id, e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-[7px] font-mono-tech font-bold text-emerald-300"
                    >
                      {CHANNEL_INPUT_SOURCES.map((src) => (
                        <option key={src} value={src}>
                          {src}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: SHOW & SCENES */}
      {subTab === 'scenes' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-1.5 flex-1 min-h-0">
          {/* Show Export / Import & Console Init */}
          <div className="bg-[#080c14] border border-slate-800 rounded p-2.5 flex flex-col gap-2">
            <div className="flex items-center gap-2 text-[9px] font-extrabold text-emerald-300 uppercase border-b border-slate-800 pb-1">
              <img
                src={APP_LOGO_URL}
                alt="HTNpro"
                className="w-6 h-6 object-contain drop-shadow-[0_0_6px_rgba(56,189,248,0.45)] shrink-0"
              />
              <span>Quản Lý File Show (.JSON) &amp; Khôi Phục Console</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onExportShow}
                className="hw-btn py-1.5 rounded text-[8px] font-extrabold text-emerald-300"
              >
                💾 Lưu toàn bộ Show (.JSON)
              </button>
              <label className="hw-btn py-1.5 rounded text-[8px] font-extrabold text-sky-300 text-center cursor-pointer flex items-center justify-center">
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
            </div>
            <div className="bg-slate-950 border border-slate-800 rounded p-2 text-[7.5px] text-slate-400 leading-relaxed">
              Show JSON lưu toàn bộ cấu hình 32 kênh, Matrix MR32, FX1–FX8, Dual Xtec EQ1, Master GEQ 31-Band, sơ đồ IN/OUT, Recall Scope, màu màn hình chính và tùy chọn kết nối Soundcard / OSC.
            </div>
            {onResetConsole && (
              <div className="mt-auto border-t border-slate-800 pt-2 flex items-center justify-between gap-2">
                <span className="text-[7.5px] text-slate-400">
                  Khôi phục bàn mixer về trạng thái gốc ban đầu:
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (!confirmReset) {
                      setConfirmReset(true);
                      setTimeout(() => setConfirmReset(false), 3200);
                    } else {
                      setConfirmReset(false);
                      onResetConsole();
                    }
                  }}
                  className={`hw-btn px-3 py-1 rounded text-[7.5px] font-extrabold whitespace-nowrap shrink-0 ${
                    confirmReset ? 'active-red' : 'text-rose-300'
                  }`}
                >
                  {confirmReset ? 'XÁC NHẬN RESET?' : '↺ INIT CONSOLE'}
                </button>
              </div>
            )}
          </div>

          {/* Scene Recall Scope & 8 Show Scenes */}
          <div className="bg-[#080c14] border border-slate-800 rounded p-2.5 flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-1 border-b border-slate-800 pb-1">
              <span className="text-[9px] font-extrabold text-amber-300 uppercase">
                Scene Recall Scope (SC0{currentSceneSlot}) · <span className="text-emerald-300">{savedSceneSlots.length}/8</span>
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
                    className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-bold ${
                      recallScope[k] ? 'active-blue' : 'opacity-60'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((slot) => {
                const hasSaved = savedSceneSlots.includes(slot);
                const sTitle = sceneNames[slot] || `Scene ${slot}`;
                return (
                  <button
                    key={slot}
                    type="button"
                    onClick={() => onLoadScene(slot)}
                    aria-pressed={currentSceneSlot === slot}
                    title={hasSaved ? `SC0${slot}: ${sTitle} (Đã lưu)` : `SC0${slot}: ${sTitle} (Trống)`}
                    className={`hw-btn py-1.5 px-1 rounded text-[7.5px] font-extrabold flex flex-col items-center ${
                      currentSceneSlot === slot
                        ? 'active-blue'
                        : hasSaved
                          ? 'text-emerald-300 border-b-2 border-b-emerald-400'
                          : ''
                    }`}
                  >
                    <span>SC0{slot}</span>
                    <span className="text-[6.5px] font-normal text-slate-300 truncate max-w-full">
                      {sTitle}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 pt-1 border-t border-slate-800/80">
              <span className="text-[7.5px] font-mono-tech text-slate-400 shrink-0">
                Tên SC0{currentSceneSlot}:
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
                  className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-[8px] font-mono-tech font-bold text-amber-200"
                />
              )}
              <button
                type="button"
                onClick={onSaveScene}
                className="hw-btn px-2.5 py-1 rounded text-[7.5px] font-extrabold active-green shrink-0"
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
