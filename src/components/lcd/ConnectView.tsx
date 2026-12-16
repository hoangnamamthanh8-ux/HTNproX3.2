import React, { useEffect, useState } from 'react';
import { OUTPUT_BUS_TARGETS } from '../../data/consolePresets';
import {
  HwConnectionState,
  MixerChannel,
  MultiInputRoute,
  MultiOutputRoute,
  OutputBusTarget,
  ScannedAudioDevice,
  ScannedOutputDevice,
  WinAudioProfile,
  WinSoundcardMode,
} from '../../types/mixer';

interface ConnectViewProps {
  hwState: HwConnectionState;
  audioDevices: ScannedAudioDevice[];
  outputDevices: ScannedOutputDevice[];
  multiInputRoutes: MultiInputRoute[];
  multiOutputRoutes: MultiOutputRoute[];
  channels: MixerChannel[];
  selectedChId: number;
  selectedAudioDeviceId: string;
  usbAudioActive: boolean;
  midiBindingCount: number;
  winAudioProfile: WinAudioProfile;
  winSplitMode: WinSoundcardMode;
  autoHotplug: boolean;
  audioTelemetry: {
    sampleRate: number;
    baseLatencyMs: number;
    activeInputCount: number;
    activeOutputCount: number;
  };
  onChangeWinAudioProfile: (profile: WinAudioProfile) => void;
  onChangeWinSplitMode: (mode: WinSoundcardMode) => void;
  onToggleAutoHotplug: () => void;
  onOpenWinSoundSettings: () => void;
  onOpenDesktopBuilder: () => void;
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
  onRoutePreferredKind: (kind: 'MAC_LPB' | 'WIN_ASIO' | 'AUTO') => void;
  onToggleLan: () => void;
  onToggleWifi: () => void;
  onOpenHwModal: () => void;
  onClearPacketLogs?: () => void;
}

