import React, { useEffect, useRef, useState } from 'react';
import { audioEngine } from '../audio/audioEngine';
import { DriveHardwareOutPair, DriveRackState, DriveRouteTarget, DriveWayId } from '../types/mixer';
import { faderToDbLabel, formatHzCompact } from '../utils/dspMath';
import { DynamicEq6BandRack } from './DynamicEq6BandRack';

export interface DriveCrossoverPopupProps {
  driveRack: DriveRackState;
  initialWayId: DriveWayId;
  onClose: () => void;
  onUpdateDriveRack: (updater: (prev: DriveRackState) => DriveRackState) => void;
  onEnsureAudio?: () => void;
}

const ROUTE_TARGETS: { id: DriveRouteTarget; label: string }[] = [
  { id: 'MAIN', label: 'MAIN L/R' },
  { id: 'AUX1', label: 'AUX 1' },
  { id: 'AUX2', label: 'AUX 2' },
  { id: 'AUX3', label: 'AUX 3' },
  { id: 'AUX4', label: 'AUX 4' },
  { id: 'AUX5', label: 'AUX 5' },
  { id: 'AUX6', label: 'AUX 6' },
  { id: 'MON1', label: 'MON 1' },
  { id: 'MON2', label: 'MON 2' },
  { id: 'MON3', label: 'MON 3' },
  { id: 'MON4', label: 'MON 4' },
  { id: 'MON5', label: 'MON 5' },
];

const HW_OUT_PAIRS: { id: DriveHardwareOutPair; label: string }[] = [
  { id: 'DEFAULT', label: 'Auto L/R' },
  { id: 'OUT_1_2', label: 'OUT 1–2' },
  { id: 'OUT_3_4', label: 'OUT 3–4' },
  { id: 'OUT_5_6', label: 'OUT 5–6' },
  { id: 'OUT_7_8', label: 'OUT 7–8' },
];

const WAY_COLORS: Record<DriveWayId, { stroke: string; fill: string; text: string; border: string; accent: string }> = {
  sub: { stroke: '#ef4444', fill: 'rgba(239,68,68,0.22)', text: 'text-rose-400', border: 'border-rose-500/70', accent: 'accent-rose-500' },
  mid: { stroke: '#f59e0b', fill: 'rgba(245,158,11,0.2)', text: 'text-amber-400', border: 'border-amber-500/70', accent: 'accent-amber-400' },
  high: { stroke: '#38bdf8', fill: 'rgba(56,189,248,0.2)', text: 'text-sky-400', border: 'border-sky-500/70', accent: 'accent-sky-400' },
};

type DragMode =
  | { kind: 'freq'; target: 'subHpf' | 'subMid' | 'midHigh' | 'highLpf' }
  | { kind: 'gain'; way: DriveWayId }
  | null;

function fmtHzPill(hz: number): string {
  if (hz >= 1000) return `${(hz / 1000).toFixed(hz >= 10000 ? 0 : 2)} kHz`;
  return `${Math.round(hz)} Hz`;
}

function faderPctToDb(pct: number): number {
  if (pct <= 0) return -36;
  return Number((((pct - 82) / 18) * 6).toFixed(1));
}

function dbToFaderPct(db: number): number {
  return Math.max(0, Math.min(100, 82 + (db / 6) * 18));
}

