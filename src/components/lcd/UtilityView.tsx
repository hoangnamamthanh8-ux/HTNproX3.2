import React, { useEffect, useRef, useState } from 'react';
import { CHANNEL_INPUT_SOURCES } from '../../data/consolePresets';
import { BankLayerId, MixerChannel, TestSignalMode } from '../../types/mixer';
import { MeterTickPayload } from './MetersHomeView';

interface UtilityViewProps {
  channels: MixerChannel[];
  selectedChannel: MixerChannel;
  activeBankLayer: BankLayerId;
  bpm: number;
  isRecordingWav: boolean;
  autoDucking: boolean;
  duckingActive: boolean;
  testSignalMode: TestSignalMode | null;
  ecoCpuMode?: boolean;
  onToggleEcoCpu?: () => void;
  onSelectBankLayer: (layer: BankLayerId) => void;
  onSelectChannel: (chId: number) => void;
  onToggleWavRecord: () => void;
  onTapTempo: () => void;
  onToggleAutoDucking: () => void;
  onToggleTestSignal: (mode: TestSignalMode) => void;
  onResetSelectedUnity: () => void;
  onCopyChannel: () => void;
  onPasteChannel: () => void;
  hasCopiedChannel: boolean;
  onSetInputSource: (src: string) => void;
  onUploadAudioFile: (file: File) => void;
  activeFileName?: string | null;
  onStopAudioFile?: (chId: number) => void;
  onRoutePreferredKind: (kind: 'MAC_LPB' | 'WIN_ASIO' | 'USB18') => void;
  registerTick: (cb: ((info: MeterTickPayload) => void) | null) => void;
}

type UtilitySubTab = 'CH1-16' | 'CH17-32' | 'MIXBUS' | 'AUXFX' | 'INOUT';

