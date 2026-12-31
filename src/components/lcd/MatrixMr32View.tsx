import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CHANNEL_INPUT_SOURCES,
  MATRIX_ALL_SOURCES,
  MATRIX_BUS_IDS,
  MATRIX_BUS_SOURCES,
  MATRIX_CHANNEL_SOURCES,
} from '../../data/consolePresets';
import {
  BankLayerId,
  MatrixBusId,
  MatrixCrosspoint,
  MatrixMr32PresetId,
  MatrixMr32State,
  MatrixOutputBus,
  MatrixSourceBank,
  MixerChannel,
  MultiOutputRoute,
  ScannedOutputDevice,
} from '../../types/mixer';
import {
  MatrixBusDspClipboard,
  buildMatrixBusFlatDspPatch,
  delayMsToDistance,
  evalMatrixBusCurveDb,
  extractMatrixBusDspClipboard,
  faderToDbLabel,
  formatHzCompact,
  formatMatrixSourceLabel,
} from '../../utils/dspMath';
import { LiveSignalMatrixGrid } from './LiveSignalMatrixGrid';
import { MeterTickPayload } from './MetersHomeView';
import { SignalFlowLinkDiagram } from './SignalFlowLinkDiagram';
import { SpeakerAlignView } from './SpeakerAlignView';

interface MatrixMr32ViewProps {
  channels: MixerChannel[];
  selectedChannel: MixerChannel;
  activeBankLayer: BankLayerId;
  matrixMr32: MatrixMr32State;
  bpm: number;
  isRecordingWav: boolean;
  autoDucking: boolean;
  duckingActive: boolean;
  ecoCpuMode?: boolean;
  outputDevices?: ScannedOutputDevice[];
  multiOutputRoutes?: MultiOutputRoute[];
  onOpenEffectsSlot?: (slotId: 1 | 2 | 3 | 4) => void;
  onOpenConnect?: () => void;
  onUpdateMatrixBus: (
    busId: MatrixBusId,
    updater: (bus: MatrixOutputBus) => Partial<MatrixOutputBus>,
  ) => void;
  onToggleMatrixLink: (oddBusId: 1 | 3 | 5) => void;
  onSelectMatrixBus: (busId: MatrixBusId) => void;
  onChangeMatrixSourceBank: (bank: MatrixSourceBank) => void;
  onSelectMatrixSource: (sourceId: string) => void;
  onChangeMatrixTemp: (tempCelsius: number) => void;
  onUpdateMatrixCrosspoint: (
    busId: MatrixBusId,
    sourceId: string,
    updater: (cur: MatrixCrosspoint) => Partial<MatrixCrosspoint>,
  ) => void;
  onClearMatrixBusRoutes: (busId: MatrixBusId) => void;
  onApplyMatrixPreset: (presetId: MatrixMr32PresetId) => void;
  onToggleEcoCpu?: () => void;
  onSelectBankLayer: (layer: BankLayerId) => void;
  onSelectChannel: (chId: number) => void;
  onToggleWavRecord: () => void;
  onTapTempo: () => void;
  onToggleAutoDucking: () => void;
  onResetSelectedUnity: () => void;
  onCopyChannel: () => void;
  onPasteChannel: () => void;
  hasCopiedChannel: boolean;
  onSetInputSource: (src: string) => void;
  onUploadAudioFile: (file: File) => void;
  activeFileName?: string | null;
  onStopAudioFile?: (chId: number) => void;
  onRoutePreferredKind: (kind: 'AUTO' | 'USB18') => void;
  onUpdateChannel?: (chId: number, patch: Partial<MixerChannel>) => void;
  registerTick: (cb: ((info: MeterTickPayload) => void) | null) => void;
}

type MatrixViewMode = 'LIVE_LEDS' | 'MATRIX_MR32' | 'ZONE_DSP' | 'ALIGN_PHA' | 'METERS_TOOLS';
type UtilityMeterTab = 'CH1-16' | 'CH17-32' | 'MIXBUS' | 'AUXFX' | 'INOUT';

const DEFAULT_XP: MatrixCrosspoint = {
  on: false,
  levelPct: 82,
  tap: 'POST',
  polarity: false,
};