export const DriveCrossoverPopup: React.FC<DriveCrossoverPopupProps> = ({
  driveRack,
  initialWayId,
  onClose,
  onUpdateDriveRack,
  onEnsureAudio,
}) => {
  const [selectedWay, setSelectedWay] = useState<DriveWayId>(initialWayId);
  const [viewMode, setViewMode] = useState<'crossover' | 'dyneq6'>('crossover');
  const [hoverTarget, setHoverTarget] = useState<string | null>(null);
  const [activeHint, setActiveHint] = useState<string | null>(null);
  const [phaseReadout, setPhaseReadout] = useState(() =>
    audioEngine.measureDrivePhaseAndDelay('mid', 'sub'),
  );
  const initialGen = audioEngine.getTestSignalStatus();
  const [genMode, setGenMode] = useState<'off' | 'pink' | 'white' | 'sine' | 'sweep'>(initialGen.mode);
  const [genTarget, setGenTarget] = useState<'MAIN' | 'SUB' | 'MID' | 'HIGH'>(initialGen.target);
  const [genFreq, setGenFreq] = useState<number>(initialGen.freqHz);
  const [genLevelDb, setGenLevelDb] = useState<number>(initialGen.levelDb);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<DragMode>(null);

  const toggleTestGen = (mode: 'pink' | 'white' | 'sine' | 'sweep') => {
    if (genMode === mode) {
      audioEngine.stopTestSignal();
      setGenMode('off');
      return;
    }
    onEnsureAudio?.();
    audioEngine.startTestSignal(mode, genFreq, genLevelDb, genTarget);
    setGenMode(mode);
  };

  useEffect(() => {
    const id = setInterval(() => {
      setPhaseReadout(audioEngine.measureDrivePhaseAndDelay('mid', 'sub'));
    }, 260);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    setSelectedWay(initialWayId);
  }, [initialWayId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const subHpf = driveRack.sub.hpfHz ?? 35;
  const xSubMid = driveRack.sub.lpfHz ?? 237;
  const xMidHigh = driveRack.mid.lpfHz ?? 1120;
  const highLpf = driveRack.high.lpfHz ?? 18000;

  // Synced 3-way frequency update helper
  const syncCrossover = (nextSubHpf: number, nextSubMid: number, nextMidHigh: number, nextHighLpf: number) => {
    const sh = Math.max(20, Math.min(160, Math.round(nextSubHpf)));
    const sm = Math.max(sh + 30, Math.min(1800, Math.round(nextSubMid)));
    const mh = Math.max(sm + 120, Math.min(12000, Math.round(nextMidHigh)));
    const hl = Math.max(mh + 400, Math.min(20000, Math.round(nextHighLpf)));
    onUpdateDriveRack((prev) => ({
      sub: { ...prev.sub, hpfHz: sh, lpfHz: sm, shortRange: `${sh}-${formatHzCompact(sm)}` },
      mid: { ...prev.mid, hpfHz: sm, lpfHz: mh, shortRange: `${formatHzCompact(sm)}-${formatHzCompact(mh)}` },
      high: { ...prev.high, hpfHz: mh, lpfHz: hl, shortRange: `${formatHzCompact(mh)}-${formatHzCompact(hl)}` },
    }));
  };

  // Draw clean full-width 3-Way Crossover Canvas (NO floating inspector box!)
  useEffect(() => {
    const cvs = canvasRef.current;
    if (!cvs) return;
    const rect = cvs.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 40) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.floor(rect.width * dpr);
    const h = Math.floor(rect.height * dpr);
    if (cvs.width !== w || cvs.height !== h) {
      cvs.width = w;
      cvs.height = h;
    }
    const ctx = cvs.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cw = rect.width;
    const ch = rect.height;
    const padL = 34;
    const padR = 16;
    const padT = 22;
    const padB = 24;
    const pw = Math.max(10, cw - padL - padR);
    const ph = Math.max(10, ch - padT - padB);

    const minLog = Math.log10(20);
    const maxLog = Math.log10(20000);
    const fToX = (f: number) => padL + ((Math.log10(Math.max(20, Math.min(20000, f))) - minLog) / (maxLog - minLog)) * pw;
    const dbToY = (db: number) => padT + ((12 - Math.max(-42, Math.min(12, db))) / 54) * ph;

    ctx.fillStyle = '#05070c';
    ctx.fillRect(0, 0, cw, ch);

    // Grid
    ctx.lineWidth = 1;
    ctx.font = 'bold 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    [20, 35, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].forEach((f) => {
      const x = fToX(f);
      ctx.strokeStyle = 'rgba(148,163,184,0.12)';
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + ph);
      ctx.stroke();
      if (f === 35) return;
      ctx.fillStyle = 'rgba(148,163,184,0.62)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(f >= 1000 ? `${f / 1000}k` : String(f), x, padT + ph + 6);
    });

    [12, 6, 0, -6, -12, -24, -36].forEach((db) => {
      const y = dbToY(db);
      ctx.strokeStyle = db === 0 ? 'rgba(148,163,184,0.38)' : 'rgba(148,163,184,0.11)';
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + pw, y);
      ctx.stroke();
      ctx.fillStyle = db === 0 ? 'rgba(226,232,240,0.9)' : 'rgba(148,163,184,0.62)';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(db > 0 ? `+${db}` : String(db), padL - 6, y);
    });

    // LR4 (24 dB/oct) bandpass magnitude helper
    const bandDb = (f: number, hpf: number, lpf: number, gainDb: number, muted: boolean): number => {
      if (muted) return -42;
      const hpMag = 1 / (1 + Math.pow(hpf / Math.max(1, f), 4));
      const lpMag = 1 / (1 + Math.pow(f / Math.max(1, lpf), 4));
      const db = gainDb + 20 * Math.log10(Math.max(1e-4, hpMag * lpMag));
      return Math.max(-42, Math.min(12, db));
    };

    const ways: { id: DriveWayId; hpf: number; lpf: number; gain: number; title: string; range: string }[] = [
      { id: 'sub', hpf: subHpf, lpf: xSubMid, gain: faderPctToDb(driveRack.sub.faderPct), title: 'SUB', range: `${subHpf}–${formatHzCompact(xSubMid)}` },
      { id: 'mid', hpf: xSubMid, lpf: xMidHigh, gain: faderPctToDb(driveRack.mid.faderPct), title: 'MID / LOW', range: `${formatHzCompact(xSubMid)}–${formatHzCompact(xMidHigh)}` },
      { id: 'high', hpf: xMidHigh, lpf: highLpf, gain: faderPctToDb(driveRack.high.faderPct), title: 'HIGH', range: `${formatHzCompact(xMidHigh)}–${formatHzCompact(highLpf)}` },
    ];

    ways.forEach((way) => {
      const col = WAY_COLORS[way.id];
      const muted = driveRack[way.id].mute;
      const isSel = selectedWay === way.id;
      const isPol = Boolean(driveRack[way.id].polarity);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(padL, padT + ph);
      for (let i = 0; i <= 160; i++) {
        const f = Math.pow(10, minLog + (i / 160) * (maxLog - minLog));
        ctx.lineTo(fToX(f), dbToY(bandDb(f, way.hpf, way.lpf, way.gain, muted)));
      }
      ctx.lineTo(padL + pw, padT + ph);
      ctx.closePath();
      ctx.fillStyle = isSel ? col.fill.replace('0.22', '0.3').replace('0.2)', '0.28)') : col.fill;
      ctx.fill();

      ctx.beginPath();
      for (let i = 0; i <= 160; i++) {
        const f = Math.pow(10, minLog + (i / 160) * (maxLog - minLog));
        const px = fToX(f);
        const py = dbToY(bandDb(f, way.hpf, way.lpf, way.gain, muted));
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = col.stroke;
      ctx.lineWidth = isSel ? 3.2 : 2;
      ctx.stroke();
      ctx.restore();

      // Direct draggable Gain Handle at band center
      const centerF = Math.sqrt(way.hpf * way.lpf);
      const cx = fToX(centerF);
      const cy = muted ? dbToY(-36) : dbToY(Math.max(-18, Math.min(8, way.gain)));
      const badgeW = 92;
      const badgeH = 32;
      const bx = Math.max(padL + 4, Math.min(padL + pw - badgeW - 4, cx - badgeW / 2));
      const by = Math.max(padT + 4, Math.min(padT + ph - badgeH - 4, cy - badgeH - 12));

      // Connector stem from handle to node pill
      ctx.save();
      ctx.strokeStyle = col.stroke;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(bx + badgeW / 2, by + badgeH);
      ctx.stroke();

      // Gain node dot directly on curve (drag up/down!)
      ctx.fillStyle = isSel ? col.stroke : '#090c14';
      ctx.strokeStyle = isSel ? '#f8fafc' : col.stroke;
      ctx.lineWidth = isSel ? 2.5 : 2.2;
      ctx.beginPath();
      ctx.arc(cx, cy, isSel ? 7.5 : 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Crisp inline label badge (no giant box obscuring other bands)
      ctx.fillStyle = isSel ? 'rgba(15,23,42,0.92)' : 'rgba(9,12,20,0.82)';
      ctx.strokeStyle = isSel ? col.stroke : 'rgba(148,163,184,0.35)';
      ctx.lineWidth = isSel ? 1.5 : 1;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(bx, by, badgeW, badgeH, 6);
      } else {
        ctx.rect(bx, by, badgeW, badgeH);
      }
      ctx.fill();
      ctx.stroke();

      ctx.font = '800 9.5px ui-sans-serif, system-ui, sans-serif';
      ctx.fillStyle = col.stroke;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(
        `${way.title}${muted ? ' [M]' : isPol ? ' Ø' : ''}`,
        bx + badgeW / 2,
        by + 4,
      );

      ctx.font = '700 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = '#e2e8f0';
      const gainText = muted ? 'MUTE' : `${way.gain >= 0 ? '+' : ''}${way.gain.toFixed(1)}dB`;
      ctx.fillText(`${way.range} · ${gainText}`, bx + badgeW / 2, by + 17);
      ctx.restore();
    });

    // Vertical dashed crossover markers + circular draggable handles
    const drawMarker = (f: number, color: string, label: string, isHot: boolean) => {
      const x = fToX(f);
      const y = dbToY(0);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = color;
      ctx.lineWidth = isHot ? 2.6 : 1.7;
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + ph);
      ctx.stroke();
      ctx.setLineDash([]);

      // Small freq tag at top of line
      const tagW = 46;
      const tx = Math.max(padL, Math.min(padL + pw - tagW, x - tagW / 2));
      ctx.fillStyle = color;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(tx, 3, tagW, 14, 4);
      } else {
        ctx.rect(tx, 3, tagW, 14);
      }
      ctx.fill();
      ctx.font = '800 8px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = '#05070c';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, tx + tagW / 2, 10.5);

      // Circular draggable handle
      ctx.fillStyle = isHot ? color : '#090c14';
      ctx.strokeStyle = isHot ? '#f8fafc' : color;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.arc(x, y, isHot ? 10 : 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };

    drawMarker(subHpf, '#ef4444', fmtHzPill(subHpf), hoverTarget === 'subHpf');
    drawMarker(xSubMid, '#f59e0b', fmtHzPill(xSubMid), hoverTarget === 'subMid');
    drawMarker(xMidHigh, '#38bdf8', fmtHzPill(xMidHigh), hoverTarget === 'midHigh');
    drawMarker(highLpf, '#22c55e', fmtHzPill(highLpf), hoverTarget === 'highLpf');
  }, [driveRack, selectedWay, subHpf, xSubMid, xMidHigh, highLpf, hoverTarget]);

  const getPointerCoords = (e: React.PointerEvent<HTMLCanvasElement> | React.WheelEvent<HTMLCanvasElement>) => {
    const cvs = canvasRef.current;
    if (!cvs) return null;
    const rect = cvs.getBoundingClientRect();
    const padL = 34;
    const padR = 16;
    const padT = 22;
    const padB = 24;
    const pw = Math.max(10, rect.width - padL - padR);
    const ph = Math.max(10, rect.height - padT - padB);
    const rx = Math.max(0, Math.min(1, (e.clientX - rect.left - padL) / pw));
    const ry = Math.max(0, Math.min(1, (e.clientY - rect.top - padT) / ph));
    const minLog = Math.log10(20);
    const maxLog = Math.log10(20000);
    const hz = Math.pow(10, minLog + rx * (maxLog - minLog));
    const db = 12 - ry * 54;
    return { hz, db };
  };

  const detectWayAtHz = (hz: number): DriveWayId => {
    if (hz < xSubMid) return 'sub';
    if (hz < xMidHigh) return 'mid';
    return 'high';
  };

  const detectFreqMarker = (hz: number): 'subHpf' | 'subMid' | 'midHigh' | 'highLpf' | null => {
    const candidates: { id: 'subHpf' | 'subMid' | 'midHigh' | 'highLpf'; dist: number }[] = [
      { id: 'subHpf', dist: Math.abs(Math.log10(hz / subHpf)) },
      { id: 'subMid', dist: Math.abs(Math.log10(hz / xSubMid)) },
      { id: 'midHigh', dist: Math.abs(Math.log10(hz / xMidHigh)) },
      { id: 'highLpf', dist: Math.abs(Math.log10(hz / highLpf)) },
    ];
    candidates.sort((a, b) => a.dist - b.dist);
    return candidates[0].dist < 0.085 ? candidates[0].id : null;
  };

  const handleCanvasPointer = (e: React.PointerEvent<HTMLCanvasElement>, phase: 'down' | 'move' | 'up') => {
    if (phase === 'up') {
      dragRef.current = null;
      setActiveHint(null);
      return;
    }
    const coords = getPointerCoords(e);
    if (!coords) return;

    if (phase === 'down') {
      const marker = detectFreqMarker(coords.hz);
      if (marker) {
        dragRef.current = { kind: 'freq', target: marker };
        setHoverTarget(marker);
        if (marker === 'subHpf') setSelectedWay('sub');
        else if (marker === 'subMid') setSelectedWay('sub');
        else if (marker === 'midHigh') setSelectedWay('mid');
        else setSelectedWay('high');
      } else {
        const way = detectWayAtHz(coords.hz);
        setSelectedWay(way);
        dragRef.current = { kind: 'gain', way };
        const clampedDb = Math.max(-18, Math.min(6, Math.round(coords.db * 2) / 2));
        onUpdateDriveRack((prev) => ({
          ...prev,
          [way]: { ...prev[way], faderPct: dbToFaderPct(clampedDb), mute: false },
        }));
        setActiveHint(`${way.toUpperCase()} GAIN ${clampedDb >= 0 ? '+' : ''}${clampedDb.toFixed(1)} dB`);
      }
      (e.target as HTMLCanvasElement).setPointerCapture?.(e.pointerId);
      return;
    }

    // move
    if (!dragRef.current) {
      const marker = detectFreqMarker(coords.hz);
      setHoverTarget(marker);
      return;
    }

    if (dragRef.current.kind === 'freq') {
      const t = dragRef.current.target;
      if (t === 'subHpf') {
        syncCrossover(coords.hz, xSubMid, xMidHigh, highLpf);
        setActiveHint(`SUB HPF: ${fmtHzPill(coords.hz)}`);
      } else if (t === 'subMid') {
        syncCrossover(subHpf, coords.hz, xMidHigh, highLpf);
        setActiveHint(`SUB / MID: ${fmtHzPill(coords.hz)}`);
      } else if (t === 'midHigh') {
        syncCrossover(subHpf, xSubMid, coords.hz, highLpf);
        setActiveHint(`MID / HIGH: ${fmtHzPill(coords.hz)}`);
      } else {
        syncCrossover(subHpf, xSubMid, xMidHigh, coords.hz);
        setActiveHint(`HIGH LPF: ${fmtHzPill(coords.hz)}`);
      }
    } else {
      const way = dragRef.current.way;
      const clampedDb = Math.max(-18, Math.min(6, Math.round(coords.db * 2) / 2));
      onUpdateDriveRack((prev) => ({
        ...prev,
        [way]: { ...prev[way], faderPct: dbToFaderPct(clampedDb), mute: false },
      }));
      setActiveHint(`${way.toUpperCase()} GAIN ${clampedDb >= 0 ? '+' : ''}${clampedDb.toFixed(1)} dB`);
    }
  };

  const handleCanvasWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const coords = getPointerCoords(e);
    if (!coords) return;
    const way = detectWayAtHz(coords.hz);
    setSelectedWay(way);
    const dir = e.deltaY < 0 ? 1 : -1;
    if (e.shiftKey) {
      onUpdateDriveRack((prev) => {
        const nextDly = Math.max(0, Math.min(20, Number(((prev[way].delayMs ?? 0) + dir * 0.1).toFixed(1))));
        setActiveHint(`${way.toUpperCase()} DELAY ${nextDly.toFixed(1)} ms`);
        return { ...prev, [way]: { ...prev[way], delayMs: nextDly } };
      });
    } else {
      onUpdateDriveRack((prev) => {
        const curDb = faderPctToDb(prev[way].faderPct);
        const nextDb = Math.max(-18, Math.min(6, Number((curDb + dir * 0.5).toFixed(1))));
        setActiveHint(`${way.toUpperCase()} GAIN ${nextDb >= 0 ? '+' : ''}${nextDb.toFixed(1)} dB`);
        return { ...prev, [way]: { ...prev[way], faderPct: dbToFaderPct(nextDb), mute: false } };
      });
    }
  };

  const handleCanvasDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const cvs = canvasRef.current;
    if (!cvs) return;
    const rect = cvs.getBoundingClientRect();
    const rx = Math.max(0, Math.min(1, (e.clientX - rect.left - 34) / Math.max(10, rect.width - 50)));
    const hz = Math.pow(10, Math.log10(20) + rx * (Math.log10(20000) - Math.log10(20)));
    const way = detectWayAtHz(hz);
    setSelectedWay(way);
    onUpdateDriveRack((prev) => {
      const nextPol = !prev[way].polarity;
      setActiveHint(`${way.toUpperCase()} PHA ${nextPol ? 'Ø180°' : 'Ø0°'}`);
      return { ...prev, [way]: { ...prev[way], polarity: nextPol } };
    });
  };

  const cursorClass = hoverTarget
    ? 'cursor-ew-resize'
    : dragRef.current?.kind === 'gain'
      ? 'cursor-ns-resize'
      : 'cursor-crosshair';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="app-popup-surface w-full max-w-5xl max-h-[92vh] rounded-2xl border border-amber-500/45 bg-gradient-to-b from-[#0f131f] via-[#090b12] to-[#05060a] shadow-[0_28px_80px_rgba(0,0,0,0.9)] overflow-y-auto flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header + Direct Synced Pills */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-800/90">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                const mSub = audioEngine.measureDrivePhaseAndDelay('mid', 'sub');
                const mHigh = audioEngine.measureDrivePhaseAndDelay('mid', 'high');
                setPhaseReadout(mSub);
                if (mSub.hasSignal) {
                  onUpdateDriveRack((prev) => ({
                    sub: {
                      ...prev.sub,
                      delayMs: Number(Math.min(20, mSub.delayMs).toFixed(1)),
                      polarity: mSub.invertSuggested,
                    },
                    mid: { ...prev.mid, delayMs: 0, polarity: false },
                    high: {
                      ...prev.high,
                      delayMs: Number(Math.min(20, mHigh.hasSignal ? mHigh.delayMs : 0).toFixed(1)),
                      polarity: mHigh.hasSignal ? mHigh.invertSuggested : false,
                    },
                  }));
                  setActiveHint(
                    `CÂN PHA: SUB ${mSub.delayMs.toFixed(1)}ms (${mSub.distanceM.toFixed(2)}m) ${
                      mSub.invertSuggested ? 'Ø180°' : 'Ø0°'
                    }`,
                  );
                } else {
                  onUpdateDriveRack((prev) => ({
                    sub: { ...prev.sub, delayMs: 0, polarity: false },
                    mid: { ...prev.mid, delayMs: 0.4, polarity: false },
                    high: { ...prev.high, delayMs: 0, polarity: false },
                  }));
                  setActiveHint('CÂN PHA CHUẨN: 0.0 / 0.4 / 0.0 ms');
                }
              }}
              className="hw-btn active-blue px-2.5 py-1 rounded-md text-[10px] font-extrabold cursor-pointer"
              title="Đo tương quan pha & độ lệch thời gian thực tế giữa SUB / MID / HIGH"
            >
              AUTO CÂN PHA
            </button>
            {(() => {
              const routingStatus = audioEngine.getDriveRoutingStatus(driveRack);
              return (
                <span
                  className={`px-1.5 py-0.5 rounded border text-[9px] font-mono-tech font-bold ${
                    routingStatus.mode === 'discrete'
                      ? 'border-emerald-500/70 bg-emerald-950/50 text-emerald-200'
                      : !phaseReadout.hasSignal
                        ? 'border-slate-700 bg-slate-900/70 text-slate-400'
                        : phaseReadout.correlation >= 0.25
                          ? 'border-emerald-500/60 bg-emerald-950/40 text-emerald-300'
                          : 'border-amber-500/60 bg-amber-950/40 text-amber-300'
                  }`}
                  title="Độ tương quan pha & trạng thái tách cổng âm thanh đa kênh thực tế"
                >
                  {phaseReadout.hasSignal
                    ? `PHA ${phaseReadout.correlation >= 0 ? '+' : ''}${phaseReadout.correlation.toFixed(2)} · Δ${phaseReadout.delayMs.toFixed(1)}ms`
                    : routingStatus.mode === 'discrete'
                      ? `TÁCH ${routingStatus.activeOutChannels}/${routingStatus.maxOutChannels}CH LIVE`
                      : `${routingStatus.maxOutChannels}CH OUT · STEREO`}
                </span>
              );
            })()}
            <button
              type="button"
              onClick={() => syncCrossover(35, 237, 1120, 18000)}
              className="hw-btn px-2 py-1 rounded-md text-[9.5px] font-extrabold text-slate-300 cursor-pointer"
              title="Đặt lại điểm cắt 3-Way chuẩn 24dB/oct"
            >
              MẶC ĐỊNH
            </button>
            <div className="flex items-center gap-1 text-[9.5px] font-mono-tech font-extrabold">
              <span className="px-1.5 py-0.5 rounded border border-rose-500/70 bg-rose-950/40 text-rose-300">
                HPF {fmtHzPill(subHpf)}
              </span>
              <span className="px-1.5 py-0.5 rounded border border-amber-500/70 bg-amber-950/40 text-amber-300">
                {fmtHzPill(xSubMid)}
              </span>
              <span className="px-1.5 py-0.5 rounded border border-sky-500/70 bg-sky-950/40 text-sky-300">
                {fmtHzPill(xMidHigh)}
              </span>
              <span className="px-1.5 py-0.5 rounded border border-emerald-500/70 bg-emerald-950/40 text-emerald-300">
                LPF {fmtHzPill(highLpf)}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center bg-slate-950 border border-slate-800 rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('crossover')}
                className={`px-2 py-0.5 rounded text-[9px] font-extrabold cursor-pointer transition ${
                  viewMode === 'crossover'
                    ? 'bg-amber-500/25 border border-amber-400/80 text-amber-200'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                CROSSOVER 3-WAY
              </button>
              <button
                type="button"
                onClick={() => setViewMode('dyneq6')}
                className={`px-2 py-0.5 rounded text-[9px] font-extrabold cursor-pointer transition ${
                  viewMode === 'dyneq6'
                    ? 'bg-emerald-500/25 border border-emerald-400/80 text-emerald-200'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                6-BAND DYN EQ
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng crossover"
              className="w-7 h-7 rounded-full bg-slate-900 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Main Graph: 3-Way Crossover OR 6-Band Dynamic EQ per Drive Way */}
        {viewMode === 'crossover' ? (
          <div className="relative h-[280px] sm:h-[320px] w-full bg-[#05070c]">
            <canvas
              ref={canvasRef}
              onPointerDown={(e) => handleCanvasPointer(e, 'down')}
              onPointerMove={(e) => handleCanvasPointer(e, 'move')}
              onPointerUp={(e) => handleCanvasPointer(e, 'up')}
              onPointerCancel={(e) => handleCanvasPointer(e, 'up')}
              onPointerLeave={() => {
                if (!dragRef.current) setHoverTarget(null);
              }}
              onWheel={handleCanvasWheel}
              onDoubleClick={handleCanvasDoubleClick}
              className={`w-full h-full block touch-none ${cursorClass}`}
            />
            {activeHint && (
              <div className="pointer-events-none absolute left-1/2 top-2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-slate-900/95 border border-amber-400/70 text-[10px] font-mono-tech font-extrabold text-amber-200 shadow-lg">
                {activeHint}
              </div>
            )}
          </div>
        ) : (
          <div className="p-2.5 bg-[#060911]">
            <DynamicEq6BandRack
              storageKey={`htnprox_drive_dyneq6_${selectedWay}_v1`}
              bypassed={driveRack[selectedWay].mute}
              titleLabel={`DRIVE ${selectedWay.toUpperCase()} (${driveRack[selectedWay].label}) — 6-Band Dynamic EQ`}
            />
          </div>
        )}

        {/* Compact 3 Synced Way Control Cards BELOW Graph (never covering the curve!) */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-2.5 border-t border-slate-800/90 bg-[#080b14]">
          {(['sub', 'mid', 'high'] as DriveWayId[]).map((wayId, idx) => {
            const w = driveRack[wayId];
            const col = WAY_COLORS[wayId];
            const isSel = selectedWay === wayId;
            return (
              <div
                key={wayId}
                onClick={() => setSelectedWay(wayId)}
                className={`rounded-xl border p-2 flex flex-col gap-1.5 cursor-pointer transition ${
                  isSel ? `${col.border} bg-slate-900/95` : 'border-slate-800 bg-[#0c101b] hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className={`text-xs font-extrabold ${col.text}`}>
                    DRV{idx + 1} {w.label}
                  </span>
                  <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateDriveRack((prev) => ({
                          ...prev,
                          [wayId]: { ...prev[wayId], polarity: !prev[wayId].polarity },
                        }))
                      }
                      className={`px-1.5 py-0.5 rounded border text-[8.5px] font-mono-tech font-bold cursor-pointer ${
                        w.polarity
                          ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                          : 'bg-slate-950 border-slate-700 text-slate-300'
                      }`}
                    >
                      {w.polarity ? 'Ø180°' : 'Ø0°'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateDriveRack((prev) => ({
                          ...prev,
                          [wayId]: { ...prev[wayId], mute: !prev[wayId].mute },
                        }))
                      }
                      className={`px-1.5 py-0.5 rounded border text-[8.5px] font-extrabold cursor-pointer ${
                        w.mute
                          ? 'bg-rose-600 border-rose-400 text-white'
                          : 'bg-slate-950 border-slate-700 text-slate-400 hover:text-white'
                      }`}
                    >
                      {w.mute ? 'MUTED' : 'ON'}
                    </button>
                    <span className="text-[9px] font-mono-tech font-bold text-slate-100 min-w-[38px] text-right">
                      {faderToDbLabel(w.faderPct)}dB
                    </span>
                  </div>
                </div>

                {/* Inline compact Delay slider + Output target */}
                <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                  <span className="text-[8px] font-mono-tech text-slate-400 whitespace-nowrap">
                    DLY {(w.delayMs ?? 0).toFixed(1)}ms
                  </span>
                  <input
                    type="range"
                    aria-label={`Delay ${w.label}`}
                    min={0}
                    max={20}
                    step={0.1}
                    value={w.delayMs ?? 0}
                    onChange={(e) =>
                      onUpdateDriveRack((prev) => ({
                        ...prev,
                        [wayId]: { ...prev[wayId], delayMs: Number(e.target.value) },
                      }))
                    }
                    className={`flex-1 h-1.5 cursor-pointer ${col.accent}`}
                  />
                </div>

                <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                  <span className="text-[8px] font-bold text-slate-400 whitespace-nowrap">
                    {fmtHzPill(w.hpfHz ?? 35)}–{fmtHzPill(w.lpfHz ?? 18000)} →
                  </span>
                  <select
                    aria-label={`Chọn đầu ra cho ${w.label}`}
                    value={w.routeTarget ?? 'MAIN'}
                    onChange={(e) =>
                      onUpdateDriveRack((prev) => ({
                        ...prev,
                        [wayId]: { ...prev[wayId], routeTarget: e.target.value as DriveRouteTarget },
                      }))
                    }
                    className="flex-1 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[9px] font-mono-tech font-bold text-emerald-300"
                  >
                    {ROUTE_TARGETS.map((rt) => (
                      <option key={rt.id} value={rt.id}>
                        {rt.label}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label={`Chọn cặp cổng vật lý cho ${w.label}`}
                    value={w.outputPair ?? 'DEFAULT'}
                    onChange={(e) =>
                      onUpdateDriveRack((prev) => ({
                        ...prev,
                        [wayId]: { ...prev[wayId], outputPair: e.target.value as DriveHardwareOutPair },
                      }))
                    }
                    className="bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-[8.5px] font-mono-tech font-bold text-sky-300"
                    title="Tách cổng vật lý thật bằng ChannelMerger khi soundcard có 4–8 ngõ ra"
                  >
                    {HW_OUT_PAIRS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
                {(() => {
                  const st = audioEngine.getDriveRoutingStatus(driveRack).ways[wayId];
                  return (
                    <div className="flex items-center justify-between text-[8px] font-mono-tech px-0.5">
                      <span
                        className={
                          st.isDiscrete
                            ? 'text-emerald-300 font-bold'
                            : st.isFallback
                              ? 'text-amber-300'
                              : 'text-slate-500'
                        }
                      >
                        {st.isDiscrete
                          ? `● TÁCH RIÊNG → ${st.activePairLabel}`
                          : st.isFallback
                            ? `⚠ Soundcard ${audioEngine.getMaxOutputChannels()}CH — gộp về ${st.activePairLabel}`
                            : `→ Xuất stereo ${st.activePairLabel}`}
                      </span>
                    </div>
                  );
                })()}
              </div>
            );
          })}
        </div>

        {/* Built-in Speaker Test Signal Generator (Pink / White / Sine / Sweep) */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-t border-slate-800/90 bg-[#050810]">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[9px] font-extrabold tracking-wider text-slate-400 mr-1">
              THỬ LOA:
            </span>
            {([
              ['pink', 'PINK NOISE'],
              ['white', 'WHITE'],
              ['sine', 'SINE'],
              ['sweep', 'SWEEP'],
            ] as const).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => toggleTestGen(m)}
                className={`px-2 py-1 rounded border text-[9px] font-extrabold cursor-pointer transition ${
                  genMode === m
                    ? 'bg-amber-500 border-amber-300 text-black shadow-[0_0_12px_rgba(245,158,11,0.45)]'
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                }`}
              >
                {genMode === m ? `● ${label}` : label}
              </button>
            ))}
            {genMode !== 'off' && (
              <button
                type="button"
                onClick={() => {
                  audioEngine.stopTestSignal();
                  setGenMode('off');
                }}
                className="px-2 py-1 rounded border border-rose-400 bg-rose-600 text-white text-[9px] font-extrabold cursor-pointer"
              >
                TẮT
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <select
              aria-label="Chọn loa phát tín hiệu thử"
              value={genTarget}
              onChange={(e) => {
                const next = e.target.value as 'MAIN' | 'SUB' | 'MID' | 'HIGH';
                setGenTarget(next);
                if (genMode !== 'off') {
                  audioEngine.startTestSignal(genMode, genFreq, genLevelDb, next);
                }
              }}
              className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[9px] font-mono-tech font-bold text-emerald-300"
            >
              <option value="MAIN">→ MAIN ALL</option>
              <option value="SUB">→ CHỈ SUB</option>
              <option value="MID">→ CHỈ MID</option>
              <option value="HIGH">→ CHỈ HIGH</option>
            </select>

            {genMode === 'sine' && (
              <label className="flex items-center gap-1 text-[9px] font-mono-tech text-sky-300">
                <span>{genFreq >= 1000 ? `${(genFreq / 1000).toFixed(1)}kHz` : `${genFreq}Hz`}</span>
                <input
                  type="range"
                  min={40}
                  max={12000}
                  step={10}
                  value={genFreq}
                  onChange={(e) => {
                    const f = Number(e.target.value);
                    setGenFreq(f);
                    audioEngine.updateTestSignalParams(f, genLevelDb);
                  }}
                  className="w-20 h-1.5 accent-sky-400 cursor-pointer"
                />
              </label>
            )}

            <label className="flex items-center gap-1 text-[9px] font-mono-tech text-amber-300">
              <span>{genLevelDb}dB</span>
              <input
                type="range"
                min={-48}
                max={-3}
                step={1}
                value={genLevelDb}
                onChange={(e) => {
                  const db = Number(e.target.value);
                  setGenLevelDb(db);
                  audioEngine.updateTestSignalParams(genFreq, db);
                }}
                className="w-20 h-1.5 accent-amber-400 cursor-pointer"
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
};
