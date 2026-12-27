import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MatrixBusId,
  MatrixCrosspoint,
  MatrixMr32State,
  MixerChannel,
} from '../../types/mixer';
import { MeterTickPayload } from './MetersHomeView';

export interface LiveSignalMatrixGridProps {
  channels: MixerChannel[];
  selectedChannel: MixerChannel;
  matrixMr32: MatrixMr32State;
  onSelectChannel: (chId: number) => void;
  onUpdateChannel?: (chId: number, patch: Partial<MixerChannel>) => void;
  onUpdateMatrixCrosspoint: (
    busId: MatrixBusId,
    sourceId: string,
    updater: (cur: MatrixCrosspoint) => Partial<MatrixCrosspoint>,
  ) => void;
  onRegisterLiveTick: (handler: ((info: MeterTickPayload) => void) | null) => void;
}

type TapMode = 'PRE' | 'POST';

const FX_COLS: { label: string; sendIdx: number }[] = [
  { label: 'FX 1', sendIdx: 0 },
  { label: 'FX 2', sendIdx: 1 },
  { label: 'FX 3', sendIdx: 2 },
  { label: 'FX 4', sendIdx: 3 },
];

const AUX_COLS: { label: string; sendIdx: number }[] = [
  { label: 'AUX 1', sendIdx: 4 },
  { label: 'AUX 2', sendIdx: 5 },
  { label: 'AUX 3', sendIdx: 6 },
  { label: 'AUX 4', sendIdx: 7 },
  { label: 'AUX 5', sendIdx: 8 },
  { label: 'AUX 6', sendIdx: 9 },
];

const MON_COLS: { label: string; busId: MatrixBusId }[] = [
  { label: 'MON 1', busId: 1 },
  { label: 'MON 2', busId: 2 },
  { label: 'MON 3', busId: 3 },
  { label: 'MON 4', busId: 4 },
  { label: 'MON 5', busId: 5 },
];

const DEFAULT_XP: MatrixCrosspoint = {
  on: false,
  levelPct: 78,
  tap: 'PRE',
  polarity: false,
};

function getSendPct(ch: MixerChannel, idx: number): number {
  if (Array.isArray(ch.sends) && idx < ch.sends.length) {
    return ch.sends[idx] ?? 0;
  }
  if (idx === 0) return ch.fxSend ?? 0;
  return 0;
}

function getChSourceId(chId: number): string {
  return `CH${chId}`;
}

/**
 * High-density routing matrix with live audio-driven LED indicators per crosspoint.
 * Direct DOM updates via refs keep LED glow responsive without React re-renders.
 */