export const ConnectView: React.FC<ConnectViewProps> = ({
  hwState,
  audioDevices,
  outputDevices,
  multiInputRoutes,
  multiOutputRoutes,
  channels,
  selectedChId,
  selectedAudioDeviceId,
  usbAudioActive,
  midiBindingCount,
  winAudioProfile,
  winSplitMode,
  autoHotplug,
  audioTelemetry,
  onChangeWinAudioProfile,
  onChangeWinSplitMode,
  onToggleAutoHotplug,
  onOpenWinSoundSettings,
  onOpenDesktopBuilder,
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
}) => {
  const inputChannelOptions = channels.filter((c) => c.kind === 'input');
  const activeInCount = multiInputRoutes.filter((r) => r.enabled).length;
  const activeOutCount = multiOutputRoutes.filter((r) => r.enabled).length;

  const [quickInChId, setQuickInChId] = useState<number>(selectedChId <= 32 ? selectedChId : 1);
  const [selectedOutDeviceId, setSelectedOutDeviceId] = useState<string>('');
  const [quickOutBus, setQuickOutBus] = useState<OutputBusTarget>('MAIN_LR');

  useEffect(() => {
    if (selectedChId >= 1 && selectedChId <= 32) {
      setQuickInChId(selectedChId);
    }
  }, [selectedChId]);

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

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-1.5 overflow-y-auto pr-1">
      {/* Top Status + Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-1 border-b border-slate-800 pb-1">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-extrabold text-sky-300 uppercase">
            Soundcard Audio In/Out • Win USB • OSC • MIDI
          </span>
          <span
            className={`px-1.5 py-0.5 rounded text-[7.5px] font-mono-tech font-extrabold ${
              usbAudioActive || activeInCount > 0 || activeOutCount > 0
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'bg-slate-800 text-slate-300'
            }`}
          >
            IN:{activeInCount} • OUT:{activeOutCount} • {Math.round(audioTelemetry.sampleRate / 1000)}kHz / {audioTelemetry.baseLatencyMs}ms
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={onScanUsbDevices}
            className="hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold text-emerald-300"
          >
            🔍 Quét Soundcard
          </button>
          <button
            type="button"
            onClick={onUnlockAndScanDevices}
            className="hw-btn px-2 py-0.5 rounded text-[7.5px] font-bold text-sky-300"
          >
            Cấp quyền Mic
          </button>
          <button
            type="button"
            onClick={onOpenDesktopBuilder}
            className="hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold text-cyan-300"
          >
            ⊞ .EXE / .DMG
          </button>
          <button
            type="button"
            onClick={onOpenHwModal}
            className="hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold text-amber-300"
          >
            I/O Manager
          </button>
        </div>
      </div>

      {/* Dedicated Soundcard Quick Connect Panel */}
      <div className="bg-[#080d17] border border-emerald-500/35 rounded p-1.5 flex flex-col gap-1.5 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-1 border-b border-slate-800/80 pb-1">
          <div className="flex items-center gap-1.5">
            <span className="text-[8px] font-extrabold text-emerald-300 uppercase">
              🔌 Kết Nối Soundcard Trực Tiếp
            </span>
            <span className="text-[7px] font-mono-tech text-slate-400">
              ({audioDevices.length} In • {outputDevices.length} Out)
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onAutoConnectSoundcardPair}
              className="hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold active-green"
              title="Tự động chọn và kết nối Soundcard USB/ASIO tốt nhất cho cả Input & Output"
            >
              ⚡ Kết nối nhanh USB/ASIO
            </button>
            {(usbAudioActive || activeInCount > 0 || activeOutCount > 0) && (
              <button
                type="button"
                onClick={onDisconnectAllSoundcards}
                className="hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold active-red"
                title="Ngắt toàn bộ kết nối Soundcard Input & Output"
              >
                ⏹ Ngắt tất cả
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-1.5">
          {/* Quick Soundcard Input Selector + Connect Button */}
          <div className="flex items-center gap-1 bg-slate-950/90 border border-slate-800 rounded px-1.5 py-1">
            <span className="text-[7px] font-extrabold text-amber-300 shrink-0">IN:</span>
            <select
              aria-label="Chọn Soundcard Input"
              value={effectiveInDev?.deviceId || ''}
              onChange={(e) => onSelectAudioDeviceId(e.target.value)}
              className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[7.5px] font-mono-tech text-sky-200"
            >
              {audioDevices.length === 0 ? (
                <option value="">-- Nhấn Kết nối hoặc Quét để tìm Soundcard --</option>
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
              {inputChannelOptions.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.code}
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
              className={`hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold shrink-0 ${
                isQuickInConnected ? 'active-red' : 'active-green'
              }`}
            >
              {isQuickInConnected ? '⏹ Ngắt IN' : '🔌 Kết nối Soundcard'}
            </button>
          </div>

          {/* Quick Soundcard Output Selector + Connect Button */}
          <div className="flex items-center gap-1 bg-slate-950/90 border border-slate-800 rounded px-1.5 py-1">
            <span className="text-[7px] font-extrabold text-emerald-300 shrink-0">OUT:</span>
            <select
              aria-label="Chọn Soundcard Output"
              value={effectiveOutDev?.deviceId || ''}
              onChange={(e) => setSelectedOutDeviceId(e.target.value)}
              className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[7.5px] font-mono-tech text-emerald-200"
            >
              {outputDevices.length === 0 ? (
                <option value="">-- Nhấn Quét Soundcard để liệt kê loa/USB Out --</option>
              ) : (
                outputDevices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.isDefault ? '[DEFAULT] ' : '[OUT] '}
                    {d.shortLabel}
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
              className={`hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold shrink-0 ${
                isQuickOutConnected ? 'active-red' : 'active-blue'
              }`}
            >
              {isQuickOutConnected ? '⏹ Ngắt OUT' : '🔊 Kết nối OUT'}
            </button>
          </div>
        </div>
      </div>

      {/* Windows USB Soundcard Pro Control Bar */}
      <div className="bg-[#080c14] border border-sky-900/50 rounded px-2 py-1 flex flex-wrap items-center justify-between gap-1.5 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[7.5px] font-extrabold text-sky-300 uppercase">
            Audio Profile:
          </span>
          <select
            aria-label="Windows Audio Profile"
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
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleAutoHotplug}
            aria-pressed={autoHotplug}
            className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold ${autoHotplug ? 'active-green' : 'text-slate-400'}`}
          >
            {autoHotplug ? '🔌 Hotplug ON' : '🔌 Hotplug OFF'}
          </button>
          <button
            type="button"
            onClick={onOpenWinSoundSettings}
            className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-bold text-sky-300"
          >
            {/mac/i.test(navigator.platform || navigator.userAgent || '')
              ? 'Audio MIDI Setup'
              : 'Win Sound (mmsys)'}
          </button>
        </div>
      </div>

      {/* Simultaneous Multi-Input & Multi-Output Device Routing */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-1.5 shrink-0">
        {/* Multi-Input Devices */}
        <div className="bg-[#080c14] border border-slate-800 rounded p-2 flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[8.5px] font-extrabold text-amber-300 uppercase">
              Audio Input ({usbAudioActive ? 'USB LIVE' : 'Chọn & Kết nối'})
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onRoutePreferredKind('MAC_LPB')}
                className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-bold"
              >
                Mac LPB
              </button>
              <button
                type="button"
                onClick={() => onRoutePreferredKind('WIN_ASIO')}
                className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-bold text-emerald-300"
              >
                Win USB/ASIO
              </button>
            </div>
          </div>

          <div className="space-y-1 max-h-[115px] overflow-y-auto pr-0.5">
            {audioDevices.length === 0 ? (
              <div className="text-[7.5px] font-mono-tech text-slate-400 bg-slate-950 border border-slate-800 rounded p-2">
                Chưa thấy thiết bị Input. Nhấn <strong>🔌 Kết nối Soundcard</strong> hoặc <strong>Quét Soundcard</strong> để nhận diện USB Audio.
              </div>
            ) : (
              audioDevices.map((d, idx) => {
                const route = multiInputRoutes.find((r) => r.deviceId === d.deviceId);
                const enabled = Boolean(route?.enabled);
                const targetChId = route?.chId ?? Math.min(32, idx + 1);
                return (
                  <div
                    key={d.deviceId || `in-${idx}`}
                    className={`flex items-center justify-between gap-1 rounded border px-1.5 py-1 ${enabled ? 'bg-emerald-950/35 border-emerald-500/50' : 'bg-slate-950 border-slate-800'}`}
                  >
                    <label className="flex items-center gap-1 min-w-0 flex-1 cursor-pointer">
                      <input
                        type="checkbox"
                        aria-label={`Bật Input ${d.shortLabel}`}
                        checked={enabled}
                        onChange={(e) =>
                          onToggleMultiInput(d.deviceId, d.shortLabel, targetChId, e.target.checked)
                        }
                        className="accent-emerald-400"
                      />
                      <span className="px-1 rounded bg-slate-800 text-[6.5px] font-mono-tech text-sky-300 shrink-0">
                        {d.driverKind}
                      </span>
                      {d.usbVidPid && (
                        <span className="px-1 rounded bg-amber-500/15 text-[6px] font-mono-tech text-amber-300 shrink-0">
                          {d.usbVidPid}
                        </span>
                      )}
                      {enabled && route?.channelCount && route.channelCount > 1 && (
                        <span className="px-1 rounded bg-emerald-500/20 text-[6px] font-mono-tech text-emerald-300 shrink-0">
                          {route.channelCount}CH
                        </span>
                      )}
                      <span className="text-[7.5px] font-bold text-slate-200 truncate">
                        {d.shortLabel}
                      </span>
                    </label>
                    <select
                      aria-label={`Kênh cho Input ${d.shortLabel}`}
                      value={targetChId}
                      onChange={(e) =>
                        onChangeMultiInputChannel(d.deviceId, d.shortLabel, Number(e.target.value))
                      }
                      className="bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-[7px] font-mono-tech font-bold text-amber-300 shrink-0"
                    >
                      {inputChannelOptions.map((ch) => (
                        <option key={ch.id} value={ch.id}>
                          {ch.code} {ch.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        onToggleMultiInput(d.deviceId, d.shortLabel, targetChId, !enabled)
                      }
                      className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold shrink-0 ${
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
          <div className="flex items-center justify-between">
            <span className="text-[8.5px] font-extrabold text-emerald-300 uppercase">
              Audio Output (Xuất Soundcard / Loa)
            </span>
            <span className="text-[7px] font-mono-tech text-slate-400">
              WASAPI / CoreAudio Multi-Out
            </span>
          </div>

          <div className="space-y-1 max-h-[115px] overflow-y-auto pr-0.5">
            {outputDevices.length === 0 ? (
              <div className="text-[7.5px] font-mono-tech text-slate-400 bg-slate-950 border border-slate-800 rounded p-2">
                Chưa thấy thiết bị Output. Nhấn <strong>Quét Soundcard</strong> để quét loa / tai nghe / Soundcard Out.
              </div>
            ) : (
              outputDevices.map((d, idx) => {
                const route = multiOutputRoutes.find((r) => r.deviceId === d.deviceId);
                const enabled = Boolean(route?.enabled);
                const targetBus: OutputBusTarget =
                  route?.bus ?? OUTPUT_BUS_TARGETS[idx % OUTPUT_BUS_TARGETS.length].id;
                return (
                  <div
                    key={d.deviceId || `out-${idx}`}
                    className={`flex items-center justify-between gap-1 rounded border px-1.5 py-1 ${enabled ? 'bg-sky-950/40 border-sky-500/60' : 'bg-slate-950 border-slate-800'}`}
                  >
                    <label className="flex items-center gap-1 min-w-0 flex-1 cursor-pointer">
                      <input
                        type="checkbox"
                        aria-label={`Bật Output ${d.shortLabel}`}
                        checked={enabled}
                        onChange={(e) =>
                          onToggleMultiOutput(d.deviceId, d.shortLabel, targetBus, e.target.checked)
                        }
                        className="accent-sky-400"
                      />
                      <span className="px-1 rounded bg-slate-800 text-[6.5px] font-mono-tech text-emerald-300 shrink-0">
                        {d.isDefault ? 'DEF' : 'OUT'}
                      </span>
                      <span className="text-[7.5px] font-bold text-slate-200 truncate">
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
                      onClick={() =>
                        onToggleMultiOutput(d.deviceId, d.shortLabel, targetBus, !enabled)
                      }
                      className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold shrink-0 ${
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

      {/* 3 Connection Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-1.5 shrink-0">
        <div className="bg-[#080c14] border border-slate-800 rounded p-1.5">
          <div className="flex items-center justify-between text-[8px] font-extrabold gap-1">
            <span className="text-emerald-300">USB / MIDI BRIDGE</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onScanMidi}
                className="px-1.5 rounded bg-slate-800 hover:bg-slate-700 text-[6.5px] font-extrabold text-sky-300"
              >
                Quét MIDI
              </button>
              <button
                type="button"
                onClick={onToggleMidiLearn}
                aria-pressed={hwState.midiLearnActive}
                className={`px-1.5 rounded text-[6.5px] font-extrabold ${hwState.midiLearnActive ? 'bg-amber-400 text-black' : 'bg-slate-800 text-slate-300'}`}
              >
                {hwState.midiLearnActive ? 'LEARN ON' : 'MIDI LEARN'}
              </button>
            </div>
          </div>
          <div className="text-[7px] font-mono-tech text-slate-300 mt-0.5 truncate">
            In:{audioDevices.length} • Out:{outputDevices.length} • MIDI:{hwState.midiInputs.length} • Map:{midiBindingCount}
            {hwState.lastMidiCc ? ` (${hwState.lastMidiCc})` : ''}
          </div>
        </div>

        <div className="bg-[#080c14] border border-slate-800 rounded p-1.5">
          <div className="flex items-center justify-between text-[8px] font-extrabold">
            <span className="text-sky-300">LAN OSC (X32/XR)</span>
            <button
              type="button"
              onClick={onToggleLan}
              className={`px-1.5 rounded text-[7px] font-extrabold ${hwState.lanConnected ? 'bg-sky-500 text-black' : 'bg-slate-800 text-slate-300'}`}
            >
              {hwState.lanConnected ? 'ONLINE' : 'CONNECT'}
            </button>
          </div>
          <div className="text-[7px] font-mono-tech text-slate-300 mt-0.5">
            {hwState.lanIp}:{hwState.lanPort} {hwState.lanLatencyMs ? `(${hwState.lanLatencyMs}ms)` : ''}
          </div>
        </div>

        <div className="bg-[#080c14] border border-slate-800 rounded p-1.5">
          <div className="flex items-center justify-between text-[8px] font-extrabold">
            <span className="text-purple-300">WI-FI REMOTE OSC</span>
            <button
              type="button"
              onClick={onToggleWifi}
              className={`px-1.5 rounded text-[7px] font-extrabold ${hwState.wifiConnected ? 'bg-emerald-500 text-black' : 'bg-slate-800 text-slate-300'}`}
            >
              {hwState.wifiConnected ? 'ONLINE' : 'CONNECT'}
            </button>
          </div>
          <div className="text-[7px] font-mono-tech text-slate-300 mt-0.5">
            SSID: {hwState.wifiSsid} • {hwState.wifiHost}
          </div>
        </div>
      </div>

      {/* Live Packet Log */}
      <div className="bg-[#04060a] border border-slate-800 rounded p-1.5 flex-1 min-h-[48px] flex flex-col">
        <div className="flex items-center justify-between mb-0.5">
          <span className="text-[7px] font-bold text-slate-400 uppercase">
            Live Audio I/O &amp; OSC Telemetry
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
            <div className="text-slate-500">Nhấn Kết nối Soundcard hoặc Quét Soundcard để tự động nhận diện thiết bị USB.</div>
          ) : (
            hwState.packetLogs.slice(0, 10).map((p) => (
              <div key={p.id} className="flex items-center gap-2 text-slate-300">
                <span className="text-slate-500">{p.ts}</span>
                <span className={p.dir === 'TX' ? 'text-sky-400' : 'text-emerald-400'}>
                  {p.dir}
                </span>
                <span className="text-amber-300">[{p.transport}]</span>
                <span className="truncate">{p.msg}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