export const UtilityView: React.FC<UtilityViewProps> = ({
  channels,
  selectedChannel,
  activeBankLayer,
  bpm,
  isRecordingWav,
  autoDucking,
  duckingActive,
  testSignalMode,
  ecoCpuMode = false,
  onToggleEcoCpu,
  onSelectBankLayer,
  onSelectChannel,
  onToggleWavRecord,
  onTapTempo,
  onToggleAutoDucking,
  onToggleTestSignal,
  onResetSelectedUnity,
  onCopyChannel,
  onPasteChannel,
  hasCopiedChannel,
  onSetInputSource,
  onUploadAudioFile,
  activeFileName,
  onStopAudioFile,
  onRoutePreferredKind,
  registerTick,
}) => {
  const [subTab, setSubTab] = useState<UtilitySubTab>('CH1-16');
  const ledLevelRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const ledGrRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const tpRef = useRef<HTMLSpanElement | null>(null);
  const lufsRef = useRef<HTMLSpanElement | null>(null);
  const corrRef = useRef<HTMLSpanElement | null>(null);
  const limRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    let lastTp = '';
    let lastLufs = '';
    let lastCorr = '';
    let lastLim = '';
    const lastLvls = new Map<number, number>();
    const lastGrs = new Map<number, number>();

    registerTick((info) => {
      if (tpRef.current && info.tpDb !== lastTp) {
        lastTp = info.tpDb;
        tpRef.current.textContent = info.tpDb;
      }
      if (lufsRef.current && info.lufsStr !== lastLufs) {
        lastLufs = info.lufsStr;
        lufsRef.current.textContent = info.lufsStr;
      }
      if (limRef.current) {
        const gr = info.masterGrDb ?? 0;
        const limTxt = `${gr <= -0.1 ? gr.toFixed(1) : '0.0'}dB`;
        if (limTxt !== lastLim) {
          lastLim = limTxt;
          limRef.current.textContent = limTxt;
          limRef.current.style.color = gr <= -4 ? '#fb7185' : gr <= -0.2 ? '#fbbf24' : '#94a3b8';
        }
      }
      if (corrRef.current) {
        const corrText = `${info.phaseCorr >= 0 ? '+' : ''}${info.phaseCorr.toFixed(2)}`;
        if (corrText !== lastCorr) {
          lastCorr = corrText;
          corrRef.current.textContent = corrText;
        }
      }
      ledLevelRefs.current.forEach((el, chId) => {
        const pct = Math.max(4, Math.min(100, Math.round(info.chLevels.get(chId) ?? 0)));
        if (lastLvls.get(chId) !== pct) {
          lastLvls.set(chId, pct);
          el.style.height = `${pct}%`;
        }
      });
      ledGrRefs.current.forEach((el, chId) => {
        const pct = Math.max(0, Math.min(100, Math.round(info.chGrs.get(chId) ?? 0)));
        if (lastGrs.get(chId) !== pct) {
          lastGrs.set(chId, pct);
          el.style.height = `${pct}%`;
        }
      });
    });
    return () => registerTick(null);
  }, [registerTick]);

  const displayList =
    subTab === 'CH1-16'
      ? channels.filter((c) => c.id >= 1 && c.id <= 16)
      : subTab === 'CH17-32'
        ? channels.filter((c) => c.id >= 17 && c.id <= 32)
        : subTab === 'MIXBUS'
          ? channels.filter((c) => c.id >= 37 && c.id <= 44)
          : subTab === 'AUXFX'
            ? channels.filter((c) => (c.id >= 33 && c.id <= 36) || (c.id >= 45 && c.id <= 50))
            : channels.filter((c) => c.id >= 51 && c.id <= 63);

  const bankButtons: { layer: BankLayerId; label: string }[] = [
    { layer: '1-8', label: 'CH1-8' },
    { layer: '9-16', label: 'CH9-16' },
    { layer: '17-24', label: 'CH17-24' },
    { layer: '25-32', label: 'CH25-32' },
    { layer: 'FX', label: 'FX RET' },
    { layer: 'GRP', label: 'BUS 1-8' },
    { layer: 'DCA', label: 'DCA 1-8' },
  ];

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-1.5">
      {/* Top Overview + Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-800 pb-1">
        <div className="flex items-center gap-1">
          {(['CH1-16', 'CH17-32', 'MIXBUS', 'AUXFX', 'INOUT'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setSubTab(tab)}
              aria-pressed={subTab === tab}
              className={`hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold whitespace-nowrap ${subTab === tab ? 'active-blue' : ''}`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-[8px] font-mono-tech tabular-nums">
          <span className="text-slate-400">
            LIM: <span ref={limRef} className="font-bold">0.0dB</span>
          </span>
          <span className="text-emerald-300">
            TP: <span ref={tpRef}>-14.2 dBTP</span>
          </span>
          <span className="text-sky-300">
            LUFS: <span ref={lufsRef}>-16.4</span>
          </span>
          <span className="text-amber-300">
            Φ: <span ref={corrRef}>+1.00</span>
          </span>
        </div>
      </div>

      {/* 7 Bank Quick Jumps */}
      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0">
        {bankButtons.map((b) => (
          <button
            key={b.layer}
            type="button"
            onClick={() => onSelectBankLayer(b.layer)}
            className={`hw-btn px-2 py-0.5 rounded text-[7px] font-bold shrink-0 ${activeBankLayer === b.layer ? 'active-green' : ''}`}
          >
            {b.label}
          </button>
        ))}
      </div>

      {/* Segmented LED Meter Columns */}
      <div className="flex-1 min-h-[85px] flex items-stretch gap-1 bg-[#05070c] border border-slate-800 rounded p-1.5">
        {displayList.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => onSelectChannel(c.id)}
            className={`flex-1 flex flex-col items-center gap-1 p-0.5 rounded cursor-pointer ${c.id === selectedChannel.id ? 'bg-sky-900/40 ring-1 ring-sky-400' : 'hover:bg-slate-900/60'}`}
          >
            <div className="flex-1 w-full flex items-stretch justify-center gap-0.5">
              <div className="seg-led-col flex-1">
                <div
                  ref={(el) => {
                    if (el) ledLevelRefs.current.set(c.id, el);
                    else ledLevelRefs.current.delete(c.id);
                  }}
                  className="seg-led-fill"
                  style={{ height: '8%' }}
                />
              </div>
              <div className="seg-led-col w-1.5">
                <div
                  ref={(el) => {
                    if (el) ledGrRefs.current.set(c.id, el);
                    else ledGrRefs.current.delete(c.id);
                  }}
                  className="seg-gr-fill"
                  style={{ height: '0%' }}
                />
              </div>
            </div>
            <span className="text-[6.5px] font-mono-tech font-bold text-slate-300 truncate max-w-full">
              {c.code}
            </span>
          </button>
        ))}
      </div>

      {/* Bottom Tools: WAV Recorder + Tap Tempo + Source Selector */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 bg-[#080c14] border border-slate-800 rounded p-1.5 shrink-0">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={onToggleWavRecord}
            aria-pressed={isRecordingWav}
            className={`hw-btn px-2 py-1 rounded text-[8px] font-extrabold ${isRecordingWav ? 'active-red' : 'text-rose-300'}`}
          >
            {isRecordingWav ? '⏹ STOP & EXPORT .WAV' : '⏺ REC STEREO .WAV'}
          </button>
          <button
            type="button"
            onClick={onTapTempo}
            className="hw-btn px-2 py-1 rounded text-[8px] font-mono-tech font-extrabold text-amber-300"
          >
            TAP {bpm} BPM
          </button>
          <button
            type="button"
            onClick={onToggleAutoDucking}
            aria-pressed={autoDucking}
            title="Tự động giảm âm lượng nhạc nền khi MC/Ca sĩ nói hoặc hát"
            className={`hw-btn px-1.5 py-1 rounded text-[7.5px] font-extrabold ${
              duckingActive
                ? 'active-yellow'
                : autoDucking
                  ? 'active-green'
                  : 'text-emerald-300'
            }`}
          >
            {duckingActive ? 'DUCKING' : autoDucking ? 'DUCK ON' : 'AUTO DUCK'}
          </button>
          <button
            type="button"
            onClick={onResetSelectedUnity}
            title="Đưa fader kênh đang chọn về 0.0 dB (Unity)"
            className="hw-btn px-1.5 py-1 rounded text-[7.5px] font-mono-tech font-extrabold text-cyan-300"
          >
            0dB UNITY
          </button>
          <div className="inline-flex items-center gap-0.5 bg-[#05080f] border border-slate-800 rounded p-0.5">
            <span className="text-[6.5px] font-mono-tech text-slate-400 px-1">OSC:</span>
            {(
              [
                ['pink', 'PINK'],
                ['sine1k', '1kHz'],
                ['sweep', 'SWEEP'],
              ] as [TestSignalMode, string][]
            ).map(([m, lbl]) => (
              <button
                key={m}
                type="button"
                onClick={() => onToggleTestSignal(m)}
                aria-pressed={testSignalMode === m}
                className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-mono-tech font-extrabold ${
                  testSignalMode === m ? 'active-orange' : 'text-amber-200'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <button type="button" onClick={onCopyChannel} className="hw-btn px-1.5 py-1 rounded text-[7.5px]">
            COPY
          </button>
          <button
            type="button"
            disabled={!hasCopiedChannel}
            onClick={onPasteChannel}
            className={`hw-btn px-1.5 py-1 rounded text-[7.5px] ${!hasCopiedChannel ? 'opacity-40' : ''}`}
          >
            PASTE
          </button>
          {onToggleEcoCpu && (
            <button
              type="button"
              onClick={onToggleEcoCpu}
              aria-pressed={ecoCpuMode}
              title="Giảm tần số làm tươi xuống 15FPS để tiết kiệm CPU trên máy Windows cũ"
              className={`hw-btn px-1.5 py-1 rounded text-[7.5px] font-extrabold ${ecoCpuMode ? 'active-green' : 'text-slate-300'}`}
            >
              {ecoCpuMode ? 'ECO 15FPS' : '60FPS PRO'}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <span className="text-[7.5px] text-slate-400 font-bold">
            SRC ({selectedChannel.code}):
          </span>
          <select
            aria-label="Channel input source"
            value={selectedChannel.inputSource}
            onChange={(e) => onSetInputSource(e.target.value)}
            className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[7.5px] font-mono-tech text-sky-300"
          >
            {CHANNEL_INPUT_SOURCES.map((src) => (
              <option key={src} value={src}>
                {src}
              </option>
            ))}
          </select>
          <label className="hw-btn px-1.5 py-0.5 rounded text-[7.5px] font-bold text-emerald-300 cursor-pointer">
            🎵 FILE
            <input
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onUploadAudioFile(f);
                e.currentTarget.value = '';
              }}
            />
          </label>
          {activeFileName && onStopAudioFile && (
            <button
              type="button"
              onClick={() => onStopAudioFile(selectedChannel.id)}
              title={`Dừng phát file ${activeFileName}`}
              className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold active-red max-w-[110px] truncate"
            >
              ⏹ {activeFileName}
            </button>
          )}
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
            className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-bold"
          >
            Win ASIO
          </button>
          <button
            type="button"
            onClick={() => onRoutePreferredKind('USB18')}
            className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-bold text-amber-300"
          >
            USB 1-8
          </button>
        </div>
      </div>
    </div>
  );
};
