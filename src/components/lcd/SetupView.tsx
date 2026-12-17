import React, { useState } from 'react';
import {
  CHANNEL_INPUT_SOURCES,
  OUTPUT_BUS_TARGETS,
  STRIP_ICON_META,
} from '../../data/consolePresets';
import {
  ChannelStripPresetId,
  MixerChannel,
  MultiOutputRoute,
  OutputBusTarget,
  ScannedAudioDevice,
  ScannedOutputDevice,
  SceneRecallScope,
  ScribbleColor,
  StripIconKey,
} from '../../types/mixer';
import { StripIconSvg } from '../StripIcons';

interface SetupViewProps {
  channels: MixerChannel[];
  channel: MixerChannel;
  audioDevices: ScannedAudioDevice[];
  outputDevices: ScannedOutputDevice[];
  multiOutputRoutes: MultiOutputRoute[];
  licenseActivated: boolean;
  onSelectChannel: (chId: number) => void;
  onSetChannelInputSource: (chId: number, src: string) => void;
  onAssignDeviceToChannel: (chId: number, deviceId: string) => void;
  onUploadFileToChannel: (chId: number, file: File) => void;
  onScanUsbDevices: () => void;
  onUnlockAndScanDevices: () => void;
  onToggleMultiOutput: (deviceId: string, label: string, bus: OutputBusTarget, enabled: boolean) => void;
  onChangeMultiOutputBus: (deviceId: string, label: string, bus: OutputBusTarget) => void;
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
  channels,
  channel: ch,
  audioDevices,
  outputDevices,
  multiOutputRoutes,
  licenseActivated,
  onSelectChannel,
  onSetChannelInputSource,
  onAssignDeviceToChannel,
  onUploadFileToChannel,
  onScanUsbDevices,
  onUnlockAndScanDevices,
  onToggleMultiOutput,
  onChangeMultiOutputBus,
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
  onResetConsole,
  onApplyStripPreset,
}) => {
  const [bankPage, setBankPage] = useState<'1-16' | '17-32'>(ch.id >= 17 && ch.id <= 32 ? '17-32' : '1-16');
  const [confirmReset, setConfirmReset] = useState(false);

  const inputChannels = channels.filter((c) => c.kind === 'input');
  const visibleChannels = inputChannels.filter((c) =>
    bankPage === '1-16' ? c.id >= 1 && c.id <= 16 : c.id >= 17 && c.id <= 32,
  );

  const effectiveOutDevices: ScannedOutputDevice[] =
    outputDevices.length > 0
      ? outputDevices
      : [
          {
            deviceId: 'default',
            groupId: 'default',
            label: 'System Default Audio Output (Master LR)',
            shortLabel: 'System Default Output',
            isDefault: true,
          },
        ];

  const activeOutCount = multiOutputRoutes.filter((r) => r.enabled).length;

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-1.5 overflow-y-auto pr-1">
      <div className="flex items-center justify-between border-b border-slate-800 pb-1">
        <span className="text-[10px] font-extrabold text-amber-300 uppercase">
          Setup • Input CH &amp; Master Multi-Output • {ch.code} ({ch.name})
        </span>
        <span className="text-[8px] font-mono-tech text-slate-400">
          {licenseActivated ? 'LICENSE ACTIVATED' : 'PRO DEMO'}
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-1.5">
        {/* Left: Channel Rename + Scribble Color + Icon + Master Multi-Output */}
        <div className="flex flex-col gap-1.5">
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
                className={`hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold shrink-0 ${ch.recallSafe ? 'active-yellow' : 'text-slate-300'}`}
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

            <div className="grid grid-cols-4 gap-1 border-t border-slate-800/80 pt-1">
              <button
                type="button"
                onClick={onExportShow}
                className="hw-btn py-0.5 rounded text-[7px] font-extrabold text-emerald-300"
              >
                💾 Lưu Show
              </button>
              <label className="hw-btn py-0.5 rounded text-[7px] font-extrabold text-sky-300 text-center cursor-pointer">
                📂 Nạp Show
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
              <button
                type="button"
                onClick={onCopyChannel}
                className="hw-btn py-0.5 rounded text-[7px] font-bold"
              >
                📋 Copy {ch.code}
              </button>
              <button
                type="button"
                onClick={onPasteChannel}
                disabled={!hasCopiedChannel}
                className={`hw-btn py-0.5 rounded text-[7px] font-bold ${!hasCopiedChannel ? 'opacity-40 cursor-not-allowed' : 'text-amber-300'}`}
              >
                📥 Paste
              </button>
            </div>

            {/* Scene Recall Scope & 8 Show Scenes */}
            <div className="border-t border-slate-800/80 pt-1.5 flex flex-col gap-1">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="text-[7.5px] font-extrabold text-amber-300 uppercase">
                  Scene Recall Scope (SC0{currentSceneSlot})
                </span>
                <div className="flex flex-wrap items-center gap-0.5">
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
                      className={`hw-btn px-1 py-0.5 rounded text-[6.5px] font-bold ${recallScope[k] ? 'active-blue' : 'opacity-60'}`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-1">
                <div className="grid grid-cols-8 gap-0.5 flex-1">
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
                        className={`hw-btn py-0.5 rounded text-[6.5px] font-extrabold ${
                          currentSceneSlot === slot
                            ? 'active-blue'
                            : hasSaved
                              ? 'text-emerald-300 border-b-2 border-b-emerald-400'
                              : ''
                        }`}
                      >
                        SC0{slot}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={onSaveScene}
                  className="hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold text-emerald-300 shrink-0"
                >
                  SAVE
                </button>
                {onResetConsole && (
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
                    title="Khôi phục toàn bộ Console về mặc định ban đầu"
                    className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold shrink-0 ${
                      confirmReset ? 'active-red' : 'text-rose-300'
                    }`}
                  >
                    {confirmReset ? 'XÁC NHẬN?' : '↺ INIT'}
                  </button>
                )}
              </div>
              {onRenameScene && (
                <div className="flex items-center gap-1 pt-0.5">
                  <span className="text-[7px] font-mono-tech text-slate-400 shrink-0">
                    Tên SC0{currentSceneSlot}:
                  </span>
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
                    className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[7.5px] font-mono-tech font-bold text-amber-200"
                  />
                  {onDeleteScene && savedSceneSlots.includes(currentSceneSlot) && (
                    <button
                      type="button"
                      onClick={() => onDeleteScene(currentSceneSlot)}
                      title={`Xóa bản lưu Scene SC0${currentSceneSlot}`}
                      className="hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold text-rose-300 shrink-0"
                    >
                      XÓA SC0{currentSceneSlot}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Master Signal Output to Multiple Devices */}
          <div className="bg-[#080c14] border border-slate-800 rounded p-2 flex flex-col gap-1">
            <div className="flex flex-wrap items-center justify-between gap-1 border-b border-slate-800 pb-1">
              <div className="flex items-center gap-1.5">
                <span className="text-[8.5px] font-extrabold text-emerald-300 uppercase">
                  Đầu ra Master ra nhiều thiết bị
                </span>
                <span className="px-1 rounded bg-emerald-500/20 text-emerald-300 text-[6.5px] font-mono-tech font-bold">
                  {activeOutCount} ACTIVE
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={onScanUsbDevices}
                  className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold text-sky-300"
                >
                  Quét Output
                </button>
                <button
                  type="button"
                  onClick={onUnlockAndScanDevices}
                  className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-bold text-amber-300"
                >
                  Cấp quyền
                </button>
              </div>
            </div>

            <div className="space-y-1 max-h-[82px] overflow-y-auto pr-0.5">
              {effectiveOutDevices.map((d, idx) => {
                const route = multiOutputRoutes.find((r) => r.deviceId === d.deviceId);
                const enabled = Boolean(route?.enabled);
                const targetBus: OutputBusTarget =
                  route?.bus ?? OUTPUT_BUS_TARGETS[idx % OUTPUT_BUS_TARGETS.length].id;
                return (
                  <div
                    key={d.deviceId || `setup-out-${idx}`}
                    className={`flex items-center justify-between gap-1.5 rounded border px-1.5 py-0.5 ${enabled ? 'bg-emerald-950/35 border-emerald-500/50' : 'bg-slate-950 border-slate-800'}`}
                  >
                    <label className="flex items-center gap-1.5 min-w-0 flex-1 cursor-pointer">
                      <input
                        type="checkbox"
                        aria-label={`Xuất Master ra ${d.shortLabel}`}
                        checked={enabled}
                        onChange={(e) =>
                          onToggleMultiOutput(d.deviceId, d.shortLabel, targetBus, e.target.checked)
                        }
                        className="accent-emerald-400"
                      />
                      <span className="text-[7px] font-mono-tech px-1 rounded bg-slate-800 text-emerald-300">
                        MASTER
                      </span>
                      <span className="text-[7.5px] font-bold text-slate-200 truncate">
                        {d.shortLabel}
                      </span>
                    </label>
                    <select
                      aria-label={`Tín hiệu Master cho ${d.shortLabel}`}
                      value={targetBus}
                      onChange={(e) =>
                        onChangeMultiOutputBus(
                          d.deviceId,
                          d.shortLabel,
                          e.target.value as OutputBusTarget,
                        )
                      }
                      className="bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-[7px] font-mono-tech font-bold text-sky-300"
                    >
                      {OUTPUT_BUS_TARGETS.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.label}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Per-Channel Input Selection */}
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
                className={`hw-btn px-1.5 py-0.5 rounded text-[7.5px] font-extrabold ${bankPage === '1-16' ? 'active-blue' : ''}`}
              >
                CH 1-16
              </button>
              <button
                type="button"
                onClick={() => setBankPage('17-32')}
                aria-pressed={bankPage === '17-32'}
                className={`hw-btn px-1.5 py-0.5 rounded text-[7.5px] font-extrabold ${bankPage === '17-32' ? 'active-blue' : ''}`}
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
                className="max-w-[125px] bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[7.5px] font-mono-tech text-sky-200"
              >
                <option value="">-- Thiết bị Live --</option>
                {audioDevices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    [{d.driverKind}] {d.shortLabel}
                  </option>
                ))}
              </select>
              <label className="hw-btn px-1.5 py-0.5 rounded text-[7.5px] font-extrabold text-amber-300 cursor-pointer">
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

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 overflow-y-auto max-h-[190px] pr-0.5">
            {visibleChannels.map((c) => {
              const isSel = c.id === ch.id;
              return (
                <div
                  key={c.id}
                  className={`rounded border p-1 flex flex-col gap-0.5 ${isSel ? 'bg-sky-950/50 border-sky-400' : 'bg-[#04060a] border-slate-800'}`}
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
    </div>
  );
};