export const MatrixMr32View: React.FC<MatrixMr32ViewProps> = ({
  channels,
  selectedChannel,
  activeBankLayer,
  matrixMr32,
  bpm,
  isRecordingWav,
  autoDucking,
  duckingActive,
  ecoCpuMode = false,
  outputDevices,
  multiOutputRoutes,
  onOpenEffectsSlot,
  onOpenConnect,
  onUpdateMatrixBus,
  onToggleMatrixLink,
  onSelectMatrixBus,
  onChangeMatrixSourceBank,
  onSelectMatrixSource,
  onChangeMatrixTemp,
  onUpdateMatrixCrosspoint,
  onClearMatrixBusRoutes,
  onApplyMatrixPreset,
  onToggleEcoCpu,
  onSelectBankLayer,
  onSelectChannel,
  onToggleWavRecord,
  onTapTempo,
  onToggleAutoDucking,
  onResetSelectedUnity,
  onCopyChannel,
  onPasteChannel,
  hasCopiedChannel,
  onSetInputSource,
  onUploadAudioFile,
  activeFileName,
  onStopAudioFile,
  onRoutePreferredKind,
  onUpdateChannel,
  registerTick,
}) => {
  const [viewMode, setViewMode] = useState<MatrixViewMode>('LIVE_LEDS');
  const [meterTab, setMeterTab] = useState<UtilityMeterTab>('CH1-16');
  const [copiedBusDsp, setCopiedBusDsp] = useState<MatrixBusDspClipboard | null>(null);
  const liveGridTickRef = useRef<((info: MeterTickPayload) => void) | null>(null);
  const signalFlowTickRef = useRef<((info: MeterTickPayload) => void) | null>(null);

  const ledLevelRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const ledGrRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const mtxLevelRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const mtxGrRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const dspGrRef = useRef<HTMLDivElement | null>(null);
  const dspCurveCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const tpRef = useRef<HTMLSpanElement | null>(null);
  const lufsRef = useRef<HTMLSpanElement | null>(null);
  const corrRef = useRef<HTMLSpanElement | null>(null);
  const limRef = useRef<HTMLSpanElement | null>(null);

  const selectedBus = matrixMr32.buses[matrixMr32.selectedMatrixId];

  useEffect(() => {
    let lastTp = '';
    let lastLufs = '';
    let lastCorr = '';
    let lastLim = '';
    const lastLvls = new Map<number, number>();
    const lastGrs = new Map<number, number>();
    const lastMtxLvls = new Map<number, number>();
    const lastMtxGrs = new Map<number, number>();
    let lastDspGr = -1;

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

      if (info.mtxLevels) {
        mtxLevelRefs.current.forEach((el, idx) => {
          const pct = Math.max(4, Math.min(100, Math.round(info.mtxLevels?.[idx] ?? 4)));
          if (lastMtxLvls.get(idx) !== pct) {
            lastMtxLvls.set(idx, pct);
            el.style.height = `${pct}%`;
          }
        });
      }
      if (info.mtxGrs) {
        mtxGrRefs.current.forEach((el, idx) => {
          const pct = Math.max(0, Math.min(100, Math.round(info.mtxGrs?.[idx] ?? 0)));
          if (lastMtxGrs.get(idx) !== pct) {
            lastMtxGrs.set(idx, pct);
            el.style.height = `${pct}%`;
          }
        });
        if (dspGrRef.current) {
          const selGr = Math.max(0, Math.min(100, Math.round(info.mtxGrs[matrixMr32.selectedMatrixId - 1] ?? 0)));
          if (selGr !== lastDspGr) {
            lastDspGr = selGr;
            dspGrRef.current.style.width = `${selGr}%`;
          }
        }
      }

      if (liveGridTickRef.current) {
        liveGridTickRef.current(info);
      }
      if (signalFlowTickRef.current) {
        signalFlowTickRef.current(info);
      }
    });
    return () => registerTick(null);
  }, [matrixMr32.selectedMatrixId, registerTick]);

  // Draw Zone DSP Frequency Response Curve on Canvas
  useEffect(() => {
    if (viewMode !== 'ZONE_DSP') return;
    const canvas = dspCurveCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(240, Math.floor(rect.width));
    const h = Math.max(96, Math.floor(rect.height));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#04070d';
    ctx.fillRect(0, 0, w, h);

    const freqToX = (f: number) =>
      ((Math.log10(Math.max(20, Math.min(20000, f))) - Math.log10(20)) /
        (Math.log10(20000) - Math.log10(20))) *
      w;
    const dbToY = (db: number) => ((15 - Math.max(-24, Math.min(15, db))) / 39) * h;

    // Grid lines
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.45)';
    ctx.lineWidth = 1;
    [30, 60, 100, 250, 500, 1000, 2500, 5000, 10000].forEach((f) => {
      const x = freqToX(f);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    });
    [-18, -12, -6, 0, 6, 12].forEach((db) => {
      const y = dbToY(db);
      ctx.strokeStyle = db === 0 ? 'rgba(148, 163, 184, 0.55)' : 'rgba(51, 65, 85, 0.35)';
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    });

    // Curve fill & stroke
    const yZero = dbToY(0);
    ctx.beginPath();
    ctx.moveTo(0, yZero);
    for (let px = 0; px <= w; px += 2) {
      const f = Math.pow(10, Math.log10(20) + (px / w) * (Math.log10(20000) - Math.log10(20)));
      const db = evalMatrixBusCurveDb(f, selectedBus);
      ctx.lineTo(px, dbToY(db));
    }
    ctx.lineTo(w, yZero);
    ctx.closePath();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.fill();

    ctx.beginPath();
    for (let px = 0; px <= w; px += 2) {
      const f = Math.pow(10, Math.log10(20) + (px / w) * (Math.log10(20000) - Math.log10(20)));
      const db = evalMatrixBusCurveDb(f, selectedBus);
      const y = dbToY(db);
      if (px === 0) ctx.moveTo(px, y);
      else ctx.lineTo(px, y);
    }
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Marker dots for HPF, Low, Mid, High, LPF
    const markers: { f: number; db: number; color: string; lbl: string }[] = [];
    if (selectedBus.hpfOn) {
      markers.push({ f: selectedBus.hpfFreq, db: -3, color: '#f59e0b', lbl: `HPF ${formatHzCompact(selectedBus.hpfFreq)}` });
    }
    if (selectedBus.eqOn) {
      markers.push({ f: selectedBus.eqBands.low.freq, db: selectedBus.eqBands.low.gain, color: '#22c55e', lbl: 'L' });
      markers.push({ f: selectedBus.eqBands.mid.freq, db: selectedBus.eqBands.mid.gain, color: '#a855f7', lbl: 'M' });
      markers.push({ f: selectedBus.eqBands.high.freq, db: selectedBus.eqBands.high.gain, color: '#38bdf8', lbl: 'H' });
    }
    if (selectedBus.lpfOn) {
      markers.push({ f: selectedBus.lpfFreq, db: -3, color: '#fb7185', lbl: `LPF ${formatHzCompact(selectedBus.lpfFreq)}` });
    }
    ctx.font = 'bold 9px monospace';
    markers.forEach((m) => {
      const x = freqToX(m.f);
      const y = dbToY(m.db);
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.arc(x, y, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillText(m.lbl, Math.min(w - 42, x + 5), Math.max(10, y - 4));
    });
  }, [viewMode, selectedBus]);

  const visibleSources = useMemo(() => {
    if (matrixMr32.sourceBank === 'BUSES') return MATRIX_BUS_SOURCES;
    if (matrixMr32.sourceBank === 'CH1_16') return MATRIX_CHANNEL_SOURCES.slice(0, 16);
    if (matrixMr32.sourceBank === 'CH17_32') return MATRIX_CHANNEL_SOURCES.slice(16, 32);
    // ACTIVE: show any source currently enabled on at least one Matrix bus
    return MATRIX_ALL_SOURCES.filter((src) =>
      MATRIX_BUS_IDS.some((mId) => matrixMr32.buses[mId]?.crosspoints[src.id]?.on),
    );
  }, [matrixMr32.buses, matrixMr32.sourceBank]);

  const selectedCrosspoint: MatrixCrosspoint =
    selectedBus.crosspoints[matrixMr32.selectedSourceId] ?? DEFAULT_XP;
  const selectedSourceMeta = formatMatrixSourceLabel(matrixMr32.selectedSourceId, channels);
  const selectedDist = delayMsToDistance(selectedBus.delayMs, matrixMr32.tempCelsius);

  const displayMeterList =
    meterTab === 'CH1-16'
      ? channels.filter((c) => c.id >= 1 && c.id <= 16)
      : meterTab === 'CH17-32'
        ? channels.filter((c) => c.id >= 17 && c.id <= 32)
        : meterTab === 'MIXBUS'
          ? channels.filter((c) => c.id >= 37 && c.id <= 44)
          : meterTab === 'AUXFX'
            ? channels.filter((c) => (c.id >= 33 && c.id <= 36) || (c.id >= 45 && c.id <= 50))
            : channels.filter((c) => c.id >= 51 && c.id <= 63);

  const bankButtons: { layer: BankLayerId; label: string }[] = [
    { layer: '1-12fx', label: '1-12+FX' },
    { layer: '1-8', label: 'CH1-8' },
    { layer: '9-16', label: 'CH9-16' },
    { layer: '17-24', label: 'CH17-24' },
    { layer: '25-32', label: 'CH25-32' },
    { layer: 'FX', label: 'FX RET' },
    { layer: 'GRP', label: 'BUS 1-8' },
    { layer: 'MATRIX', label: 'MATRIX' },
  ];

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-1.5">
      {/* Top Matrix MR32 Navigation + Master Telemetry */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-800 pb-1 shrink-0">
        <div className="flex items-center gap-1 flex-wrap">
          <span className="text-[8px] font-mono-tech font-extrabold text-amber-300 tracking-wider px-1.5 py-0.5 bg-amber-950/40 border border-amber-500/40 rounded">
            MATRIX MR32
          </span>
          {(
            [
              ['LIVE_LEDS', 'MATRIX LED LIVE'],
              ['MATRIX_MR32', 'ROUTING 32×6'],
              ['ZONE_DSP', 'ZONE DSP & DELAY'],
              ['ALIGN_PHA', 'ALIGN / PHA'],
              ['METERS_TOOLS', 'METERS & TOOLS'],
            ] as [MatrixViewMode, string][]
          ).map(([mode, lbl]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setViewMode(mode)}
              aria-pressed={viewMode === mode}
              className={`hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold whitespace-nowrap ${viewMode === mode ? 'active-blue' : ''}`}
            >
              {lbl}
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

      {/* TAB 0: 4D LIVE SIGNAL LED MATRIX + SIGNAL FLOW DIAGRAM */}
      {viewMode === 'LIVE_LEDS' && (
        <div className="mx4d-root flex-1 min-h-0 flex flex-col gap-2 overflow-y-auto pr-0.5 rounded-lg">
          <LiveSignalMatrixGrid
            channels={channels}
            selectedChannel={selectedChannel}
            matrixMr32={matrixMr32}
            onSelectChannel={onSelectChannel}
            onUpdateChannel={onUpdateChannel}
            onUpdateMatrixCrosspoint={onUpdateMatrixCrosspoint}
            onRegisterLiveTick={(fn) => {
              liveGridTickRef.current = fn;
            }}
          />
          <SignalFlowLinkDiagram
            channels={channels}
            selectedChId={selectedChannel.id}
            matrixMr32={matrixMr32}
            outputDevices={outputDevices}
            multiOutputRoutes={multiOutputRoutes}
            onSelectChannel={onSelectChannel}
            onUpdateChannel={onUpdateChannel}
            onOpenEffectsSlot={onOpenEffectsSlot}
            onOpenConnect={onOpenConnect}
            onRegisterLiveTick={(fn) => {
              signalFlowTickRef.current = fn;
            }}
          />
        </div>
      )}

      {/* TAB 1: MATRIX MR32 32×6 ROUTING & OUTPUT MASTERS */}
      {viewMode === 'MATRIX_MR32' && (
        <div className="flex-1 min-h-0 flex flex-col gap-1.5 overflow-hidden">
          {/* 6 Matrix Output Master Cards */}
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 shrink-0">
            {MATRIX_BUS_IDS.map((mId, idx) => {
              const bus = matrixMr32.buses[mId];
              const isSel = matrixMr32.selectedMatrixId === mId;
              const activeCount = Object.values(bus.crosspoints).filter((x) => x.on).length;
              const oddLink = mId === 1 || mId === 3 || mId === 5 ? mId : null;
              return (
                <div
                  key={mId}
                  onClick={() => onSelectMatrixBus(mId)}
                  className={`rounded border p-1 flex flex-col gap-1 cursor-pointer transition-colors ${
                    isSel
                      ? 'bg-sky-950/50 border-sky-400 ring-1 ring-sky-400/60'
                      : 'bg-[#080d17] border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[7.5px] font-mono-tech font-extrabold text-amber-300">
                      MTX {mId}
                    </span>
                    <span className="text-[6.5px] font-mono-tech text-slate-400">
                      {activeCount} IN • {bus.delayMs.toFixed(1)}ms
                    </span>
                  </div>
                  <div className="flex items-stretch gap-1 h-[34px]">
                    <div className="flex-1 min-w-0 flex flex-col justify-between">
                      <div className="text-[7.5px] font-bold text-slate-100 truncate">
                        {bus.name}
                      </div>
                      <div className="flex items-center gap-0.5 text-[7px] font-mono-tech">
                        <span className={bus.mute ? 'text-rose-400 font-bold' : 'text-emerald-300 font-bold'}>
                          {bus.mute ? 'MUTED' : `${faderToDbLabel(bus.faderPct)}dB`}
                        </span>
                        {bus.limiterOn && (
                          <span className="text-[6px] text-amber-300/90 ml-auto">LIM</span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-stretch gap-0.5 shrink-0">
                      <div className="seg-led-col w-2">
                        <div
                          ref={(el) => {
                            if (el) mtxLevelRefs.current.set(idx, el);
                            else mtxLevelRefs.current.delete(idx);
                          }}
                          className="seg-led-fill"
                          style={{ height: '6%' }}
                        />
                      </div>
                      <div className="seg-led-col w-1">
                        <div
                          ref={(el) => {
                            if (el) mtxGrRefs.current.set(idx, el);
                            else mtxGrRefs.current.delete(idx);
                          }}
                          className="seg-gr-fill"
                          style={{ height: '0%' }}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateMatrixBus(mId, (b) => ({ mute: !b.mute }));
                      }}
                      className={`hw-btn flex-1 py-0.5 rounded text-[6.5px] font-extrabold ${bus.mute ? 'active-red' : 'text-slate-300'}`}
                    >
                      MUTE
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateMatrixBus(mId, (b) => ({ solo: !b.solo }));
                      }}
                      className={`hw-btn flex-1 py-0.5 rounded text-[6.5px] font-extrabold ${bus.solo ? 'active-amber' : 'text-slate-300'}`}
                    >
                      SOLO
                    </button>
                    {oddLink && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleMatrixLink(oddLink);
                        }}
                        title={`Link Stereo MTX ${oddLink}-${oddLink + 1}`}
                        className={`hw-btn px-1 py-0.5 rounded text-[6px] font-extrabold ${bus.linkedNext ? 'active-green' : 'text-slate-400'}`}
                      >
                        LNK
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Source Bank Filter + Quick Presets */}
          <div className="flex flex-wrap items-center justify-between gap-1 bg-[#070b13] border border-slate-800 rounded px-1.5 py-1 shrink-0">
            <div className="flex items-center gap-1 flex-wrap">
              <span className="text-[7px] font-mono-tech font-bold text-slate-400">SRC BANK:</span>
              {(
                [
                  ['BUSES', 'MAIN / BUS / FX (20)'],
                  ['CH1_16', 'CH 01–16'],
                  ['CH17_32', 'CH 17–32'],
                  ['ACTIVE', 'ACTIVE'],
                ] as [MatrixSourceBank, string][]
              ).map(([bk, lbl]) => (
                <button
                  key={bk}
                  type="button"
                  onClick={() => onChangeMatrixSourceBank(bk)}
                  aria-pressed={matrixMr32.sourceBank === bk}
                  className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold ${matrixMr32.sourceBank === bk ? 'active-green' : ''}`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1 flex-wrap">
              <span className="text-[7px] font-mono-tech font-bold text-slate-400">MACRO:</span>
              {(
                [
                  ['foh_sub_delay', 'FOH+SUB'],
                  ['split_zones', 'ZONES'],
                  ['broadcast_mix', 'STREAM'],
                  ['mono_fill', 'MONO FILL'],
                  ['flat_reset', 'FLAT'],
                ] as [MatrixMr32PresetId, string][]
              ).map(([pid, lbl]) => (
                <button
                  key={pid}
                  type="button"
                  onClick={() => onApplyMatrixPreset(pid)}
                  className="hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold text-amber-200"
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          {/* 32-Source x 6-Matrix Crosspoint Grid */}
          <div className="flex-1 min-h-[110px] overflow-y-auto bg-[#04070d] border border-slate-800 rounded">
            {visibleSources.length === 0 ? (
              <div className="h-full flex items-center justify-center text-[10px] text-slate-400 p-4">
                Chưa có nguồn nào đang bật trong các kênh Matrix. Chọn bank MAIN / BUS / FX hoặc CH 01–32 để định tuyến.
              </div>
            ) : (
              <table className="w-full border-collapse text-[7.5px] font-mono-tech">
                <thead className="sticky top-0 z-10 bg-[#0c1322] border-b border-slate-700">
                  <tr>
                    <th className="text-left px-2 py-1 text-slate-300 font-extrabold w-[135px]">
                      SOURCE ({visibleSources.length})
                    </th>
                    {MATRIX_BUS_IDS.map((mId) => {
                      const bus = matrixMr32.buses[mId];
                      const isSel = matrixMr32.selectedMatrixId === mId;
                      return (
                        <th
                          key={mId}
                          onClick={() => onSelectMatrixBus(mId)}
                          className={`px-1 py-1 text-center cursor-pointer border-l border-slate-800 ${
                            isSel ? 'bg-sky-950/70 text-sky-200' : 'text-slate-300'
                          }`}
                        >
                          <div className="font-extrabold">MTX {mId}</div>
                          <div className="text-[6.5px] text-amber-300/90 truncate max-w-[78px] mx-auto">
                            {bus.name}
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {visibleSources.map((src) => {
                    const liveLbl = formatMatrixSourceLabel(src.id, channels);
                    const isRowSel = matrixMr32.selectedSourceId === src.id;
                    return (
                      <tr
                        key={src.id}
                        className={`border-b border-slate-900/90 ${isRowSel ? 'bg-slate-900/80' : 'hover:bg-slate-900/40'}`}
                      >
                        <td
                          onClick={() => onSelectMatrixSource(src.id)}
                          className="px-2 py-1 cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className={`font-extrabold ${isRowSel ? 'text-sky-300' : 'text-slate-200'}`}>
                              {liveLbl.code}
                            </span>
                            <span className="text-[6.5px] text-slate-400 truncate max-w-[70px]">
                              {liveLbl.name}
                            </span>
                          </div>
                        </td>
                        {MATRIX_BUS_IDS.map((mId) => {
                          const xp = matrixMr32.buses[mId].crosspoints[src.id] ?? DEFAULT_XP;
                          const isCellSel = isRowSel && matrixMr32.selectedMatrixId === mId;
                          return (
                            <td key={mId} className="p-0.5 border-l border-slate-800/70 text-center">
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectMatrixBus(mId);
                                  onSelectMatrixSource(src.id);
                                  onUpdateMatrixCrosspoint(mId, src.id, (cur) => ({
                                    on: !cur.on,
                                  }));
                                }}
                                aria-pressed={xp.on}
                                className={`w-full py-1 px-1 rounded text-[7px] font-mono-tech font-bold flex items-center justify-center gap-1 transition-colors ${
                                  xp.on
                                    ? isCellSel
                                      ? 'bg-emerald-600/80 text-white ring-1 ring-amber-300'
                                      : 'bg-emerald-950/75 text-emerald-200 border border-emerald-500/50'
                                    : isCellSel
                                      ? 'bg-slate-800 text-slate-200 ring-1 ring-sky-400'
                                      : 'bg-[#080c15] text-slate-500 hover:bg-slate-800/70'
                                }`}
                              >
                                {xp.on ? (
                                  <>
                                    <span>{faderToDbLabel(xp.levelPct)}</span>
                                    <span className="text-[6px] opacity-80">{xp.tap}</span>
                                    {xp.polarity && <span className="text-rose-300">Ø</span>}
                                  </>
                                ) : (
                                  <span>—</span>
                                )}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {/* Crosspoint Fine Inspector Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#080c14] border border-slate-800 rounded px-2 py-1 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[7.5px] font-mono-tech font-extrabold text-sky-300 truncate">
                {selectedSourceMeta.code} → MTX {selectedBus.id} ({selectedBus.name})
              </span>
              <button
                type="button"
                onClick={() =>
                  onUpdateMatrixCrosspoint(selectedBus.id, matrixMr32.selectedSourceId, (cur) => ({
                    on: !cur.on,
                  }))
                }
                aria-pressed={selectedCrosspoint.on}
                className={`hw-btn px-2 py-0.5 rounded text-[7px] font-extrabold ${selectedCrosspoint.on ? 'active-green' : 'text-slate-300'}`}
              >
                {selectedCrosspoint.on ? 'ROUTE ON' : 'ROUTE OFF'}
              </button>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[7px] font-mono-tech text-slate-400">SEND:</span>
              <input
                type="range"
                min={0}
                max={100}
                value={selectedCrosspoint.levelPct}
                aria-label="Matrix crosspoint send level"
                onChange={(e) => {
                  const val = Number(e.target.value);
                  onUpdateMatrixCrosspoint(selectedBus.id, matrixMr32.selectedSourceId, () => ({
                    on: val > 0,
                    levelPct: val,
                  }));
                }}
                className="w-24 accent-sky-400 cursor-pointer"
              />
              <span className="text-[7.5px] font-mono-tech font-bold text-emerald-300 w-10 text-right tabular-nums">
                {faderToDbLabel(selectedCrosspoint.levelPct)}dB
              </span>
              <button
                type="button"
                onClick={() =>
                  onUpdateMatrixCrosspoint(selectedBus.id, matrixMr32.selectedSourceId, () => ({
                    on: true,
                    levelPct: 82,
                  }))
                }
                className="hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-mono-tech text-cyan-300"
              >
                0dB
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateMatrixCrosspoint(selectedBus.id, matrixMr32.selectedSourceId, (cur) => ({
                    tap: cur.tap === 'PRE' ? 'POST' : 'PRE',
                  }))
                }
                className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-mono-tech font-extrabold ${
                  selectedCrosspoint.tap === 'PRE' ? 'active-amber' : 'active-blue'
                }`}
              >
                {selectedCrosspoint.tap}
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateMatrixCrosspoint(selectedBus.id, matrixMr32.selectedSourceId, (cur) => ({
                    polarity: !cur.polarity,
                  }))
                }
                className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold ${
                  selectedCrosspoint.polarity ? 'active-red' : 'text-slate-300'
                }`}
              >
                Ø 180°
              </button>
              <button
                type="button"
                onClick={() => onClearMatrixBusRoutes(selectedBus.id)}
                className="hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold text-rose-300"
              >
                CLR MTX{selectedBus.id}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: ZONE DSP, CROSSOVER, 3-BAND PEQ, TIME ALIGNMENT DELAY & LIMITER */}
      {viewMode === 'ZONE_DSP' && (
        <div className="flex-1 min-h-0 flex flex-col gap-1.5 overflow-hidden">
          {/* Matrix Bus Tabs + DSP Copy/Paste/Reset */}
          <div className="flex flex-wrap items-center justify-between gap-1 shrink-0">
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {MATRIX_BUS_IDS.map((mId) => {
                const b = matrixMr32.buses[mId];
                const act = matrixMr32.selectedMatrixId === mId;
                return (
                  <button
                    key={mId}
                    type="button"
                    onClick={() => onSelectMatrixBus(mId)}
                    className={`hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold shrink-0 ${
                      act ? 'active-blue' : ''
                    }`}
                  >
                    MTX {mId}: {b.name}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setCopiedBusDsp(extractMatrixBusDspClipboard(selectedBus))}
                title={`Copy toàn bộ DSP (EQ/HPF/LPF/Delay/Limiter) từ MTX ${selectedBus.id}`}
                className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold text-cyan-300"
              >
                COPY DSP
              </button>
              <button
                type="button"
                disabled={!copiedBusDsp}
                onClick={() => {
                  if (!copiedBusDsp) return;
                  onUpdateMatrixBus(selectedBus.id, () => ({
                    polarity: copiedBusDsp.polarity,
                    delayMs: copiedBusDsp.delayMs,
                    hpfOn: copiedBusDsp.hpfOn,
                    hpfFreq: copiedBusDsp.hpfFreq,
                    hpfSlope: copiedBusDsp.hpfSlope,
                    lpfOn: copiedBusDsp.lpfOn,
                    lpfFreq: copiedBusDsp.lpfFreq,
                    lpfSlope: copiedBusDsp.lpfSlope,
                    eqOn: copiedBusDsp.eqOn,
                    eqBands: {
                      low: { ...copiedBusDsp.eqBands.low },
                      mid: { ...copiedBusDsp.eqBands.mid },
                      high: { ...copiedBusDsp.eqBands.high },
                    },
                    limiterOn: copiedBusDsp.limiterOn,
                    limiterThrDb: copiedBusDsp.limiterThrDb,
                  }));
                }}
                title={`Paste DSP đã copy vào MTX ${selectedBus.id} (giữ nguyên tên & routing)`}
                className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold text-emerald-300 ${
                  !copiedBusDsp ? 'opacity-40 cursor-not-allowed' : ''
                }`}
              >
                PASTE DSP
              </button>
              <button
                type="button"
                onClick={() => onUpdateMatrixBus(selectedBus.id, () => buildMatrixBusFlatDspPatch())}
                title={`Đưa EQ, HPF/LPF, Delay và Polarity của MTX ${selectedBus.id} về mặc định`}
                className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold text-amber-300"
              >
                ↺ FLAT DSP
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 gap-1.5 overflow-y-auto pr-0.5">
            {/* Left Column: Response Canvas + Zone Output Fader */}
            <div className="md:col-span-7 flex flex-col gap-1.5 min-h-0">
              <div className="flex-1 min-h-[110px] bg-[#04070d] border border-slate-800 rounded p-1 flex flex-col">
                <div className="flex items-center justify-between text-[7px] font-mono-tech text-slate-400 px-1 mb-0.5">
                  <span>MTX {selectedBus.id} ZONE DSP RESPONSE (20Hz – 20kHz)</span>
                  <span className="text-sky-300">
                    {selectedBus.hpfOn ? `HPF ${selectedBus.hpfFreq}Hz/${selectedBus.hpfSlope}dB` : 'HPF OFF'} •{' '}
                    {selectedBus.lpfOn ? `LPF ${formatHzCompact(selectedBus.lpfFreq)}/${selectedBus.lpfSlope}dB` : 'LPF OFF'}
                  </span>
                </div>
                <canvas
                  ref={dspCurveCanvasRef}
                  className="w-full flex-1 min-h-[84px] rounded"
                />
              </div>

              {/* Zone Output & Naming Bar */}
              <div className="bg-[#080c14] border border-slate-800 rounded p-1.5 flex flex-wrap items-center justify-between gap-1.5 shrink-0">
                <div className="flex items-center gap-1">
                  <span className="text-[7px] font-mono-tech text-slate-400">NAME:</span>
                  <input
                    type="text"
                    maxLength={14}
                    value={selectedBus.name}
                    aria-label="Matrix zone name"
                    onChange={(e) =>
                      onUpdateMatrixBus(selectedBus.id, () => ({ name: e.target.value }))
                    }
                    className="w-24 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[8px] font-mono-tech font-bold text-amber-200"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateMatrixBus(selectedBus.id, (b) => ({ polarity: !b.polarity }))
                    }
                    className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold ${
                      selectedBus.polarity ? 'active-red' : 'text-slate-300'
                    }`}
                  >
                    Ø POL
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateMatrixBus(selectedBus.id, (b) => ({ mute: !b.mute }))
                    }
                    className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold ${
                      selectedBus.mute ? 'active-red' : 'text-slate-300'
                    }`}
                  >
                    MUTE
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="text-[7px] font-mono-tech text-slate-400">OUT:</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={selectedBus.faderPct}
                    aria-label="Matrix output fader"
                    onChange={(e) =>
                      onUpdateMatrixBus(selectedBus.id, () => ({
                        faderPct: Number(e.target.value),
                      }))
                    }
                    className="w-24 accent-amber-400 cursor-pointer"
                  />
                  <span className="text-[8px] font-mono-tech font-extrabold text-emerald-300 w-11 text-right tabular-nums">
                    {faderToDbLabel(selectedBus.faderPct)}dB
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateMatrixBus(selectedBus.id, () => ({ faderPct: 82 }))
                    }
                    className="hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-mono-tech text-cyan-300"
                  >
                    0dB
                  </button>
                </div>
              </div>
            </div>

            {/* Right Column: Delay Alignment, HPF/LPF Crossover, 3-Band EQ, Limiter */}
            <div className="md:col-span-5 flex flex-col gap-1.5">
              {/* Time Alignment Delay */}
              <div className="bg-[#080c14] border border-slate-800 rounded p-1.5 flex flex-col gap-1">
                <div className="flex items-center justify-between text-[7.5px] font-mono-tech">
                  <span className="font-extrabold text-amber-300">TIME ALIGNMENT DELAY</span>
                  <div className="flex items-center gap-1">
                    <span className="text-slate-400">TEMP:</span>
                    <select
                      aria-label="Speed of sound temperature"
                      value={matrixMr32.tempCelsius}
                      onChange={(e) => onChangeMatrixTemp(Number(e.target.value))}
                      className="bg-slate-950 border border-slate-700 rounded px-1 py-0 text-[7px] text-sky-300"
                    >
                      {[15, 20, 25, 30, 35].map((tc) => (
                        <option key={tc} value={tc}>
                          {tc}°C
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateMatrixBus(selectedBus.id, (b) => ({
                        delayMs: Math.max(0, Number((b.delayMs - 0.5).toFixed(1))),
                      }))
                    }
                    className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-mono-tech"
                  >
                    -0.5
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={150}
                    step={0.1}
                    value={selectedBus.delayMs}
                    aria-label="Matrix acoustic delay milliseconds"
                    onChange={(e) =>
                      onUpdateMatrixBus(selectedBus.id, () => ({
                        delayMs: Number(e.target.value),
                      }))
                    }
                    className="flex-1 accent-amber-400 cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateMatrixBus(selectedBus.id, (b) => ({
                        delayMs: Math.min(150, Number((b.delayMs + 0.5).toFixed(1))),
                      }))
                    }
                    className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-mono-tech"
                  >
                    +0.5
                  </button>
                </div>
                <div className="flex items-center justify-between text-[7.5px] font-mono-tech tabular-nums">
                  <span className="font-extrabold text-sky-300">
                    {selectedBus.delayMs.toFixed(1)} ms
                  </span>
                  <span className="text-emerald-300">
                    {selectedDist.meters.toFixed(2)} m / {selectedDist.feet.toFixed(1)} ft
                  </span>
                  <button
                    type="button"
                    onClick={() => onUpdateMatrixBus(selectedBus.id, () => ({ delayMs: 0 }))}
                    className="hw-btn px-1 py-0 rounded text-[6.5px] text-slate-300"
                  >
                    0 ms
                  </button>
                </div>
              </div>

              {/* Crossover HPF / LPF */}
              <div className="bg-[#080c14] border border-slate-800 rounded p-1.5 flex flex-col gap-1">
                <div className="flex items-center justify-between gap-1 text-[7px] font-mono-tech">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateMatrixBus(selectedBus.id, (b) => ({ hpfOn: !b.hpfOn }))
                    }
                    className={`hw-btn px-1.5 py-0.5 rounded font-extrabold ${
                      selectedBus.hpfOn ? 'active-amber' : 'text-slate-400'
                    }`}
                  >
                    HPF {selectedBus.hpfOn ? 'ON' : 'OFF'}
                  </button>
                  <input
                    type="range"
                    min={20}
                    max={400}
                    step={2}
                    value={selectedBus.hpfFreq}
                    aria-label="Matrix HPF frequency"
                    onChange={(e) =>
                      onUpdateMatrixBus(selectedBus.id, () => ({
                        hpfFreq: Number(e.target.value),
                      }))
                    }
                    className="flex-1 accent-amber-400"
                  />
                  <span className="w-10 text-right text-amber-300 font-bold">
                    {selectedBus.hpfFreq}Hz
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateMatrixBus(selectedBus.id, (b) => ({
                        hpfSlope: b.hpfSlope === 24 ? 12 : 24,
                      }))
                    }
                    className="hw-btn px-1 py-0.5 rounded text-[6.5px]"
                  >
                    {selectedBus.hpfSlope}dB
                  </button>
                </div>

                <div className="flex items-center justify-between gap-1 text-[7px] font-mono-tech">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateMatrixBus(selectedBus.id, (b) => ({ lpfOn: !b.lpfOn }))
                    }
                    className={`hw-btn px-1.5 py-0.5 rounded font-extrabold ${
                      selectedBus.lpfOn ? 'active-red' : 'text-slate-400'
                    }`}
                  >
                    LPF {selectedBus.lpfOn ? 'ON' : 'OFF'}
                  </button>
                  <input
                    type="range"
                    min={60}
                    max={18000}
                    step={10}
                    value={selectedBus.lpfFreq}
                    aria-label="Matrix LPF frequency"
                    onChange={(e) =>
                      onUpdateMatrixBus(selectedBus.id, () => ({
                        lpfFreq: Number(e.target.value),
                      }))
                    }
                    className="flex-1 accent-rose-400"
                  />
                  <span className="w-10 text-right text-rose-300 font-bold">
                    {formatHzCompact(selectedBus.lpfFreq)}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateMatrixBus(selectedBus.id, (b) => ({
                        lpfSlope: b.lpfSlope === 24 ? 12 : 24,
                      }))
                    }
                    className="hw-btn px-1 py-0.5 rounded text-[6.5px]"
                  >
                    {selectedBus.lpfSlope}dB
                  </button>
                </div>
              </div>

              {/* 3-Band Zone PEQ */}
              <div className="bg-[#080c14] border border-slate-800 rounded p-1.5 flex flex-col gap-1">
                <div className="flex items-center justify-between text-[7px] font-mono-tech">
                  <span className="font-extrabold text-sky-300">ZONE 3-BAND EQ</span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateMatrixBus(selectedBus.id, (b) => ({ eqOn: !b.eqOn }))
                    }
                    className={`hw-btn px-1.5 py-0.5 rounded font-extrabold ${
                      selectedBus.eqOn ? 'active-green' : 'text-slate-400'
                    }`}
                  >
                    EQ {selectedBus.eqOn ? 'ON' : 'BYP'}
                  </button>
                </div>
                {(
                  [
                    ['low', 'LOW', 30, 350, 'accent-emerald-400'],
                    ['mid', 'MID', 150, 5000, 'accent-purple-400'],
                    ['high', 'HIGH', 1500, 16000, 'accent-sky-400'],
                  ] as ['low' | 'mid' | 'high', string, number, number, string][]
                ).map(([bandKey, lbl, minHz, maxHz, accent]) => {
                  const bd = selectedBus.eqBands[bandKey];
                  return (
                    <div key={bandKey} className="grid grid-cols-12 items-center gap-1 text-[7px] font-mono-tech">
                      <span className="col-span-2 font-bold text-slate-300">{lbl}</span>
                      <input
                        type="range"
                        min={minHz}
                        max={maxHz}
                        step={bandKey === 'high' ? 100 : 5}
                        value={bd.freq}
                        aria-label={`Matrix ${lbl} frequency`}
                        onChange={(e) =>
                          onUpdateMatrixBus(selectedBus.id, (b) => ({
                            eqBands: {
                              ...b.eqBands,
                              [bandKey]: { ...b.eqBands[bandKey], freq: Number(e.target.value) },
                            },
                          }))
                        }
                        className={`col-span-4 ${accent}`}
                      />
                      <span className="col-span-2 text-slate-400 text-right">
                        {formatHzCompact(bd.freq)}
                      </span>
                      <input
                        type="range"
                        min={-12}
                        max={12}
                        step={0.5}
                        value={bd.gain}
                        aria-label={`Matrix ${lbl} gain`}
                        onChange={(e) =>
                          onUpdateMatrixBus(selectedBus.id, (b) => ({
                            eqBands: {
                              ...b.eqBands,
                              [bandKey]: { ...b.eqBands[bandKey], gain: Number(e.target.value) },
                            },
                          }))
                        }
                        className={`col-span-3 ${accent}`}
                      />
                      <span className="col-span-1 text-right text-emerald-300 font-bold">
                        {bd.gain >= 0 ? `+${bd.gain}` : bd.gain}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Safety Limiter */}
              <div className="bg-[#080c14] border border-slate-800 rounded p-1.5 flex flex-col gap-1">
                <div className="flex items-center justify-between gap-1 text-[7px] font-mono-tech">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateMatrixBus(selectedBus.id, (b) => ({ limiterOn: !b.limiterOn }))
                    }
                    className={`hw-btn px-1.5 py-0.5 rounded font-extrabold ${
                      selectedBus.limiterOn ? 'active-amber' : 'text-slate-400'
                    }`}
                  >
                    LIMITER {selectedBus.limiterOn ? 'ON' : 'OFF'}
                  </button>
                  <input
                    type="range"
                    min={-24}
                    max={0}
                    step={0.5}
                    value={selectedBus.limiterThrDb}
                    aria-label="Matrix limiter threshold"
                    onChange={(e) =>
                      onUpdateMatrixBus(selectedBus.id, () => ({
                        limiterThrDb: Number(e.target.value),
                      }))
                    }
                    className="flex-1 accent-amber-400"
                  />
                  <span className="w-12 text-right font-bold text-amber-300">
                    {selectedBus.limiterThrDb.toFixed(1)}dB
                  </span>
                </div>
                <div className="h-1.5 bg-slate-950 border border-slate-800 rounded overflow-hidden">
                  <div
                    ref={dspGrRef}
                    className="h-full bg-gradient-to-r from-amber-400 to-rose-500 transition-none"
                    style={{ width: '0%' }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: METERS & UTILITY TOOLS (ALL EXISTING UTILITY FEATURES PRESERVED) */}
      {viewMode === 'METERS_TOOLS' && (
        <div className="flex-1 min-h-0 flex flex-col gap-1.5">
          {/* Sub-Tabs for 32CH / MixBus / AuxFx / InOut */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 shrink-0">
            <div className="flex items-center gap-1">
              {(['CH1-16', 'CH17-32', 'MIXBUS', 'AUXFX', 'INOUT'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setMeterTab(tab)}
                  aria-pressed={meterTab === tab}
                  className={`hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold whitespace-nowrap ${meterTab === tab ? 'active-blue' : ''}`}
                >
                  {tab}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {bankButtons.map((b) => (
                <button
                  key={b.layer}
                  type="button"
                  onClick={() => onSelectBankLayer(b.layer)}
                  className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-bold shrink-0 ${activeBankLayer === b.layer ? 'active-green' : ''}`}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </div>

          {/* Segmented LED Meter Columns */}
          <div className="flex-1 min-h-[85px] flex items-stretch gap-1 bg-[#05070c] border border-slate-800 rounded p-1.5">
            {displayMeterList.map((c) => (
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
                onClick={() => onRoutePreferredKind('AUTO')}
                className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-bold text-emerald-300"
              >
                Soundcard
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
      )}

      {viewMode === 'ALIGN_PHA' && (
        <SpeakerAlignView
          matrixMr32={matrixMr32}
          onUpdateMatrixBus={onUpdateMatrixBus}
        />
      )}
    </div>
  );
};
