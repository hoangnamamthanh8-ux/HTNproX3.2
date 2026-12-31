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
type RangeFilter = 'CH1-12' | 'CH13-24' | 'CH25-32' | 'ALL';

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

export const LiveSignalMatrixGrid: React.FC<LiveSignalMatrixGridProps> = ({
  channels,
  selectedChannel,
  matrixMr32,
  onSelectChannel,
  onUpdateChannel,
  onUpdateMatrixCrosspoint,
  onRegisterLiveTick,
}) => {
  const [rangeFilter, setRangeFilter] = useState<RangeFilter>('CH1-12');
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
    if (rangeFilter === 'CH1-12') return inputs.filter((c) => c.id >= 1 && c.id <= 12);
    if (rangeFilter === 'CH13-24') return inputs.filter((c) => c.id >= 13 && c.id <= 24);
    if (rangeFilter === 'CH25-32') return inputs.filter((c) => c.id >= 25 && c.id <= 32);
    return inputs;
  }, [channels, rangeFilter]);

  useEffect(() => {
    let lastSelectedTxt = '';
    const lastIntensity = new Map<string, number>();

    const applyOrbPulse = (
      el: HTMLSpanElement,
      key: string,
      isOn: boolean,
      sigNorm: number,
      isMuted: boolean,
    ) => {
      if (!isOn) {
        if (lastIntensity.get(key) !== -1) {
          lastIntensity.set(key, -1);
          el.style.transform = '';
          el.style.filter = '';
        }
        return;
      }
      const effectiveSig = isMuted ? 0.04 : Math.max(0.08, Math.min(1, sigNorm));
      const bucket = Math.round(effectiveSig * 14);
      if (lastIntensity.get(key) === bucket) return;
      lastIntensity.set(key, bucket);

      const scale = (0.94 + effectiveSig * 0.24).toFixed(2);
      const bright = isMuted ? '0.52' : (0.88 + effectiveSig * 0.45).toFixed(2);
      el.style.transform = `scale(${scale})`;
      el.style.filter = `brightness(${bright})`;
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
          const sig = baseSig * faderFactor * (sendPct / 100 + 0.25);
          applyOrbPulse(el, key, isOn, sig, ch.mute);
        } else if (group === 'aux') {
          const sendPct = getSendPct(ch, colIdx + 4);
          const isOn = sendPct > 2;
          const tap = auxColTap[colIdx] ?? auxGlobalTap;
          const sig =
            tap === 'POST'
              ? baseSig * faderFactor * (sendPct / 100 + 0.25)
              : baseSig * (sendPct / 100 + 0.25);
          applyOrbPulse(el, key, isOn, sig, ch.mute && tap === 'POST');
        } else if (group === 'mon') {
          const busId = (colIdx + 1) as MatrixBusId;
          const xp = mtx.buses[busId]?.crosspoints[getChSourceId(chId)];
          const isOn = Boolean(xp?.on);
          const sig = baseSig * ((xp?.levelPct ?? 78) / 100 + 0.25);
          applyOrbPulse(el, key, isOn, sig, ch.mute && (xp?.tap ?? monGlobalTap) === 'POST');
        } else if (group === 'main') {
          const isOn = !ch.mute;
          const sig = baseSig * faderFactor * 1.15;
          applyOrbPulse(el, key, isOn, sig, ch.mute);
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
    <div className="mx4d-panel rounded-xl overflow-hidden flex flex-col shrink-0">
      {/* Compact 4D Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 border-b border-white/10 bg-black/30">
        <div className="flex items-center gap-1">
          {(['CH1-12', 'CH13-24', 'CH25-32', 'ALL'] as RangeFilter[]).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRangeFilter(r)}
              className={`mx4d-pill px-2.5 py-1 text-[7px] font-extrabold cursor-pointer transition border ${
                rangeFilter === r
                  ? 'bg-[#2ea8ff]/25 border-[#2ea8ff] text-sky-100 shadow-[0_0_10px_rgba(46,168,255,0.45)]'
                  : 'bg-white/5 border-white/15 text-slate-300 hover:bg-white/10'
              }`}
            >
              {r}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 text-[7px] font-mono-tech tabular-nums">
          <button
            type="button"
            onClick={toggleAuxAll}
            className={`mx4d-pill px-2.5 py-1 border font-extrabold cursor-pointer transition ${
              auxGlobalTap === 'PRE'
                ? 'border-[#25e86e]/80 bg-[#25e86e]/20 text-emerald-200'
                : 'border-amber-400/80 bg-amber-500/20 text-amber-200'
            }`}
          >
            AUX: {auxGlobalTap}
          </button>
          <button
            type="button"
            onClick={() => setMonGlobalTap((m) => (m === 'PRE' ? 'POST' : 'PRE'))}
            className={`mx4d-pill px-2.5 py-1 border font-extrabold cursor-pointer transition ${
              monGlobalTap === 'PRE'
                ? 'border-[#25e86e]/80 bg-[#25e86e]/20 text-emerald-200'
                : 'border-[#b45cff]/80 bg-[#b45cff]/25 text-purple-200'
            }`}
          >
            MON: {monGlobalTap}
          </button>
          <span
            ref={levelTextRef}
            className="mx4d-pill px-2.5 py-1 bg-black/50 border border-sky-400/40 text-sky-200 font-bold"
          >
            {selectedChannel.code} 0%
          </span>
        </div>
      </div>

      {/* 4D Glossy Orb LED Matrix Grid */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-center table-fixed min-w-[740px]">
          <thead className="sticky top-0 z-20 bg-[#0d1118]/95 backdrop-blur-sm">
            {/* Group Header Row */}
            <tr>
              <th
                rowSpan={2}
                className="w-[82px] sticky left-0 z-30 bg-gradient-to-b from-[#171d28] to-[#0b0e14] border-b border-r border-white/12 px-2 py-1.5 text-left align-middle"
              >
                <div className="text-[8.5px] font-extrabold tracking-widest text-white leading-none">
                  MATRIX
                </div>
                <div className="text-[6.5px] font-mono-tech text-sky-300/85 mt-0.5 leading-none">
                  HTNproX
                </div>
                <div className="flex items-center gap-1 mt-1">
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[#25e86e]"
                    style={{ boxShadow: '0 0 8px #25e86e' }}
                  />
                  <span className="text-[5.5px] font-bold text-emerald-300 tracking-wide">
                    ĐÃ LƯU
                  </span>
                </div>
              </th>

              <th
                colSpan={4}
                className="py-1 text-[7.5px] font-extrabold tracking-widest text-[#ff8a00] border-r border-white/10"
                style={{
                  borderBottom: '2px solid #ff8a00',
                  boxShadow: '0 2px 10px -2px rgba(255,138,0,0.5)',
                  background: 'linear-gradient(180deg, rgba(255,138,0,0.16), transparent)',
                }}
              >
                FX
              </th>
              <th
                colSpan={6}
                className="py-1 text-[7.5px] font-extrabold tracking-widest text-[#25e86e] border-r border-white/10"
                style={{
                  borderBottom: '2px solid #25e86e',
                  boxShadow: '0 2px 10px -2px rgba(37,232,110,0.5)',
                  background: 'linear-gradient(180deg, rgba(37,232,110,0.15), transparent)',
                }}
              >
                AUX
              </th>
              <th
                colSpan={5}
                className="py-1 text-[7.5px] font-extrabold tracking-widest text-[#b45cff] border-r border-white/10"
                style={{
                  borderBottom: '2px solid #b45cff',
                  boxShadow: '0 2px 10px -2px rgba(180,92,255,0.5)',
                  background: 'linear-gradient(180deg, rgba(180,92,255,0.16), transparent)',
                }}
              >
                MON
              </th>
              <th
                className="w-[62px] py-1 text-[7.5px] font-extrabold tracking-widest text-[#2ea8ff]"
                style={{
                  borderBottom: '2px solid #2ea8ff',
                  boxShadow: '0 2px 10px -2px rgba(46,168,255,0.55)',
                  background: 'linear-gradient(180deg, rgba(46,168,255,0.18), transparent)',
                }}
              >
                MAIN
              </th>
            </tr>

            {/* Sub-header Row */}
            <tr className="bg-[#0b0f17]">
              {FX_COLS.map((c) => (
                <th
                  key={c.label}
                  className="border-b border-r border-white/8 px-0.5 py-1"
                >
                  <div className="text-[7px] font-extrabold text-orange-200 leading-none">{c.label}</div>
                  <div className="mt-0.5 inline-block mx4d-pill px-1 py-[1px] text-[5px] font-extrabold bg-amber-500/20 text-amber-300 border border-amber-400/40">
                    POST
                  </div>
                </th>
              ))}

              {AUX_COLS.map((c, idx) => {
                const tap = auxColTap[idx] ?? auxGlobalTap;
                return (
                  <th
                    key={c.label}
                    className="border-b border-r border-white/8 px-0.5 py-1"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setAuxColTap((p) => ({ ...p, [idx]: tap === 'PRE' ? 'POST' : 'PRE' }))
                      }
                      title={`Đổi PRE/POST cho ${c.label}`}
                      className="w-full cursor-pointer group flex flex-col items-center gap-0.5"
                    >
                      <span className="text-[7px] font-extrabold text-emerald-200 leading-none group-hover:text-white">
                        {c.label}
                      </span>
                      <span
                        className={`mx4d-pill px-1 py-[1px] text-[5px] font-extrabold border ${
                          tap === 'POST'
                            ? 'bg-amber-500/25 text-amber-200 border-amber-400/60'
                            : 'bg-[#25e86e]/20 text-emerald-200 border-[#25e86e]/60'
                        }`}
                      >
                        {tap}
                      </span>
                    </button>
                  </th>
                );
              })}

              {MON_COLS.map((c) => (
                <th
                  key={c.label}
                  className="border-b border-r border-white/8 px-0.5 py-1"
                >
                  <div className="text-[7px] font-extrabold text-purple-200 leading-none">{c.label}</div>
                  <div className="mt-0.5 inline-block mx4d-pill px-1 py-[1px] text-[5px] font-extrabold bg-[#b45cff]/20 text-purple-200 border border-[#b45cff]/50">
                    {monGlobalTap}
                  </div>
                </th>
              ))}

              <th className="border-b border-white/8 px-0.5 py-1">
                <div className="text-[7px] font-extrabold text-sky-100 leading-none">L / R</div>
                <div className="mt-0.5 inline-block mx4d-pill px-1 py-[1px] text-[5px] font-extrabold bg-[#2ea8ff]/20 text-sky-200 border border-[#2ea8ff]/50">
                  FOH
                </div>
              </th>
            </tr>
          </thead>

          <tbody>
            {visibleChannels.map((ch, rowIdx) => {
              const isSel = ch.id === selectedChannel.id;
              const rowBg = isSel
                ? 'bg-[#132844]/90'
                : rowIdx % 2 === 0
                  ? 'bg-[#0a0d14]'
                  : 'bg-[#0e121b]';
              const srcId = getChSourceId(ch.id);

              return (
                <tr
                  key={ch.id}
                  onClick={() => onSelectChannel(ch.id)}
                  className={`${rowBg} hover:bg-[#172c48] transition-colors cursor-pointer`}
                >
                  {/* Sticky Channel Label */}
                  <td
                    className={`sticky left-0 z-10 ${rowBg} border-b border-r border-white/10 px-2 py-1 text-left whitespace-nowrap ${
                      isSel ? 'text-sky-200 shadow-[inset_3px_0_0_#2ea8ff]' : 'text-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[7.5px] font-mono-tech font-extrabold">{ch.code}</span>
                      <span className="text-[5.8px] text-slate-400 truncate max-w-[38px]">
                        {ch.name}
                      </span>
                    </div>
                  </td>

                  {/* FX1..FX4 4D Glossy Orbs */}
                  {FX_COLS.map((c, idx) => {
                    const sendPct = getSendPct(ch, c.sendIdx);
                    const isOn = sendPct > 2;
                    return (
                      <td
                        key={c.label}
                        className="border-b border-r border-white/5 p-0"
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
                          className="mx4d-cell-btn w-full h-[22px] flex items-center justify-center"
                        >
                          <span
                            ref={setLedRef(`${ch.id}:fx:${idx}`)}
                            style={{ '--c': '#ff8a00' } as React.CSSProperties}
                            className={`mx4d-led w-[13px] h-[13px] ${isOn ? 'mx4d-led-on' : 'mx4d-led-off'}`}
                          />
                        </button>
                      </td>
                    );
                  })}

                  {/* AUX 1..6 4D Glossy Orbs */}
                  {AUX_COLS.map((c, idx) => {
                    const sendPct = getSendPct(ch, c.sendIdx);
                    const isOn = sendPct > 2;
                    const tap = auxColTap[idx] ?? auxGlobalTap;
                    const orbColor = tap === 'POST' ? '#fbbf24' : '#25e86e';
                    return (
                      <td
                        key={c.label}
                        className="border-b border-r border-white/5 p-0"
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
                          className="mx4d-cell-btn w-full h-[22px] flex items-center justify-center"
                        >
                          <span
                            ref={setLedRef(`${ch.id}:aux:${idx}`)}
                            style={{ '--c': orbColor } as React.CSSProperties}
                            className={`mx4d-led w-[13px] h-[13px] ${isOn ? 'mx4d-led-on' : 'mx4d-led-off'}`}
                          />
                        </button>
                      </td>
                    );
                  })}

                  {/* MON 1..5 4D Glossy Orbs */}
                  {MON_COLS.map((c, idx) => {
                    const xp = matrixMr32.buses[c.busId]?.crosspoints[srcId] ?? DEFAULT_XP;
                    const isOn = Boolean(xp.on);
                    return (
                      <td
                        key={c.label}
                        className="border-b border-r border-white/5 p-0"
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
                          className="mx4d-cell-btn w-full h-[22px] flex items-center justify-center"
                        >
                          <span
                            ref={setLedRef(`${ch.id}:mon:${idx}`)}
                            style={{ '--c': '#b45cff' } as React.CSSProperties}
                            className={`mx4d-led w-[13px] h-[13px] ${isOn ? 'mx4d-led-on' : 'mx4d-led-off'}`}
                          />
                        </button>
                      </td>
                    );
                  })}

                  {/* MAIN L/R 4D Glossy Orb */}
                  <td
                    className="border-b border-white/5 p-0"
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
                      className="mx4d-cell-btn w-full h-[22px] flex items-center justify-center"
                    >
                      <span
                        ref={setLedRef(`${ch.id}:main:0`)}
                        style={{ '--c': '#2ea8ff' } as React.CSSProperties}
                        className={`mx4d-led w-[14px] h-[14px] ${!ch.mute ? 'mx4d-led-on' : 'mx4d-led-off'}`}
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