export const LiveSignalMatrixGrid: React.FC<LiveSignalMatrixGridProps> = ({
  channels,
  selectedChannel,
  matrixMr32,
  onSelectChannel,
  onUpdateChannel,
  onUpdateMatrixCrosspoint,
  onRegisterLiveTick,
}) => {
  const [rangeFilter, setRangeFilter] = useState<'CH1-16' | 'CH17-32' | 'ALL'>('CH1-16');
  const [fxGlobalTap, setFxGlobalTap] = useState<TapMode>('POST');
  const [auxGlobalTap, setAuxGlobalTap] = useState<TapMode>('PRE');
  const [monGlobalTap, setMonGlobalTap] = useState<TapMode>('PRE');
  const [fxColTap, setFxColTap] = useState<Record<number, TapMode>>({
    0: 'POST',
    1: 'POST',
    2: 'POST',
    3: 'POST',
  });
  const [auxColTap, setAuxColTap] = useState<Record<number, TapMode>>({
    0: 'PRE',
    1: 'PRE',
    2: 'POST',
    3: 'PRE',
    4: 'POST',
    5: 'PRE',
  });

  // Per-cell LED DOM refs keyed by `${chId}:${group}:${colIdx}`
  const ledRefs = useRef<Map<string, HTMLSpanElement>>(new Map());
  const levelTextRef = useRef<HTMLSpanElement | null>(null);
  const channelsRef = useRef(channels);
  channelsRef.current = channels;
  const matrixRef = useRef(matrixMr32);
  matrixRef.current = matrixMr32;

  const visibleChannels = useMemo(() => {
    const inputs = channels.filter((c) => c.kind === 'input');
    if (rangeFilter === 'CH1-16') return inputs.filter((c) => c.id >= 1 && c.id <= 16);
    if (rangeFilter === 'CH17-32') return inputs.filter((c) => c.id >= 17 && c.id <= 32);
    return inputs;
  }, [channels, rangeFilter]);

  // Live audio telemetry → LED glow & brightness modulation
  useEffect(() => {
    let lastSelectedTxt = '';
    const lastIntensity = new Map<string, number>();

    const applyLedGlow = (
      el: HTMLSpanElement,
      key: string,
      colorKind: 'fx' | 'aux' | 'auxPost' | 'mon' | 'main',
      isOn: boolean,
      sigNorm: number,
      isMuted: boolean,
    ) => {
      if (!isOn) {
        if (lastIntensity.get(key) !== -1) {
          lastIntensity.set(key, -1);
          el.style.opacity = '0.35';
          el.style.transform = 'scale(0.92)';
          el.style.boxShadow = 'inset 0 1px 2px rgba(0,0,0,0.9)';
          el.style.background = '#0a1220';
          el.style.borderColor = '#25354f';
        }
        return;
      }
      const effectiveSig = isMuted ? 0.04 : Math.max(0.08, Math.min(1, sigNorm));
      const nowPulse = !isMuted && effectiveSig > 0.14 ? 0.5 + 0.5 * Math.sin(performance.now() / (effectiveSig > 0.55 ? 65 : 130)) : 0;
      const flashedSig = Math.min(1, effectiveSig * (0.82 + nowPulse * 0.42));
      const bucket = Math.round(flashedSig * 20);
      if (lastIntensity.get(key) === bucket) return;
      lastIntensity.set(key, bucket);

      const glowPx = Math.round(5 + flashedSig * 18);
      const scale = (0.95 + flashedSig * 0.24).toFixed(2);
      const alpha = (0.45 + flashedSig * 0.55).toFixed(2);
      const isHotFlash = !isMuted && flashedSig > 0.58;

      el.style.opacity = isMuted ? '0.45' : '1';
      el.style.transform = `scale(${scale})`;

      const parentBtn = el.parentElement as HTMLElement | null;
      if (colorKind === 'fx') {
        const core = isHotFlash ? '#ffffff' : flashedSig > 0.42 ? '#fff7ed' : '#fed7aa';
        el.style.background = `radial-gradient(circle at 38% 35%, ${core} 0%, #fb923c 42%, #c2410c 100%)`;
        el.style.borderColor = isHotFlash ? '#ffffff' : '#fdba74';
        el.style.boxShadow = `0 0 ${glowPx}px rgba(249,115,22,${alpha}), inset 0 0 4px rgba(255,237,213,0.9)`;
        if (parentBtn && parentBtn.tagName === 'BUTTON') {
          parentBtn.style.boxShadow = isHotFlash ? `inset 0 0 10px rgba(249,115,22,0.45)` : '';
        }
      } else if (colorKind === 'aux') {
        const core = isHotFlash ? '#ffffff' : flashedSig > 0.42 ? '#f0fdf4' : '#86efac';
        el.style.background = `radial-gradient(circle at 38% 35%, ${core} 0%, #22c55e 42%, #15803d 100%)`;
        el.style.borderColor = isHotFlash ? '#ffffff' : '#4ade80';
        el.style.boxShadow = `0 0 ${glowPx}px rgba(34,197,94,${alpha}), inset 0 0 4px rgba(220,252,231,0.9)`;
        if (parentBtn && parentBtn.tagName === 'BUTTON') {
          parentBtn.style.boxShadow = isHotFlash ? `inset 0 0 10px rgba(34,197,94,0.45)` : '';
        }
      } else if (colorKind === 'auxPost') {
        const core = isHotFlash ? '#ffffff' : flashedSig > 0.42 ? '#fef3c7' : '#fdba74';
        el.style.background = `radial-gradient(circle at 38% 35%, ${core} 0%, #f59e0b 45%, #b45309 100%)`;
        el.style.borderColor = isHotFlash ? '#ffffff' : '#fbbf24';
        el.style.boxShadow = `0 0 ${glowPx}px rgba(245,158,11,${alpha}), inset 0 0 4px rgba(254,243,199,0.9)`;
        if (parentBtn && parentBtn.tagName === 'BUTTON') {
          parentBtn.style.boxShadow = isHotFlash ? `inset 0 0 10px rgba(245,158,11,0.45)` : '';
        }
      } else if (colorKind === 'mon') {
        const core = isHotFlash ? '#ffffff' : flashedSig > 0.42 ? '#faf5ff' : '#d8b4fe';
        el.style.background = `radial-gradient(circle at 38% 35%, ${core} 0%, #a855f7 45%, #6b21a8 100%)`;
        el.style.borderColor = isHotFlash ? '#ffffff' : '#c084fc';
        el.style.boxShadow = `0 0 ${glowPx}px rgba(168,85,247,${alpha}), inset 0 0 4px rgba(243,232,255,0.9)`;
        if (parentBtn && parentBtn.tagName === 'BUTTON') {
          parentBtn.style.boxShadow = isHotFlash ? `inset 0 0 10px rgba(168,85,247,0.45)` : '';
        }
      } else {
        const core = isHotFlash ? '#ffffff' : flashedSig > 0.42 ? '#f0f9ff' : '#bae6fd';
        el.style.background = `radial-gradient(circle at 38% 35%, ${core} 0%, #38bdf8 42%, #0369a1 100%)`;
        el.style.borderColor = isHotFlash ? '#ffffff' : '#7dd3fc';
        el.style.boxShadow = `0 0 ${glowPx}px rgba(56,189,248,${alpha}), inset 0 0 5px rgba(224,242,254,0.95)`;
        if (parentBtn && parentBtn.tagName === 'BUTTON') {
          parentBtn.style.boxShadow = isHotFlash ? `inset 0 0 10px rgba(56,189,248,0.5)` : '';
        }
      }
    };

    onRegisterLiveTick((info) => {
      const chMap = new Map<number, MixerChannel>();
      channelsRef.current.forEach((c) => chMap.set(c.id, c));
      const mtx = matrixRef.current;

      if (levelTextRef.current) {
        const selLvl = Math.round(info.chLevels.get(selectedChannel.id) ?? 0);
        const txt = `${selectedChannel.code} SIG ${selLvl}%`;
        if (txt !== lastSelectedTxt) {
          lastSelectedTxt = txt;
          levelTextRef.current.textContent = txt;
        }
      }

      ledRefs.current.forEach((el, key) => {
        const parts = key.split(':');
        const chId = Number(parts[0]);
        const group = parts[1];
        const colIdx = Number(parts[2] ?? 0);
        const ch = chMap.get(chId);
        if (!ch) return;

        const rawPct = info.chLevels.get(chId) ?? 0;
        const faderFactor = Math.max(0.15, (ch.fader ?? 82) / 100);
        const baseSig = Math.max(0, Math.min(1, rawPct / 100));

        if (group === 'fx') {
          const sendPct = getSendPct(ch, colIdx);
          const isOn = sendPct > 2;
          const tap = fxColTap[colIdx] ?? fxGlobalTap;
          const sig = tap === 'POST' ? baseSig * faderFactor * (sendPct / 100 + 0.3) : baseSig * (sendPct / 100 + 0.3);
          applyLedGlow(el, key, 'fx', isOn, sig, ch.mute && tap === 'POST');
        } else if (group === 'aux') {
          const sendPct = getSendPct(ch, colIdx + 4);
          const isOn = sendPct > 2;
          const tap = auxColTap[colIdx] ?? auxGlobalTap;
          const sig = tap === 'POST' ? baseSig * faderFactor * (sendPct / 100 + 0.25) : baseSig * (sendPct / 100 + 0.25);
          applyLedGlow(el, key, tap === 'POST' ? 'auxPost' : 'aux', isOn, sig, ch.mute && tap === 'POST');
        } else if (group === 'mon') {
          const busId = (colIdx + 1) as MatrixBusId;
          const xp = mtx.buses[busId]?.crosspoints[getChSourceId(chId)];
          const isOn = Boolean(xp?.on);
          const sig = baseSig * ((xp?.levelPct ?? 78) / 100 + 0.25);
          applyLedGlow(el, key, 'mon', isOn, sig, ch.mute && (xp?.tap ?? monGlobalTap) === 'POST');
        } else if (group === 'main') {
          const isOn = !ch.mute;
          const sig = baseSig * faderFactor * 1.15;
          applyLedGlow(el, key, 'main', isOn, sig, ch.mute);
        }
      });
    });

    return () => onRegisterLiveTick(null);
  }, [auxColTap, auxGlobalTap, fxColTap, fxGlobalTap, monGlobalTap, onRegisterLiveTick, selectedChannel.code, selectedChannel.id]);

  const setLedRef = (key: string) => (el: HTMLSpanElement | null) => {
    if (el) ledRefs.current.set(key, el);
    else ledRefs.current.delete(key);
  };

  const handleToggleSend = (ch: MixerChannel, sendIdx: number, defaultPct: number) => {
    if (!onUpdateChannel) return;
    const baseSends = Array.isArray(ch.sends) ? [...ch.sends] : [];
    while (baseSends.length <= sendIdx) baseSends.push(0);
    const cur = baseSends[sendIdx] ?? 0;
    const nextVal = cur > 2 ? 0 : defaultPct;
    baseSends[sendIdx] = nextVal;
    const patch: Partial<MixerChannel> = { sends: baseSends };
    if (sendIdx === 0) patch.fxSend = nextVal;
    onUpdateChannel(ch.id, patch);
  };

  const handleToggleMon = (chId: number, busId: MatrixBusId) => {
    onUpdateMatrixCrosspoint(busId, getChSourceId(chId), (cur) => ({
      on: !cur.on,
      levelPct: cur.levelPct > 0 ? cur.levelPct : 78,
      tap: monGlobalTap,
    }));
  };

  const handleToggleMain = (ch: MixerChannel) => {
    if (!onUpdateChannel) return;
    onUpdateChannel(ch.id, { mute: !ch.mute });
  };

  const applyFxTapAll = (mode: TapMode) => {
    setFxGlobalTap(mode);
    setFxColTap({ 0: mode, 1: mode, 2: mode, 3: mode });
  };

  const applyAuxTapAll = (mode: TapMode) => {
    setAuxGlobalTap(mode);
    setAuxColTap({ 0: mode, 1: mode, 2: mode, 3: mode, 4: mode, 5: mode });
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-1 overflow-hidden">
      {/* Compact Sub-Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 bg-[#070d18] border border-slate-800/90 rounded px-2 py-1 shrink-0">
        <div className="flex items-center gap-1">
          {(['CH1-16', 'CH17-32', 'ALL'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRangeFilter(r)}
              className={`hw-btn px-2 py-0.5 rounded text-[7px] font-extrabold ${
                rangeFilter === r ? 'active-blue' : 'text-slate-300'
              }`}
            >
              {r}
            </button>
          ))}
          <span className="ml-1.5 text-[7px] font-mono-tech text-slate-400 hidden md:inline">
            Nhấn chấm đèn để bật/tắt đường gửi • Độ sáng chạy theo tín hiệu âm thanh thật
          </span>
        </div>

        <div className="flex items-center gap-2 text-[7px] font-mono-tech tabular-nums">
          <span className="flex items-center gap-1 text-amber-300">
            <span className="w-2 h-2 rounded-full bg-orange-400 shadow-[0_0_6px_rgba(251,146,60,0.9)]" />
            FX
          </span>
          <span className="flex items-center gap-1 text-emerald-300">
            <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]" />
            AUX
          </span>
          <span className="flex items-center gap-1 text-purple-300">
            <span className="w-2 h-2 rounded-full bg-purple-400 shadow-[0_0_6px_rgba(192,132,252,0.9)]" />
            MON
          </span>
          <span className="flex items-center gap-1 text-sky-300">
            <span className="w-2 h-2 rounded-full bg-sky-400 shadow-[0_0_6px_rgba(56,189,248,0.9)]" />
            MAIN
          </span>
          <span ref={levelTextRef} className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-sky-200 font-bold">
            {selectedChannel.code} SIG 0%
          </span>
        </div>
      </div>

      {/* Main High-Contrast Live LED Matrix Grid */}
      <div className="flex-1 min-h-0 overflow-auto rounded border border-[#1a2942] bg-[#040812] shadow-inner">
        <table className="w-full border-collapse text-center table-fixed min-w-[820px]">
          <thead className="sticky top-0 z-20 bg-[#050b16]">
            <tr>
              {/* Channel + DSP Path */}
              <th className="w-[46px] sticky left-0 z-30 bg-[#050b16] border-b border-r border-[#17253d] px-1 py-1 text-[7px] font-extrabold text-sky-200 uppercase">
                KÊNH
              </th>
              <th className="w-[88px] sticky left-[46px] z-30 bg-[#050b16] border-b border-r border-[#1c2d4a] px-1 py-1 text-[6.5px] font-mono-tech font-bold text-slate-400">
                SIGNAL PATH
              </th>

              {/* FX MODE */}
              <th className="w-[44px] border-b border-x border-amber-500/45 bg-gradient-to-b from-amber-950/60 to-[#080d16] px-0.5 py-1 text-[6.5px] font-extrabold text-amber-300 leading-tight">
                FX<br />MODE
              </th>
              {FX_COLS.map((c, idx) => {
                const tap = fxColTap[idx] ?? fxGlobalTap;
                return (
                  <th
                    key={c.label}
                    className="border-b border-r border-amber-500/30 bg-gradient-to-b from-amber-950/45 to-[#080d16] px-0.5 py-0.5"
                  >
                    <div className="text-[7.5px] font-extrabold text-amber-200 tracking-wide">{c.label}</div>
                    <button
                      type="button"
                      onClick={() => setFxColTap((p) => ({ ...p, [idx]: tap === 'PRE' ? 'POST' : 'PRE' }))}
                      className={`mt-0.5 px-1.5 py-[1px] rounded text-[5.5px] font-extrabold border transition ${
                        tap === 'POST'
                          ? 'bg-amber-900/50 border-amber-500/70 text-amber-200'
                          : 'bg-slate-900/70 border-slate-600 text-slate-300'
                      }`}
                    >
                      {tap}
                    </button>
                  </th>
                );
              })}

              {/* AUX MODE */}
              <th className="w-[44px] border-b border-x border-emerald-500/45 bg-gradient-to-b from-emerald-950/60 to-[#071014] px-0.5 py-1 text-[6.5px] font-extrabold text-emerald-300 leading-tight">
                AUX<br />MODE
              </th>
              {AUX_COLS.map((c, idx) => {
                const tap = auxColTap[idx] ?? auxGlobalTap;
                return (
                  <th
                    key={c.label}
                    className="border-b border-r border-emerald-500/30 bg-gradient-to-b from-emerald-950/45 to-[#071014] px-0.5 py-0.5"
                  >
                    <div className="text-[7px] font-extrabold text-emerald-200 tracking-wide">{c.label}</div>
                    <button
                      type="button"
                      onClick={() => setAuxColTap((p) => ({ ...p, [idx]: tap === 'PRE' ? 'POST' : 'PRE' }))}
                      className={`mt-0.5 px-1.5 py-[1px] rounded text-[5.5px] font-extrabold border transition ${
                        tap === 'POST'
                          ? 'bg-amber-900/50 border-amber-500/70 text-amber-200'
                          : 'bg-emerald-950/70 border-emerald-500/60 text-emerald-200'
                      }`}
                    >
                      {tap}
                    </button>
                  </th>
                );
              })}

              {/* MON MODE */}
              <th className="w-[44px] border-b border-x border-purple-500/45 bg-gradient-to-b from-purple-950/60 to-[#0a0818] px-0.5 py-1 text-[6.5px] font-extrabold text-purple-300 leading-tight">
                MON<br />MODE
              </th>
              {MON_COLS.map((c) => (
                <th
                  key={c.label}
                  className="border-b border-r border-purple-500/30 bg-gradient-to-b from-purple-950/45 to-[#0a0818] px-0.5 py-0.5"
                >
                  <div className="text-[7px] font-extrabold text-purple-200 tracking-wide">{c.label}</div>
                  <div className="mt-0.5 text-[5.5px] font-mono-tech font-bold text-emerald-300/90">
                    {monGlobalTap}
                  </div>
                </th>
              ))}

              {/* MAIN L/R */}
              <th className="w-[62px] border-b border-l border-sky-400/50 bg-gradient-to-b from-sky-900/60 to-[#061224] px-0.5 py-0.5">
                <div className="text-[7px] font-extrabold text-sky-200 tracking-wide">MAIN L/R</div>
                <div className="text-[5.5px] font-mono-tech text-sky-300/90">MASTER</div>
              </th>
            </tr>
          </thead>

          <tbody>
            {visibleChannels.map((ch, rowIdx) => {
              const isSel = ch.id === selectedChannel.id;
              const rowBg = isSel
                ? 'bg-[#0f1f3a]'
                : rowIdx % 2 === 0
                  ? 'bg-[#050b16]'
                  : 'bg-[#070f1d]';
              const srcId = getChSourceId(ch.id);

              return (
                <tr
                  key={ch.id}
                  onClick={() => onSelectChannel(ch.id)}
                  className={`${rowBg} hover:bg-[#10203a] transition-colors cursor-pointer`}
                >
                  {/* CH Code */}
                  <td
                    className={`sticky left-0 z-10 ${rowBg} border-b border-r border-[#16233a] px-1 py-1 text-[7.5px] font-mono-tech font-extrabold ${
                      isSel ? 'text-sky-300 border-l-2 border-l-sky-400' : 'text-slate-100'
                    }`}
                  >
                    {ch.code}
                  </td>

                  {/* Signal Path Badge */}
                  <td
                    className={`sticky left-[46px] z-10 ${rowBg} border-b border-r border-[#1c2d4a] px-1 py-1 text-[6px] font-mono-tech tracking-tight whitespace-nowrap`}
                  >
                    <span className={ch.gateOn ? 'text-cyan-300 font-bold' : 'text-slate-500'}>GATE</span>
                    <span className="text-slate-600 mx-0.5">&gt;</span>
                    <span className={ch.compOn ? 'text-purple-300 font-bold' : 'text-slate-500'}>COMP</span>
                    <span className="text-slate-600 mx-0.5">&gt;</span>
                    <span className={ch.eqOn ? 'text-sky-300 font-bold' : 'text-slate-500'}>EQ</span>
                  </td>

                  {/* FX Mode PRE/POST buttons only on first two rows for crisp console look */}
                  <td
                    className="border-b border-x border-amber-500/20 bg-amber-950/10 px-0.5 py-0.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {rowIdx === 0 && (
                      <button
                        type="button"
                        onClick={() => applyFxTapAll('PRE')}
                        className={`w-full py-0.5 rounded text-[6px] font-extrabold border ${
                          fxGlobalTap === 'PRE'
                            ? 'bg-amber-600/35 border-amber-400 text-amber-100 shadow-[0_0_8px_rgba(251,146,60,0.45)]'
                            : 'bg-slate-900/70 border-slate-700 text-slate-400'
                        }`}
                      >
                        PRE
                      </button>
                    )}
                    {rowIdx === 1 && (
                      <button
                        type="button"
                        onClick={() => applyFxTapAll('POST')}
                        className={`w-full py-0.5 rounded text-[6px] font-extrabold border ${
                          fxGlobalTap === 'POST'
                            ? 'bg-orange-500/35 border-orange-400 text-orange-100 shadow-[0_0_8px_rgba(249,115,22,0.55)]'
                            : 'bg-slate-900/70 border-slate-700 text-slate-400'
                        }`}
                      >
                        POST
                      </button>
                    )}
                  </td>

                  {/* FX 1..4 LEDs */}
                  {FX_COLS.map((c, idx) => {
                    const sendPct = getSendPct(ch, c.sendIdx);
                    const isOn = sendPct > 2;
                    return (
                      <td
                        key={c.label}
                        className="border-b border-r border-amber-500/15 bg-amber-950/[0.06] py-1"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleSend(ch, c.sendIdx, 55);
                        }}
                        title={`${ch.code} → ${c.label}: ${isOn ? `${sendPct}%` : 'OFF'}`}
                      >
                        <button
                          type="button"
                          aria-label={`${ch.code} send ${c.label}`}
                          aria-pressed={isOn}
                          className="w-full flex items-center justify-center cursor-pointer"
                        >
                          <span
                            ref={setLedRef(`${ch.id}:fx:${idx}`)}
                            className="w-2.5 h-2.5 rounded-full border transition-transform duration-75"
                            style={{
                              background: isOn
                                ? 'radial-gradient(circle at 38% 35%, #fed7aa 0%, #fb923c 45%, #c2410c 100%)'
                                : '#0a1220',
                              borderColor: isOn ? '#fdba74' : '#25354f',
                              boxShadow: isOn ? '0 0 7px rgba(249,115,22,0.65)' : 'none',
                              opacity: isOn ? 1 : 0.35,
                            }}
                          />
                        </button>
                      </td>
                    );
                  })}

                  {/* AUX Mode PRE/POST buttons */}
                  <td
                    className="border-b border-x border-emerald-500/20 bg-emerald-950/10 px-0.5 py-0.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {rowIdx === 0 && (
                      <button
                        type="button"
                        onClick={() => applyAuxTapAll('PRE')}
                        className={`w-full py-0.5 rounded text-[6px] font-extrabold border ${
                          auxGlobalTap === 'PRE'
                            ? 'bg-emerald-600/35 border-emerald-400 text-emerald-100 shadow-[0_0_8px_rgba(34,197,94,0.5)]'
                            : 'bg-slate-900/70 border-slate-700 text-slate-400'
                        }`}
                      >
                        PRE
                      </button>
                    )}
                    {rowIdx === 1 && (
                      <button
                        type="button"
                        onClick={() => applyAuxTapAll('POST')}
                        className={`w-full py-0.5 rounded text-[6px] font-extrabold border ${
                          auxGlobalTap === 'POST'
                            ? 'bg-amber-600/35 border-amber-400 text-amber-100 shadow-[0_0_8px_rgba(245,158,11,0.5)]'
                            : 'bg-slate-900/70 border-slate-700 text-slate-400'
                        }`}
                      >
                        POST
                      </button>
                    )}
                  </td>

                  {/* AUX 1..6 LEDs */}
                  {AUX_COLS.map((c, idx) => {
                    const sendPct = getSendPct(ch, c.sendIdx);
                    const isOn = sendPct > 2;
                    const tap = auxColTap[idx] ?? auxGlobalTap;
                    return (
                      <td
                        key={c.label}
                        className="border-b border-r border-emerald-500/15 bg-emerald-950/[0.06] py-1"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleSend(ch, c.sendIdx, 50);
                        }}
                        title={`${ch.code} → ${c.label} (${tap}): ${isOn ? `${sendPct}%` : 'OFF'}`}
                      >
                        <button
                          type="button"
                          aria-label={`${ch.code} send ${c.label}`}
                          aria-pressed={isOn}
                          className="w-full flex items-center justify-center cursor-pointer"
                        >
                          <span
                            ref={setLedRef(`${ch.id}:aux:${idx}`)}
                            className="w-2.5 h-2.5 rounded-full border transition-transform duration-75"
                            style={{
                              background: isOn
                                ? tap === 'POST'
                                  ? 'radial-gradient(circle at 38% 35%, #fdba74 0%, #f59e0b 45%, #b45309 100%)'
                                  : 'radial-gradient(circle at 38% 35%, #86efac 0%, #22c55e 45%, #15803d 100%)'
                                : '#0a1220',
                              borderColor: isOn ? (tap === 'POST' ? '#fbbf24' : '#4ade80') : '#25354f',
                              boxShadow: isOn
                                ? tap === 'POST'
                                  ? '0 0 7px rgba(245,158,11,0.65)'
                                  : '0 0 7px rgba(34,197,94,0.65)'
                                : 'none',
                              opacity: isOn ? 1 : 0.35,
                            }}
                          />
                        </button>
                      </td>
                    );
                  })}

                  {/* MON Mode PRE/POST buttons */}
                  <td
                    className="border-b border-x border-purple-500/20 bg-purple-950/10 px-0.5 py-0.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {rowIdx === 0 && (
                      <button
                        type="button"
                        onClick={() => setMonGlobalTap('PRE')}
                        className={`w-full py-0.5 rounded text-[6px] font-extrabold border ${
                          monGlobalTap === 'PRE'
                            ? 'bg-emerald-600/35 border-emerald-400 text-emerald-100 shadow-[0_0_8px_rgba(34,197,94,0.5)]'
                            : 'bg-slate-900/70 border-slate-700 text-slate-400'
                        }`}
                      >
                        PRE
                      </button>
                    )}
                    {rowIdx === 1 && (
                      <button
                        type="button"
                        onClick={() => setMonGlobalTap('POST')}
                        className={`w-full py-0.5 rounded text-[6px] font-extrabold border ${
                          monGlobalTap === 'POST'
                            ? 'bg-purple-600/35 border-purple-400 text-purple-100 shadow-[0_0_8px_rgba(168,85,247,0.5)]'
                            : 'bg-slate-900/70 border-slate-700 text-slate-400'
                        }`}
                      >
                        POST
                      </button>
                    )}
                  </td>

                  {/* MON 1..5 LEDs (connected to real Matrix MR32 Buses 1..5 crosspoints) */}
                  {MON_COLS.map((c, idx) => {
                    const xp = matrixMr32.buses[c.busId]?.crosspoints[srcId] ?? DEFAULT_XP;
                    const isOn = Boolean(xp.on);
                    return (
                      <td
                        key={c.label}
                        className="border-b border-r border-purple-500/15 bg-purple-950/[0.06] py-1"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleMon(ch.id, c.busId);
                        }}
                        title={`${ch.code} → ${c.label} (MTX ${c.busId}): ${isOn ? `${xp.levelPct}%` : 'OFF'}`}
                      >
                        <button
                          type="button"
                          aria-label={`${ch.code} route ${c.label}`}
                          aria-pressed={isOn}
                          className="w-full flex items-center justify-center cursor-pointer"
                        >
                          <span
                            ref={setLedRef(`${ch.id}:mon:${idx}`)}
                            className="w-2.5 h-2.5 rounded-full border transition-transform duration-75"
                            style={{
                              background: isOn
                                ? 'radial-gradient(circle at 38% 35%, #e9d5ff 0%, #a855f7 45%, #6b21a8 100%)'
                                : '#0a1220',
                              borderColor: isOn ? '#c084fc' : '#25354f',
                              boxShadow: isOn ? '0 0 8px rgba(168,85,247,0.7)' : 'none',
                              opacity: isOn ? 1 : 0.35,
                            }}
                          />
                        </button>
                      </td>
                    );
                  })}

                  {/* MAIN L/R MASTER LED */}
                  <td
                    className="border-b border-l border-sky-500/25 bg-sky-950/[0.1] py-1"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleMain(ch);
                    }}
                    title={`${ch.code} → MAIN L/R: ${ch.mute ? 'MUTED' : 'LIVE'}`}
                  >
                    <button
                      type="button"
                      aria-label={`${ch.code} to MAIN L/R`}
                      aria-pressed={!ch.mute}
                      className="w-full flex items-center justify-center cursor-pointer"
                    >
                      <span
                        ref={setLedRef(`${ch.id}:main:0`)}
                        className="w-2.5 h-2.5 rounded-full border transition-transform duration-75"
                        style={{
                          background: !ch.mute
                            ? 'radial-gradient(circle at 38% 35%, #e0f2fe 0%, #38bdf8 42%, #0369a1 100%)'
                            : '#0a1220',
                          borderColor: !ch.mute ? '#7dd3fc' : '#25354f',
                          boxShadow: !ch.mute ? '0 0 9px rgba(56,189,248,0.85)' : 'none',
                          opacity: !ch.mute ? 1 : 0.35,
                        }}
                      />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
