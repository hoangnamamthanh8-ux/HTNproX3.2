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

const FX_COLS: { label: string; sub: string; sendIdx: number }[] = [
  { label: 'FX1', sub: 'REV', sendIdx: 0 },
  { label: 'FX2', sub: 'DLY', sendIdx: 1 },
  { label: 'FX3', sub: 'CHR', sendIdx: 2 },
  { label: 'FX4', sub: 'PLT', sendIdx: 3 },
];

const AUX_COLS: { label: string; sendIdx: number }[] = [
  { label: 'A1', sendIdx: 4 },
  { label: 'A2', sendIdx: 5 },
  { label: 'A3', sendIdx: 6 },
  { label: 'A4', sendIdx: 7 },
  { label: 'A5', sendIdx: 8 },
  { label: 'A6', sendIdx: 9 },
];

const MON_COLS: { label: string; busId: MatrixBusId }[] = [
  { label: 'M1', busId: 1 },
  { label: 'M2', busId: 2 },
  { label: 'M3', busId: 3 },
  { label: 'M4', busId: 4 },
  { label: 'M5', busId: 5 },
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
 * 3D tactile routing matrix with live audio-driven illuminated pad domes.
 * Deduplicated layout: removed redundant MODE columns and repeated per-row DSP text.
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
  const [auxGlobalTap, setAuxGlobalTap] = useState<TapMode>('PRE');
  const [monGlobalTap, setMonGlobalTap] = useState<TapMode>('PRE');
  const [auxColTap, setAuxColTap] = useState<Record<number, TapMode>>({
    0: 'PRE',
    1: 'PRE',
    2: 'POST',
    3: 'PRE',
    4: 'POST',
    5: 'PRE',
  });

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
          el.style.opacity = '0.32';
          el.style.transform = 'scale(0.88)';
          el.style.boxShadow = 'inset 0 1px 2px rgba(0,0,0,0.9)';
          el.style.background = '#0a1220';
          el.style.borderColor = '#25354f';
        }
        return;
      }
      const effectiveSig = isMuted ? 0.05 : Math.max(0.1, Math.min(1, sigNorm));
      const bucket = Math.round(effectiveSig * 16);
      if (lastIntensity.get(key) === bucket) return;
      lastIntensity.set(key, bucket);

      const glowPx = Math.round(4 + effectiveSig * 14);
      const scale = (0.94 + effectiveSig * 0.22).toFixed(2);
      const alpha = (0.5 + effectiveSig * 0.5).toFixed(2);
      const isHot = !isMuted && effectiveSig > 0.62;

      el.style.opacity = isMuted ? '0.45' : '1';
      el.style.transform = `scale(${scale})`;

      const cfg = {
        fx: [isHot ? '#fff' : '#fed7aa', '#fb923c', '#c2410c', '#fdba74', `rgba(249,115,22,${alpha})`],
        aux: [isHot ? '#fff' : '#86efac', '#22c55e', '#15803d', '#4ade80', `rgba(34,197,94,${alpha})`],
        auxPost: [isHot ? '#fff' : '#fde68a', '#f59e0b', '#b45309', '#fbbf24', `rgba(245,158,11,${alpha})`],
        mon: [isHot ? '#fff' : '#e9d5ff', '#a855f7', '#6b21a8', '#c084fc', `rgba(168,85,247,${alpha})`],
        main: [isHot ? '#fff' : '#bae6fd', '#38bdf8', '#0369a1', '#7dd3fc', `rgba(56,189,248,${alpha})`],
      }[colorKind];

      el.style.background = `radial-gradient(circle at 38% 34%, ${cfg[0]} 0%, ${cfg[1]} 45%, ${cfg[2]} 100%)`;
      el.style.borderColor = isHot ? '#ffffff' : cfg[3];
      el.style.boxShadow = `0 0 ${glowPx}px ${cfg[4]}, inset 0 0 3px rgba(255,255,255,0.65)`;
    };

    onRegisterLiveTick((info) => {
      const chMap = new Map<number, MixerChannel>();
      channelsRef.current.forEach((c) => chMap.set(c.id, c));
      const mtx = matrixRef.current;

      if (levelTextRef.current) {
        const selLvl = Math.round(info.chLevels.get(selectedChannel.id) ?? 0);
        const txt = `${selectedChannel.code} ${selLvl}%`;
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
          const sig = baseSig * faderFactor * (sendPct / 100 + 0.3);
          applyLedGlow(el, key, 'fx', isOn, sig, ch.mute);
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
  }, [auxColTap, auxGlobalTap, monGlobalTap, onRegisterLiveTick, selectedChannel.code, selectedChannel.id]);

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

  const toggleAuxAll = () => {
    const next: TapMode = auxGlobalTap === 'PRE' ? 'POST' : 'PRE';
    setAuxGlobalTap(next);
    setAuxColTap({ 0: next, 1: next, 2: next, 3: next, 4: next, 5: next });
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-1.5 overflow-hidden">
      {/* Compact single-line Matrix Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#060d1b] border border-sky-900/45 rounded-lg px-2.5 py-1.5 shrink-0">
        <div className="flex items-center gap-1">
          {(['CH1-16', 'CH17-32', 'ALL'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRangeFilter(r)}
              className={`hw-btn px-2.5 py-0.5 rounded text-[7px] font-extrabold ${
                rangeFilter === r ? 'active-blue' : 'text-slate-300'
              }`}
            >
              {r}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-[7px] font-mono-tech tabular-nums">
          <button
            type="button"
            onClick={toggleAuxAll}
            className={`px-2 py-0.5 rounded border font-extrabold cursor-pointer transition ${
              auxGlobalTap === 'PRE'
                ? 'border-emerald-400/70 bg-emerald-950/60 text-emerald-200'
                : 'border-amber-400/70 bg-amber-950/60 text-amber-200'
            }`}
          >
            AUX: {auxGlobalTap}
          </button>
          <button
            type="button"
            onClick={() => setMonGlobalTap((m) => (m === 'PRE' ? 'POST' : 'PRE'))}
            className={`px-2 py-0.5 rounded border font-extrabold cursor-pointer transition ${
              monGlobalTap === 'PRE'
                ? 'border-emerald-400/70 bg-emerald-950/60 text-emerald-200'
                : 'border-purple-400/70 bg-purple-950/60 text-purple-200'
            }`}
          >
            MON: {monGlobalTap}
          </button>
          <span ref={levelTextRef} className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-sky-200 font-bold">
            {selectedChannel.code} 0%
          </span>
        </div>
      </div>

      {/* 3D Tactile Matrix Grid (zero duplicate MODE or SIGNAL PATH columns) */}
      <div className="flex-1 min-h-0 overflow-auto rounded-lg border border-sky-900/50 bg-[#040812] shadow-inner">
        <table className="w-full border-collapse text-center table-fixed min-w-[740px]">
          <thead className="sticky top-0 z-20 bg-[#060d1c]">
            <tr>
              <th className="w-[74px] sticky left-0 z-30 bg-[#060d1c] border-b border-r border-sky-900/45 px-1.5 py-1.5 text-[7.5px] font-extrabold text-sky-200 text-left">
                KÊNH
              </th>

              {FX_COLS.map((c) => (
                <th
                  key={c.label}
                  className="border-b border-r border-orange-500/25 bg-gradient-to-b from-orange-950/45 to-[#070d18] px-0.5 py-1"
                >
                  <div className="text-[7.2px] font-extrabold text-orange-200 leading-none">{c.label}</div>
                  <div className="text-[5.5px] font-mono-tech text-orange-300/75 mt-0.5">{c.sub}</div>
                </th>
              ))}

              {AUX_COLS.map((c, idx) => {
                const tap = auxColTap[idx] ?? auxGlobalTap;
                return (
                  <th
                    key={c.label}
                    className="border-b border-r border-emerald-500/25 bg-gradient-to-b from-emerald-950/45 to-[#070e14] px-0.5 py-1"
                  >
                    <button
                      type="button"
                      onClick={() => setAuxColTap((p) => ({ ...p, [idx]: tap === 'PRE' ? 'POST' : 'PRE' }))}
                      title={`Đổi PRE/POST cho ${c.label}`}
                      className="w-full cursor-pointer group"
                    >
                      <div className="text-[7.2px] font-extrabold text-emerald-200 leading-none group-hover:text-white">
                        {c.label}
                      </div>
                      <div className={`text-[5.2px] font-mono-tech mt-0.5 font-bold ${tap === 'POST' ? 'text-amber-300' : 'text-emerald-300/80'}`}>
                        {tap}
                      </div>
                    </button>
                  </th>
                );
              })}

              {MON_COLS.map((c) => (
                <th
                  key={c.label}
                  className="border-b border-r border-purple-500/25 bg-gradient-to-b from-purple-950/45 to-[#090817] px-0.5 py-1"
                >
                  <div className="text-[7.2px] font-extrabold text-purple-200 leading-none">{c.label}</div>
                  <div className="text-[5.2px] font-mono-tech text-purple-300/75 mt-0.5">{monGlobalTap}</div>
                </th>
              ))}

              <th className="w-[64px] border-b border-l border-sky-400/45 bg-gradient-to-b from-sky-900/55 to-[#061224] px-0.5 py-1">
                <div className="text-[7.2px] font-extrabold text-sky-100 leading-none">MAIN</div>
                <div className="text-[5.5px] font-mono-tech text-sky-300/85 mt-0.5">L / R</div>
              </th>
            </tr>
          </thead>

          <tbody>
            {visibleChannels.map((ch, rowIdx) => {
              const isSel = ch.id === selectedChannel.id;
              const rowBg = isSel
                ? 'bg-[#0e203d]'
                : rowIdx % 2 === 0
                  ? 'bg-[#050b16]'
                  : 'bg-[#070f1d]';
              const srcId = getChSourceId(ch.id);

              return (
                <tr
                  key={ch.id}
                  onClick={() => onSelectChannel(ch.id)}
                  className={`${rowBg} hover:bg-[#102342] transition-colors cursor-pointer`}
                >
                  {/* Sticky Channel Label */}
                  <td
                    className={`sticky left-0 z-10 ${rowBg} border-b border-r border-[#16233a] px-1.5 py-1 text-left whitespace-nowrap ${
                      isSel ? 'text-sky-200' : 'text-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[7.5px] font-mono-tech font-extrabold">{ch.code}</span>
                      <span className="text-[5.8px] text-slate-400 truncate max-w-[34px]">{ch.name}</span>
                    </div>
                  </td>

                  {/* FX1..FX4 3D Tactile Pads */}
                  {FX_COLS.map((c, idx) => {
                    const sendPct = getSendPct(ch, c.sendIdx);
                    const isOn = sendPct > 2;
                    return (
                      <td
                        key={c.label}
                        className="border-b border-r border-orange-500/12 py-[3px] px-[2px]"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleSend(ch, c.sendIdx, 55);
                        }}
                        title={`${ch.code} → ${c.label}: ${isOn ? `${sendPct}%` : 'TẮT'}`}
                      >
                        <button
                          type="button"
                          aria-label={`${ch.code} send ${c.label}`}
                          aria-pressed={isOn}
                          className={`mtx3d-pad ${isOn ? 'is-on-fx' : ''}`}
                        >
                          <span
                            ref={setLedRef(`${ch.id}:fx:${idx}`)}
                            className="w-2.5 h-2.5 rounded-full border transition-transform duration-75"
                            style={{
                              background: isOn
                                ? 'radial-gradient(circle at 38% 34%, #fed7aa 0%, #fb923c 45%, #c2410c 100%)'
                                : '#0a1220',
                              borderColor: isOn ? '#fdba74' : '#25354f',
                              opacity: isOn ? 1 : 0.32,
                            }}
                          />
                        </button>
                      </td>
                    );
                  })}

                  {/* AUX 1..6 3D Tactile Pads */}
                  {AUX_COLS.map((c, idx) => {
                    const sendPct = getSendPct(ch, c.sendIdx);
                    const isOn = sendPct > 2;
                    const tap = auxColTap[idx] ?? auxGlobalTap;
                    return (
                      <td
                        key={c.label}
                        className="border-b border-r border-emerald-500/12 py-[3px] px-[2px]"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleSend(ch, c.sendIdx, 50);
                        }}
                        title={`${ch.code} → ${c.label} (${tap}): ${isOn ? `${sendPct}%` : 'TẮT'}`}
                      >
                        <button
                          type="button"
                          aria-label={`${ch.code} send ${c.label}`}
                          aria-pressed={isOn}
                          className={`mtx3d-pad ${isOn ? (tap === 'POST' ? 'is-on-auxpost' : 'is-on-aux') : ''}`}
                        >
                          <span
                            ref={setLedRef(`${ch.id}:aux:${idx}`)}
                            className="w-2.5 h-2.5 rounded-full border transition-transform duration-75"
                            style={{
                              background: isOn
                                ? tap === 'POST'
                                  ? 'radial-gradient(circle at 38% 34%, #fde68a 0%, #f59e0b 45%, #b45309 100%)'
                                  : 'radial-gradient(circle at 38% 34%, #86efac 0%, #22c55e 45%, #15803d 100%)'
                                : '#0a1220',
                              borderColor: isOn ? (tap === 'POST' ? '#fbbf24' : '#4ade80') : '#25354f',
                              opacity: isOn ? 1 : 0.32,
                            }}
                          />
                        </button>
                      </td>
                    );
                  })}

                  {/* MON 1..5 3D Tactile Pads */}
                  {MON_COLS.map((c, idx) => {
                    const xp = matrixMr32.buses[c.busId]?.crosspoints[srcId] ?? DEFAULT_XP;
                    const isOn = Boolean(xp.on);
                    return (
                      <td
                        key={c.label}
                        className="border-b border-r border-purple-500/12 py-[3px] px-[2px]"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleMon(ch.id, c.busId);
                        }}
                        title={`${ch.code} → ${c.label}: ${isOn ? `${xp.levelPct}%` : 'TẮT'}`}
                      >
                        <button
                          type="button"
                          aria-label={`${ch.code} route ${c.label}`}
                          aria-pressed={isOn}
                          className={`mtx3d-pad ${isOn ? 'is-on-mon' : ''}`}
                        >
                          <span
                            ref={setLedRef(`${ch.id}:mon:${idx}`)}
                            className="w-2.5 h-2.5 rounded-full border transition-transform duration-75"
                            style={{
                              background: isOn
                                ? 'radial-gradient(circle at 38% 34%, #e9d5ff 0%, #a855f7 45%, #6b21a8 100%)'
                                : '#0a1220',
                              borderColor: isOn ? '#c084fc' : '#25354f',
                              opacity: isOn ? 1 : 0.32,
                            }}
                          />
                        </button>
                      </td>
                    );
                  })}

                  {/* MAIN L/R 3D Tactile Pad */}
                  <td
                    className="border-b border-l border-sky-500/25 py-[3px] px-[3px]"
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
                      className={`mtx3d-pad ${!ch.mute ? 'is-on-main' : ''}`}
                    >
                      <span
                        ref={setLedRef(`${ch.id}:main:0`)}
                        className="w-2.5 h-2.5 rounded-full border transition-transform duration-75"
                        style={{
                          background: !ch.mute
                            ? 'radial-gradient(circle at 38% 34%, #bae6fd 0%, #38bdf8 45%, #0369a1 100%)'
                            : '#0a1220',
                          borderColor: !ch.mute ? '#7dd3fc' : '#25354f',
                          opacity: !ch.mute ? 1 : 0.32,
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
