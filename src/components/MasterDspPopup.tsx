import React, { useEffect, useRef, useState } from 'react';
import { MixerChannel, ProQBand } from '../types/mixer';
import { audioEngine } from '../audio/audioEngine';
import { CompGateTransferView } from './lcd/CompGateTransferView';
import { MeterTickPayload } from './lcd/MetersHomeView';
import { DynamicEq6BandRack } from './DynamicEq6BandRack';

const SPEAKER_LIM_STORAGE_KEY = 'htnprox_speaker_lim_v1';

export interface MasterDspPopupProps {
  masterChannel: MixerChannel;
  channels: MixerChannel[];
  roomEqActive: boolean;
  proQBands?: ProQBand[];
  onUpdateProQBands?: (bands: ProQBand[]) => void;
  onToggleRoomEq: () => void;
  onUpdateMaster: (patch: Partial<MixerChannel>) => void;
  onResetMasterEqFlat: () => void;
  onClose: () => void;
  onOpenChannelSettings?: () => void;
  onRegisterLiveTick: (cb: ((info: MeterTickPayload) => void) | null) => void;
}

const fmtDb = (v: number, digits = 1): string => {
  if (!Number.isFinite(v) || v <= -69.5) return '-∞';
  return v.toFixed(digits);
};

export const MasterDspPopup: React.FC<MasterDspPopupProps> = ({
  masterChannel: m,
  channels,
  roomEqActive,
  proQBands,
  onUpdateProQBands,
  onToggleRoomEq,
  onUpdateMaster,
  onResetMasterEqFlat,
  onClose,
  onOpenChannelSettings,
  onRegisterLiveTick,
}) => {
  const [activeTab, setActiveTab] = useState<'dyneq6' | 'dynamics'>('dyneq6');
  const compGateTickRef = useRef<((info: MeterTickPayload) => void) | null>(null);
  const [limEnabled, setLimEnabled] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(SPEAKER_LIM_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.enabled === 'boolean') return parsed.enabled;
      }
    } catch {
      // ignore storage errors
    }
    return true;
  });
  const [limCeilingDb, setLimCeilingDb] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(SPEAKER_LIM_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.ceilingDb === 'number') {
          return Math.max(-6, Math.min(0, parsed.ceilingDb));
        }
      }
    } catch {
      // ignore storage errors
    }
    return -0.3;
  });
  const [telemetry, setTelemetry] = useState(() => audioEngine.getMasterLoudnessTelemetry());

  useEffect(() => {
    audioEngine.setSpeakerProtection({ enabled: limEnabled, ceilingDb: limCeilingDb });
    try {
      localStorage.setItem(
        SPEAKER_LIM_STORAGE_KEY,
        JSON.stringify({ enabled: limEnabled, ceilingDb: limCeilingDb }),
      );
    } catch {
      // ignore storage errors
    }
    setTelemetry(audioEngine.getMasterLoudnessTelemetry());
  }, [limEnabled, limCeilingDb]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setTelemetry(audioEngine.getMasterLoudnessTelemetry());
    }, 100);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    onRegisterLiveTick((info) => compGateTickRef.current?.(info));
    return () => onRegisterLiveTick(null);
  }, [onRegisterLiveTick]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const updateBand = (key: 'low' | 'lomid' | 'himid' | 'high', gain: number) => {
    onUpdateMaster({
      eqOn: true,
      eqBands: {
        ...m.eqBands,
        [key]: { ...m.eqBands[key], gain },
      },
    });
  };

  const handleResetLoudness = () => {
    audioEngine.resetLoudnessStats();
    setTelemetry(audioEngine.getMasterLoudnessTelemetry());
  };

  const corr = Math.max(-1, Math.min(1, telemetry.phaseCorrelation));
  const corrPct = ((corr + 1) / 2) * 100;
  const corrColor = corr >= 0.2 ? 'bg-emerald-400' : corr >= -0.2 ? 'bg-amber-400' : 'bg-rose-500';
  const grAbs = Math.max(0, Math.abs(telemetry.limiterGrDb));
  const grPct = Math.min(100, (grAbs / 12) * 100);
  const peakHot = telemetry.truePeakHoldDb >= limCeilingDb - 0.1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="app-popup-surface w-full max-w-5xl max-h-[92vh] rounded-2xl border border-sky-500/45 bg-gradient-to-b from-[#101829] via-[#0a0f1c] to-[#060911] shadow-[0_28px_80px_rgba(0,0,0,0.9)] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-800/90 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="px-2.5 py-1 rounded-lg bg-sky-600/30 border border-sky-400/70 text-xs font-extrabold text-sky-100">
              MASTER L/R
            </div>
            <div>
              <div className="text-sm font-extrabold text-white leading-tight">
                Master DSP — 6-Band Dynamic EQ · Limiter · Comp
              </div>
              <div className="text-[10px] font-mono-tech text-slate-400">
                Chỉnh trực tiếp tổng âm thanh đầu ra &amp; bảo vệ loa sân khấu
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center bg-slate-950 border border-slate-800 rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => setActiveTab('dyneq6')}
                className={`px-2.5 py-1 rounded-md text-[10px] font-extrabold cursor-pointer transition ${
                  activeTab === 'dyneq6'
                    ? 'bg-emerald-500/25 border border-emerald-400/80 text-emerald-200'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                6-BAND DYN EQ
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('dynamics')}
                className={`px-2.5 py-1 rounded-md text-[10px] font-extrabold cursor-pointer transition ${
                  activeTab === 'dynamics'
                    ? 'bg-amber-500/25 border border-amber-400/80 text-amber-200'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                LOUDNESS / COMP / GATE
              </button>
            </div>
            {onOpenChannelSettings && (
              <button
                type="button"
                onClick={onOpenChannelSettings}
                className="px-2.5 py-1 rounded-lg border border-sky-400/60 bg-sky-500/20 hover:bg-sky-500/30 text-[10px] font-extrabold text-sky-100 cursor-pointer"
              >
                Cài đặt kênh
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng Master DSP"
              className="w-8 h-8 rounded-full bg-slate-900 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="p-3 flex flex-col gap-2.5 overflow-y-auto flex-1 min-h-0">
          {activeTab === 'dyneq6' && (
            <>
              <DynamicEq6BandRack
                storageKey="htnprox_master_dyneq6_v1"
                seedProQBands={proQBands}
                bypassed={!roomEqActive}
                rtaTint="blue"
                onSyncProQBands={onUpdateProQBands}
                onOpenChannelSettings={onOpenChannelSettings}
                titleLabel="Master L/R — 6-Band Dynamic Mastering EQ (Live RTA)"
              />
              {/* Compact MASTER DYNAMICS live strip */}
              <div className="rounded-xl border border-sky-500/30 bg-gradient-to-r from-[#081227] via-[#060d1c] to-[#081227] px-3 py-2 flex flex-col gap-2 shrink-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[9.5px] font-extrabold tracking-widest text-sky-300 uppercase">
                      MASTER DYNAMICS
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-[8.5px] font-mono-tech font-bold text-amber-300 tabular-nums">
                      GR -{grAbs.toFixed(1)} dB
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-[8.5px] font-mono-tech font-bold text-emerald-300 tabular-nums">
                      LUFS {fmtDb(telemetry.shortTermLufs)}
                    </span>
                    <span className={`px-1.5 py-0.5 rounded border text-[8.5px] font-mono-tech font-bold tabular-nums ${peakHot ? 'border-rose-400 bg-rose-950/50 text-rose-300' : 'border-slate-700 bg-slate-900 text-sky-300'}`}>
                      TP {fmtDb(telemetry.truePeakDb)} dBTP
                    </span>
                  </div>
                  <div className="w-36 sm:w-48 h-2 rounded-full bg-slate-950 border border-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-emerald-400 via-amber-400 to-rose-500 transition-[width] duration-75"
                      style={{ width: `${grPct}%` }}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <label className="flex flex-col gap-0.5 text-[8px] font-mono-tech">
                    <div className="flex justify-between">
                      <span className="font-bold text-amber-300">COMP THR</span>
                      <span className="text-white font-extrabold tabular-nums">{m.compThr} dB</span>
                    </div>
                    <input
                      type="range"
                      min={-48}
                      max={0}
                      step={1}
                      value={m.compThr}
                      onChange={(e) => onUpdateMaster({ compOn: true, compThr: Number(e.target.value) })}
                      className="w-full h-1.5 accent-amber-400 cursor-pointer"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5 text-[8px] font-mono-tech">
                    <div className="flex justify-between">
                      <span className="font-bold text-sky-300">COMP</span>
                      <button
                        type="button"
                        onClick={() => onUpdateMaster({ compOn: !m.compOn })}
                        className={`px-1.5 rounded text-[7.5px] font-extrabold cursor-pointer ${m.compOn ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/60' : 'bg-slate-800 text-slate-400'}`}
                      >
                        {m.compOn ? 'ON' : 'OFF'}
                      </button>
                    </div>
                    <div className="text-[8px] text-slate-400 mt-0.5">Nén Bus tổng tự nhiên</div>
                  </label>
                  <label className="flex flex-col gap-0.5 text-[8px] font-mono-tech">
                    <div className="flex justify-between">
                      <span className="font-bold text-emerald-300">GATE THR</span>
                      <span className="text-white font-extrabold tabular-nums">{m.gateThr} dB</span>
                    </div>
                    <input
                      type="range"
                      min={-80}
                      max={-10}
                      step={1}
                      value={m.gateThr}
                      onChange={(e) => onUpdateMaster({ gateOn: true, gateThr: Number(e.target.value) })}
                      className="w-full h-1.5 accent-emerald-400 cursor-pointer"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5 text-[8px] font-mono-tech">
                    <div className="flex justify-between">
                      <span className="font-bold text-rose-300">CEILING</span>
                      <span className="text-white font-extrabold tabular-nums">{limCeilingDb.toFixed(1)} dBTP</span>
                    </div>
                    <input
                      type="range"
                      min={-6}
                      max={0}
                      step={0.1}
                      value={limCeilingDb}
                      disabled={!limEnabled}
                      onChange={(e) => setLimCeilingDb(Number(e.target.value))}
                      className="w-full h-1.5 accent-rose-400 cursor-pointer disabled:opacity-40"
                    />
                  </label>
                </div>
              </div>
            </>
          )}

          {activeTab === 'dynamics' && (
          <>
          {/* Master Loudness & Stage Speaker Protection Card */}
          <div className="rounded-xl border border-amber-500/35 bg-[#0b101b] p-2.5 flex flex-col gap-2 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-extrabold text-amber-300">
                  LOUDNESS &amp; BẢO VỆ LOA
                </span>
                <button
                  type="button"
                  onClick={() => setLimEnabled((v) => !v)}
                  className={`px-2 py-0.5 rounded text-[9px] font-extrabold border cursor-pointer ${
                    limEnabled
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                      : 'bg-rose-950/60 border-rose-500/60 text-rose-300'
                  }`}
                >
                  {limEnabled ? 'LIMITER ON' : 'BYPASS'}
                </button>
                <span
                  className={`px-1.5 py-0.5 rounded text-[9px] font-mono-tech font-extrabold border ${
                    telemetry.clipEvents > 0
                      ? 'bg-rose-600/30 border-rose-400 text-rose-200'
                      : 'bg-slate-900 border-slate-700 text-slate-400'
                  }`}
                >
                  CLIP: {telemetry.clipEvents}
                </span>
              </div>
              <button
                type="button"
                onClick={handleResetLoudness}
                className="hw-btn px-2 py-0.5 rounded text-[9px] font-extrabold text-sky-300 cursor-pointer"
              >
                RESET
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="rounded-lg bg-slate-950/80 border border-slate-800 px-2 py-1.5">
                <div className="text-[8.5px] font-mono-tech text-slate-400">SHORT-TERM LUFS</div>
                <div className="text-sm font-mono-tech font-extrabold text-sky-300 tabular-nums">
                  {fmtDb(telemetry.shortTermLufs)} <span className="text-[9px] text-slate-500">LUFS</span>
                </div>
              </div>
              <div className="rounded-lg bg-slate-950/80 border border-slate-800 px-2 py-1.5">
                <div className="text-[8.5px] font-mono-tech text-slate-400">INTEGRATED LUFS</div>
                <div className="text-sm font-mono-tech font-extrabold text-emerald-300 tabular-nums">
                  {fmtDb(telemetry.integratedLufs)} <span className="text-[9px] text-slate-500">LUFS</span>
                </div>
              </div>
              <div className="rounded-lg bg-slate-950/80 border border-slate-800 px-2 py-1.5">
                <div className="text-[8.5px] font-mono-tech text-slate-400">TRUE PEAK (4×)</div>
                <div
                  className={`text-sm font-mono-tech font-extrabold tabular-nums ${
                    peakHot ? 'text-rose-400' : 'text-amber-300'
                  }`}
                >
                  {fmtDb(telemetry.truePeakDb)} <span className="text-[9px] text-slate-500">dBTP</span>
                </div>
              </div>
              <div className="rounded-lg bg-slate-950/80 border border-slate-800 px-2 py-1.5">
                <div className="text-[8.5px] font-mono-tech text-slate-400">PEAK HOLD</div>
                <div
                  className={`text-sm font-mono-tech font-extrabold tabular-nums ${
                    telemetry.truePeakHoldDb >= -0.1 ? 'text-rose-400' : 'text-slate-100'
                  }`}
                >
                  {fmtDb(telemetry.truePeakHoldDb)} <span className="text-[9px] text-slate-500">dBTP</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
              {/* Ceiling Slider */}
              <div className="rounded-lg bg-slate-950/70 border border-slate-800 px-2 py-1.5 flex flex-col gap-1">
                <div className="flex items-center justify-between text-[9px] font-mono-tech">
                  <span className="font-bold text-amber-300">CEILING</span>
                  <span className="font-extrabold text-white tabular-nums">
                    {limCeilingDb.toFixed(1)} dBTP
                  </span>
                </div>
                <input
                  type="range"
                  min={-6}
                  max={0}
                  step={0.1}
                  value={limCeilingDb}
                  disabled={!limEnabled}
                  onChange={(e) => setLimCeilingDb(Number(e.target.value))}
                  className="w-full h-1.5 cursor-pointer accent-amber-400 disabled:opacity-40"
                />
              </div>

              {/* Limiter GR Meter */}
              <div className="rounded-lg bg-slate-950/70 border border-slate-800 px-2 py-1.5 flex flex-col gap-1">
                <div className="flex items-center justify-between text-[9px] font-mono-tech">
                  <span className="font-bold text-rose-300">LIMITER GR</span>
                  <span className="font-extrabold text-white tabular-nums">
                    -{grAbs.toFixed(1)} dB
                  </span>
                </div>
                <div className="w-full h-2 rounded bg-slate-900 overflow-hidden border border-slate-800">
                  <div
                    className="h-full bg-gradient-to-r from-amber-400 to-rose-500 transition-[width] duration-75"
                    style={{ width: `${grPct}%` }}
                  />
                </div>
              </div>

              {/* Phase Correlation Meter */}
              <div className="rounded-lg bg-slate-950/70 border border-slate-800 px-2 py-1.5 flex flex-col gap-1">
                <div className="flex items-center justify-between text-[9px] font-mono-tech">
                  <span className="font-bold text-cyan-300">PHASE CORR</span>
                  <span
                    className={`font-extrabold tabular-nums ${
                      corr >= 0.2 ? 'text-emerald-300' : corr >= -0.2 ? 'text-amber-300' : 'text-rose-400'
                    }`}
                  >
                    {corr >= 0 ? `+${corr.toFixed(2)}` : corr.toFixed(2)}
                  </span>
                </div>
                <div className="relative w-full h-2 rounded bg-slate-900 overflow-hidden border border-slate-800">
                  <div className="absolute left-1/2 top-0 bottom-0 w-px bg-slate-600" />
                  <div
                    className={`absolute top-0 bottom-0 w-2 -ml-1 rounded-sm transition-[left] duration-75 ${corrColor}`}
                    style={{ left: `${corrPct}%` }}
                  />
                </div>
                <div className="flex justify-between text-[7.5px] font-mono-tech text-slate-500 leading-none">
                  <span>-1</span>
                  <span>0</span>
                  <span>+1</span>
                </div>
              </div>
            </div>
          </div>

          {/* Master 4-Band EQ Card */}
          <div className="rounded-xl border border-sky-500/35 bg-[#0a1120] p-2.5 flex flex-col gap-2 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-extrabold text-sky-300">MASTER EQ</span>
                <button
                  type="button"
                  onClick={() => onUpdateMaster({ eqOn: !m.eqOn })}
                  className={`px-2 py-0.5 rounded text-[9px] font-extrabold border cursor-pointer ${
                    m.eqOn
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                      : 'bg-slate-900 border-slate-700 text-slate-400'
                  }`}
                >
                  {m.eqOn ? 'EQ ON' : 'BYPASS'}
                </button>
                <button
                  type="button"
                  onClick={onToggleRoomEq}
                  className={`px-2 py-0.5 rounded text-[9px] font-extrabold border cursor-pointer ${
                    roomEqActive
                      ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                      : 'bg-slate-900 border-slate-700 text-slate-400'
                  }`}
                >
                  {roomEqActive ? 'ROOM EQ ON' : 'ROOM EQ OFF'}
                </button>
              </div>
              <button
                type="button"
                onClick={onResetMasterEqFlat}
                className="hw-btn px-2 py-0.5 rounded text-[9px] font-extrabold text-rose-300 cursor-pointer"
              >
                FLAT EQ
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {([
                ['low', 'LOW (BASS)', 'text-rose-300', 'accent-rose-400'],
                ['lomid', 'LOW-MID', 'text-amber-300', 'accent-amber-400'],
                ['himid', 'HIGH-MID', 'text-emerald-300', 'accent-emerald-400'],
                ['high', 'HIGH (TREBLE)', 'text-sky-300', 'accent-sky-400'],
              ] as const).map(([bandKey, label, colorCls, accentCls]) => {
                const gain = m.eqBands[bandKey]?.gain ?? 0;
                return (
                  <div key={bandKey} className="rounded-lg bg-slate-950/70 border border-slate-800 px-2 py-1.5 flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[9px] font-mono-tech">
                      <span className={`font-bold ${colorCls}`}>{label}</span>
                      <span className="font-extrabold text-white tabular-nums">
                        {gain >= 0 ? `+${gain.toFixed(1)}` : gain.toFixed(1)} dB
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-15}
                      max={15}
                      step={0.5}
                      value={gain}
                      onChange={(e) => updateBand(bandKey, Number(e.target.value))}
                      className={`w-full h-1.5 cursor-pointer ${accentCls}`}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Live COMP / GATE / LIMITER Transfer Curve + Controls */}
          <div className="min-h-[260px] flex flex-col">
            <CompGateTransferView
              channels={channels}
              selectedChannel={m}
              onUpdateChannel={(_id, patch) => onUpdateMaster(patch)}
              registerTick={(cb) => {
                compGateTickRef.current = cb;
              }}
            />
          </div>
          </>
          )}
        </div>

        <div className="flex items-center justify-end px-4 py-2.5 border-t border-slate-800/90 bg-[#070a12] shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="hw-btn active-blue px-4 py-1.5 rounded-lg text-xs font-extrabold cursor-pointer"
          >
            Xong
          </button>
        </div>
      </div>
    </div>
  );
};
