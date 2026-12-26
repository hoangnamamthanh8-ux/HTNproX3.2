import React, { useEffect, useRef, useState } from 'react';
import { audioEngine } from '../../audio/audioEngine';
import { MixerChannel } from '../../types/mixer';
import { computeLogRtaSpectrum } from '../../utils/dspMath';
import { MeterTickPayload } from './MetersHomeView';

export interface CompGateTransferViewProps {
  channels: MixerChannel[];
  selectedChannel: MixerChannel;
  compact?: boolean;
  onSelectChannel?: (chId: number) => void;
  onUpdateChannel?: (chId: number, patch: Partial<MixerChannel>) => void;
  onOpenLegacyGeq?: () => void;
  registerTick: (cb: ((info: MeterTickPayload) => void) | null) => void;
}

const DB_MIN = -60;
const DB_MAX = 0;

function clampDb(v: number, min = DB_MIN, max = DB_MAX): number {
  return Math.max(min, Math.min(max, v));
}

function pctToDb(pct: number): number {
  if (pct <= 0.5) return -60;
  return clampDb(20 * Math.log10(Math.min(1, pct / 100)), -60, 0);
}

/**
 * Evaluate Gate + Compressor + Limiter transfer curve output in dBFS for a given input dBFS.
 */
function evalTransferDb(
  inDb: number,
  params: {
    gateOn: boolean;
    gateThr: number;
    compOn: boolean;
    compThr: number;
    compRatio: number;
    compKnee: number;
    makeupDb: number;
    limOn: boolean;
    limThr: number;
    ceilingDb: number;
  },
): { outDb: number; gateGr: number; compGr: number; limGr: number } {
  let y = inDb;
  let gateGr = 0;
  let compGr = 0;
  let limGr = 0;

  // Gate (downward expander below threshold)
  if (params.gateOn && inDb < params.gateThr) {
    const under = params.gateThr - inDb;
    const expDrop = under * 1.45;
    gateGr = -Math.min(36, expDrop);
    y += gateGr;
  }

  // Compressor with soft knee
  if (params.compOn) {
    const knee = params.compKnee;
    const over = y - params.compThr;
    if (over > -knee / 2) {
      const slope = 1 - 1 / Math.max(1, params.compRatio);
      if (over < knee / 2) {
        const x = over + knee / 2;
        compGr = -((slope * x * x) / (2 * knee));
      } else {
        compGr = -(slope * over);
      }
      y += compGr;
    }
  }

  // Makeup gain
  y += params.makeupDb;

  // Limiter & hard ceiling clamp
  if (params.limOn) {
    if (y > params.limThr) {
      const overLim = y - params.limThr;
      const softLimit = params.limThr + overLim * 0.12;
      limGr = softLimit - y;
      y = softLimit;
    }
    if (y > params.ceilingDb) {
      limGr += params.ceilingDb - y;
      y = params.ceilingDb;
    }
  }

  return {
    outDb: clampDb(y, -72, 0),
    gateGr,
    compGr,
    limGr,
  };
}

export const CompGateTransferView: React.FC<CompGateTransferViewProps> = ({
  channels,
  selectedChannel: ch,
  compact = false,
  onSelectChannel,
  onUpdateChannel,
  onOpenLegacyGeq,
  registerTick,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const inBarRef = useRef<HTMLDivElement | null>(null);
  const outBarRef = useRef<HTMLDivElement | null>(null);
  const inPeakLineRef = useRef<HTMLDivElement | null>(null);
  const outPeakLineRef = useRef<HTMLDivElement | null>(null);
  const inDbTextRef = useRef<HTMLSpanElement | null>(null);
  const outDbTextRef = useRef<HTMLSpanElement | null>(null);
  const grGateRef = useRef<HTMLSpanElement | null>(null);
  const grCompRef = useRef<HTMLSpanElement | null>(null);
  const grLimRef = useRef<HTMLSpanElement | null>(null);
  const gateBadgeRef = useRef<HTMLDivElement | null>(null);
  const gateDotRef = useRef<HTMLSpanElement | null>(null);
  const gateTxtRef = useRef<HTMLSpanElement | null>(null);

  const dragTargetRef = useRef<'gate' | 'comp' | 'lim' | 'ceiling' | null>(null);
  const rtaSmoothRef = useRef<number[]>(new Array(44).fill(0.08));
  const rtaBufRef = useRef<number[]>(new Array(44).fill(0));
  const liveInDbRef = useRef<number>(-33.1);
  const liveInPeakRef = useRef<number>(-14.0);
  const liveOutPeakRef = useRef<number>(-12.0);
  const chRef = useRef<MixerChannel>(ch);
  chRef.current = ch;

  const [dragHint, setDragHint] = useState<string | null>(null);

  const gateThr = clampDb(ch.gateThr ?? -38, -60, -6);
  const compThr = clampDb(ch.compThr ?? -18, -48, -2);
  const compPct = Math.max(0, Math.min(100, ch.heater?.compPct ?? 45));
  const compRatio = Number((1.5 + (compPct / 100) * 8.5).toFixed(1));
  const limOn = Boolean(ch.heater?.limiter || ch.heater?.stages?.clipper);
  const limThr = clampDb(ch.heater?.clipThr ?? -3, -24, 0);
  const ceilingDb = clampDb(ch.heater?.clipThr !== undefined ? Math.min(-0.2, Math.max(-6, ch.heater.clipThr + 2.2)) : -0.8, -12, -0.1);
  const makeupDb = Math.max(-6, Math.min(12, ch.heater?.compOut ?? 0));

  const selectableChannels = channels.filter(
    (c) => c.kind === 'input' || c.kind === 'fx' || c.kind === 'grp' || c.kind === 'aux' || c.isMaster,
  );

  const updateHeater = (patch: Partial<MixerChannel['heater']>) => {
    onUpdateChannel?.(ch.id, {
      heater: {
        ...ch.heater,
        ...patch,
      },
    });
  };

  const drawCanvas = (inputDb: number) => {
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
    const chH = rect.height;
    const padL = 32;
    const padR = 12;
    const padT = 18;
    const padB = 22;
    const pw = Math.max(10, cw - padL - padR);
    const ph = Math.max(10, chH - padT - padB);

    const dbToX = (db: number) => padL + ((clampDb(db) - DB_MIN) / (DB_MAX - DB_MIN)) * pw;
    const dbToY = (db: number) => padT + ((DB_MAX - clampDb(db)) / (DB_MAX - DB_MIN)) * ph;

    const cur = chRef.current;
    const pGateThr = clampDb(cur.gateThr ?? -38, -60, -6);
    const pCompThr = clampDb(cur.compThr ?? -18, -48, -2);
    const pCompPct = Math.max(0, Math.min(100, cur.heater?.compPct ?? 45));
    const pCompRatio = 1.5 + (pCompPct / 100) * 8.5;
    const pLimOn = Boolean(cur.heater?.limiter || cur.heater?.stages?.clipper);
    const pLimThr = clampDb(cur.heater?.clipThr ?? -3, -24, 0);
    const pCeiling = clampDb(cur.heater?.clipThr !== undefined ? Math.min(-0.2, Math.max(-6, cur.heater.clipThr + 2.2)) : -0.8, -12, -0.1);
    const pMakeup = Math.max(-6, Math.min(12, cur.heater?.compOut ?? 0));

    const evalParams = {
      gateOn: cur.gateOn,
      gateThr: pGateThr,
      compOn: cur.compOn,
      compThr: pCompThr,
      compRatio: pCompRatio,
      compKnee: 8,
      makeupDb: pMakeup,
      limOn: pLimOn,
      limThr: pLimThr,
      ceilingDb: pCeiling,
    };

    // Deep obsidian-plum radial background matching Image 2
    ctx.clearRect(0, 0, cw, chH);
    const bgGrad = ctx.createRadialGradient(cw * 0.25, chH * 0.25, 10, cw * 0.5, chH * 0.5, cw * 0.85);
    bgGrad.addColorStop(0, '#1e1319');
    bgGrad.addColorStop(0.45, '#101018');
    bgGrad.addColorStop(1, '#08090e');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, cw, chH);

    // Grid lines (-60, -48, -36, -24, -12, 0)
    const ticks = [-60, -48, -36, -24, -12, 0];
    ctx.lineWidth = 1;
    ctx.font = 'bold 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ticks.forEach((db) => {
      const y = dbToY(db);
      const x = dbToX(db);
      ctx.strokeStyle = db === 0 ? 'rgba(148,163,184,0.22)' : 'rgba(148,163,184,0.1)';
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + pw, y);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + ph);
      ctx.stroke();

      ctx.fillStyle = 'rgba(148,163,184,0.72)';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(db), padL - 6, y);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(db === 0 ? 'dB → 0' : String(db), x, padT + ph + 6);
    });

    // Real-time RTA spectrum bars underneath transfer curve
    const bars = rtaSmoothRef.current;
    const barCount = bars.length;
    const slotW = pw / barCount;
    const barW = Math.max(2, slotW * 0.56);
    for (let i = 0; i < barCount; i++) {
      const val = Math.max(0.04, Math.min(0.92, bars[i] ?? 0.08));
      const bh = val * ph * 0.62;
      const bx = padL + i * slotW + (slotW - barW) * 0.5;
      const by = padT + ph - bh;
      const t = i / Math.max(1, barCount - 1);
      const r = Math.round(139 * (1 - t) + 34 * t);
      const g = Math.round(92 * (1 - t) + 184 * t);
      const b = Math.round(246 * (1 - t) + 195 * t);
      ctx.fillStyle = `rgba(${r},${g},${b},0.34)`;
      ctx.fillRect(bx, by, barW, bh);
    }

    // Diagonal dashed 1:1 unity reference line
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(148,163,184,0.3)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(dbToX(-60), dbToY(-60));
    ctx.lineTo(dbToX(0), dbToY(0));
    ctx.stroke();
    ctx.restore();

    // Subtle tinted area between curve and unity line
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(dbToX(-60), dbToY(-60));
    for (let d = -60; d <= 0; d += 1) {
      const res = evalTransferDb(d, evalParams);
      ctx.lineTo(dbToX(d), dbToY(res.outDb));
    }
    for (let d = 0; d >= -60; d -= 2) {
      ctx.lineTo(dbToX(d), dbToY(d));
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(167,139,250,0.12)';
    ctx.fill();
    ctx.restore();

    // Horizontal orange CEILING line
    const ceilY = dbToY(pCeiling);
    ctx.save();
    ctx.strokeStyle = '#f97316';
    ctx.lineWidth = 2.4;
    ctx.shadowColor = 'rgba(249,115,22,0.55)';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(padL, ceilY);
    ctx.lineTo(padL + pw, ceilY);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.font = 'bold 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = '#fb923c';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`CEILING ${pCeiling.toFixed(1)}`, padL + 4, ceilY - 4);
    ctx.restore();

    // Vertical dashed threshold lines: GATE (cyan), COMP (purple), LIMIT (orange)
    const drawVLine = (dbVal: number, color: string, label: string, alignRight?: boolean, yOffset = 10) => {
      const x = dbToX(dbVal);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + ph);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = 'bold 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillStyle = color;
      ctx.textAlign = alignRight ? 'right' : 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(label, alignRight ? x - 4 : x + 5, padT + yOffset);
      ctx.restore();
    };

    drawVLine(pGateThr, '#22d3ee', `GATE ${Math.round(pGateThr)}`, false, 10);
    drawVLine(pCompThr, '#a78bfa', `COMP ${Math.round(pCompThr)}`, false, 34);
    drawVLine(pLimThr, '#fb923c', `LIMIT ${Math.round(pLimThr)}`, true, 52);

    // Main multi-stop glowing transfer curve
    const curveGrad = ctx.createLinearGradient(padL, padT + ph, padL + pw, padT);
    curveGrad.addColorStop(0, '#38bdf8');
    curveGrad.addColorStop(0.32, '#60a5fa');
    curveGrad.addColorStop(0.55, '#a78bfa');
    curveGrad.addColorStop(0.84, '#e879f9');
    curveGrad.addColorStop(1, '#fb923c');

    ctx.save();
    ctx.strokeStyle = curveGrad;
    ctx.lineWidth = 3.2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(139,92,246,0.6)';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    let started = false;
    for (let d = -60; d <= 0; d += 0.5) {
      const res = evalTransferDb(d, evalParams);
      const px = dbToX(d);
      const py = dbToY(res.outDb);
      if (!started) {
        ctx.moveTo(px, py);
        started = true;
      } else {
        ctx.lineTo(px, py);
      }
    }
    ctx.stroke();
    ctx.restore();

    // Live white operating point + crosshairs
    const opRes = evalTransferDb(inputDb, evalParams);
    const ox = dbToX(inputDb);
    const oy = dbToY(opRes.outDb);

    ctx.save();
    ctx.strokeStyle = 'rgba(226,232,240,0.42)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(padL, oy);
    ctx.lineTo(ox, oy);
    ctx.moveTo(ox, oy);
    ctx.lineTo(ox, padT + ph);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(255,255,255,0.95)';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(ox, oy, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // Subscribe to live meter tick for meters, GR readouts, RTA bars, and glowing operating point
  useEffect(() => {
    let lastRenderMs = 0;

    registerTick((info) => {
      const nowMs = performance.now();
      if (nowMs - lastRenderMs < 33) return;
      lastRenderMs = nowMs;

      const cur = chRef.current;
      const rawPct = info.chLevels.get(cur.id) ?? info.selectedInPct ?? 0;
      const inDb = pctToDb(rawPct);
      // Smooth ballistics so meter & dot feel authentic
      liveInDbRef.current = liveInDbRef.current * 0.65 + inDb * 0.35;
      const sInDb = liveInDbRef.current;

      const pGateThr = clampDb(cur.gateThr ?? -38, -60, -6);
      const pCompThr = clampDb(cur.compThr ?? -18, -48, -2);
      const pCompPct = Math.max(0, Math.min(100, cur.heater?.compPct ?? 45));
      const pCompRatio = 1.5 + (pCompPct / 100) * 8.5;
      const pLimOn = Boolean(cur.heater?.limiter || cur.heater?.stages?.clipper);
      const pLimThr = clampDb(cur.heater?.clipThr ?? -3, -24, 0);
      const pCeiling = clampDb(cur.heater?.clipThr !== undefined ? Math.min(-0.2, Math.max(-6, cur.heater.clipThr + 2.2)) : -0.8, -12, -0.1);
      const pMakeup = Math.max(-6, Math.min(12, cur.heater?.compOut ?? 0));

      const op = evalTransferDb(sInDb, {
        gateOn: cur.gateOn,
        gateThr: pGateThr,
        compOn: cur.compOn,
        compThr: pCompThr,
        compRatio: pCompRatio,
        compKnee: 8,
        makeupDb: pMakeup,
        limOn: pLimOn,
        limThr: pLimThr,
        ceilingDb: pCeiling,
      });

      const outDb = op.outDb;
      liveInPeakRef.current = Math.max(sInDb, liveInPeakRef.current - 0.14);
      liveOutPeakRef.current = Math.max(outDb, liveOutPeakRef.current - 0.14);

      const dbToMeterPct = (db: number) => Math.max(0, Math.min(100, ((db + 60) / 60) * 100));

      if (inBarRef.current) inBarRef.current.style.height = `${dbToMeterPct(sInDb).toFixed(1)}%`;
      if (outBarRef.current) outBarRef.current.style.height = `${dbToMeterPct(outDb).toFixed(1)}%`;
      if (inPeakLineRef.current) inPeakLineRef.current.style.bottom = `${dbToMeterPct(liveInPeakRef.current).toFixed(1)}%`;
      if (outPeakLineRef.current) outPeakLineRef.current.style.bottom = `${dbToMeterPct(liveOutPeakRef.current).toFixed(1)}%`;
      if (inDbTextRef.current) inDbTextRef.current.textContent = sInDb.toFixed(1);
      if (outDbTextRef.current) outDbTextRef.current.textContent = outDb.toFixed(1);

      if (grGateRef.current) grGateRef.current.textContent = op.gateGr.toFixed(1);
      if (grCompRef.current) grCompRef.current.textContent = op.compGr.toFixed(1);
      if (grLimRef.current) grLimRef.current.textContent = op.limGr.toFixed(1);

      const isGateOpen = !cur.gateOn || sInDb >= pGateThr - 1.5;
      if (gateBadgeRef.current && gateDotRef.current && gateTxtRef.current) {
        if (isGateOpen) {
          gateBadgeRef.current.style.background = 'rgba(16,185,129,0.16)';
          gateBadgeRef.current.style.borderColor = 'rgba(16,185,129,0.45)';
          gateDotRef.current.style.background = '#22c55e';
          gateTxtRef.current.style.color = '#4ade80';
          gateTxtRef.current.textContent = 'GATE OPEN';
        } else {
          gateBadgeRef.current.style.background = 'rgba(245,158,11,0.14)';
          gateBadgeRef.current.style.borderColor = 'rgba(245,158,11,0.4)';
          gateDotRef.current.style.background = '#f59e0b';
          gateTxtRef.current.style.color = '#fbbf24';
          gateTxtRef.current.textContent = 'GATE CLOSED';
        }
      }

      // Live FFT spectrum into RTA bars
      const analyser = audioEngine.masterAnalyser;
      const floatBuf = audioEngine.masterFloatFft;
      const buf = rtaBufRef.current;
      const sm = rtaSmoothRef.current;
      if (analyser && audioEngine.isAudioRunning) {
        analyser.getFloatFrequencyData(floatBuf);
        const live = computeLogRtaSpectrum(
          floatBuf,
          audioEngine.sampleRate,
          analyser.fftSize,
          44,
          20,
          20000,
          -90,
          0,
          buf,
        );
        for (let i = 0; i < 44; i++) {
          const target = Math.max(0.06, live[i] ?? 0.06);
          sm[i] = target > sm[i] ? sm[i] * 0.4 + target * 0.6 : sm[i] * 0.86 + target * 0.14;
        }
      } else {
        // Gentle idle contour proportional to live meter
        const baseEnergy = Math.max(0.06, dbToMeterPct(sInDb) / 160);
        for (let i = 0; i < 44; i++) {
          const wave = 0.45 + 0.55 * Math.sin(nowMs * 0.004 + i * 0.55);
          const tilt = 1 - (i / 44) * 0.45;
          const target = Math.max(0.06, baseEnergy * wave * tilt);
          sm[i] = sm[i] * 0.82 + target * 0.18;
        }
      }

      drawCanvas(sInDb);
    });

    return () => registerTick(null);
  }, [registerTick]);

  // Redraw immediately when parameters change
  useEffect(() => {
    drawCanvas(liveInDbRef.current);
  }, [ch.gateOn, ch.gateThr, ch.compOn, ch.compThr, ch.heater?.compPct, ch.heater?.limiter, ch.heater?.clipThr, ch.heater?.compOut, ch.id]);

  // Pointer drag for threshold lines on the canvas
  const handlePointer = (e: React.PointerEvent<HTMLCanvasElement>, phase: 'down' | 'move' | 'up') => {
    const cvs = canvasRef.current;
    if (!cvs || !onUpdateChannel) return;
    if (phase === 'up') {
      dragTargetRef.current = null;
      setDragHint(null);
      return;
    }
    const rect = cvs.getBoundingClientRect();
    const padL = 32;
    const padR = 12;
    const padT = 18;
    const padB = 22;
    const pw = Math.max(10, rect.width - padL - padR);
    const ph = Math.max(10, rect.height - padT - padB);
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const xDb = clampDb(DB_MIN + ((x - padL) / pw) * (DB_MAX - DB_MIN), -60, 0);
    const yDb = clampDb(DB_MAX - ((y - padT) / ph) * (DB_MAX - DB_MIN), -12, -0.2);

    if (phase === 'down') {
      const distGate = Math.abs(xDb - gateThr);
      const distComp = Math.abs(xDb - compThr);
      const distLim = Math.abs(xDb - limThr);
      const distCeil = Math.abs(yDb - ceilingDb);
      if (distCeil < 3.5) dragTargetRef.current = 'ceiling';
      else if (distGate <= distComp && distGate <= distLim && distGate < 6) dragTargetRef.current = 'gate';
      else if (distComp <= distLim && distComp < 6) dragTargetRef.current = 'comp';
      else if (distLim < 6) dragTargetRef.current = 'lim';
      else dragTargetRef.current = null;

      if (dragTargetRef.current) {
        (e.target as HTMLCanvasElement).setPointerCapture?.(e.pointerId);
      }
      return;
    }

    const target = dragTargetRef.current;
    if (!target) return;
    if (target === 'gate') {
      const v = Math.round(clampDb(xDb, -60, -6));
      onUpdateChannel(ch.id, { gateOn: true, gateThr: v });
      setDragHint(`GATE ${v} dB`);
    } else if (target === 'comp') {
      const v = Math.round(clampDb(xDb, -48, -2));
      onUpdateChannel(ch.id, { compOn: true, compThr: v });
      setDragHint(`COMP ${v} dB`);
    } else if (target === 'lim' || target === 'ceiling') {
      const v = Number(clampDb(target === 'lim' ? xDb : yDb - 2.2, -24, -0.5).toFixed(1));
      updateHeater({ limiter: true, clipThr: v });
      setDragHint(target === 'lim' ? `LIMIT ${v} dB` : `CEILING ${(v + 2.2).toFixed(1)} dB`);
    }
  };

  return (
    <div
      className={`flex-1 min-h-0 flex flex-col bg-[#0a0c12] rounded-lg border border-[#232836] overflow-hidden ${
        compact ? 'gap-1 p-1' : 'gap-1.5 p-2'
      }`}
    >
      {/* Main Image-2 Hero Layout: INPUT Meter | Transfer Curve + RTA | OUTPUT Meter */}
      <div className={`flex-1 min-h-0 flex items-stretch ${compact ? 'gap-1.5' : 'gap-2.5'}`}>
        {/* LEFT: INPUT Vertical dBFS Meter */}
        <div className={`${compact ? 'w-[30px]' : 'w-[46px]'} shrink-0 flex flex-col items-center gap-0.5`}>
          <span className={`${compact ? 'text-[5.5px]' : 'text-[7.5px]'} font-extrabold tracking-[0.12em] text-slate-400`}>INPUT</span>
          <div className={`relative flex-1 ${compact ? 'w-4' : 'w-7'} rounded-md bg-[#06070a] border border-slate-700/80 overflow-hidden shadow-inner`}>
            <div
              ref={inBarRef}
              className="absolute left-0 right-0 bottom-0 transition-[height] duration-75"
              style={{
                height: '45%',
                background: 'linear-gradient(to top, #16a34a 0%, #22c55e 38%, #eab308 62%, #f97316 82%, #ef4444 100%)',
              }}
            />
            {/* Tick divider at -24 dB */}
            <div className="absolute left-0 right-0 bottom-[60%] h-[1px] bg-black/55" />
            {/* White peak hold bar */}
            <div
              ref={inPeakLineRef}
              className="absolute left-0.5 right-0.5 h-[2px] bg-white shadow-[0_0_6px_rgba(255,255,255,0.9)]"
              style={{ bottom: '78%' }}
            />
          </div>
          <div className="flex flex-col items-center leading-tight">
            <span
              ref={inDbTextRef}
              className={`${compact ? 'text-[7.5px]' : 'text-[10.5px]'} font-mono-tech font-extrabold text-amber-300 tabular-nums`}
            >
              -33.1
            </span>
            <span className={`${compact ? 'text-[5px]' : 'text-[6.5px]'} font-mono-tech text-slate-500`}>dBFS</span>
          </div>
        </div>

        {/* CENTER: Header + Transfer Curve Canvas */}
        <div className={`flex-1 min-w-0 min-h-0 flex flex-col ${compact ? 'gap-0.5' : 'gap-1'}`}>
          <div className="flex flex-wrap items-center justify-between gap-1 shrink-0">
            <div className={`flex items-center min-w-0 ${compact ? 'gap-1' : 'gap-2'}`}>
              <div className={`flex items-end gap-[1.5px] shrink-0 ${compact ? 'h-3' : 'h-4'}`} aria-hidden="true">
                <span className="w-[2px] h-1.5 rounded bg-purple-400" />
                <span className={`w-[2px] rounded bg-indigo-400 ${compact ? 'h-3' : 'h-4'}`} />
                <span className="w-[2px] h-2 rounded bg-sky-400" />
                <span className={`w-[2px] rounded bg-cyan-400 ${compact ? 'h-2.5' : 'h-3.5'}`} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className={`${compact ? 'text-[7.5px]' : 'text-[11px]'} font-extrabold tracking-[0.06em] text-slate-100 whitespace-nowrap`}>
                    TRANSFER CURVE + RTA
                  </span>
                  {!compact && onSelectChannel && (
                    <select
                      aria-label="Chọn kênh Comp/Gate"
                      value={ch.id}
                      onChange={(e) => onSelectChannel(Number(e.target.value))}
                      className="bg-[#121622] border border-slate-700 rounded px-1.5 py-0.5 text-[7px] font-mono-tech font-bold text-amber-300"
                    >
                      {selectableChannels.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code} · {c.name}
                        </option>
                      ))}
                    </select>
                  )}
                  {dragHint && (
                    <span className="px-1 py-0.5 rounded bg-sky-500/20 border border-sky-400/50 text-[6px] font-mono-tech font-bold text-sky-200">
                      {dragHint}
                    </span>
                  )}
                </div>
                <div className={`${compact ? 'text-[6.2px]' : 'text-[8px]'} font-mono-tech text-slate-400 tabular-nums leading-tight`}>
                  GR Gate <span ref={grGateRef} className="font-bold text-cyan-300">-0.0</span>
                  {' · '}Comp <span ref={grCompRef} className="font-bold text-purple-300">-0.0</span>
                  {' · '}Lim <span ref={grLimRef} className="font-bold text-amber-300">0.0</span> dB
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <div
                ref={gateBadgeRef}
                className={`flex items-center gap-1 rounded-full border font-extrabold tracking-wide ${
                  compact ? 'px-1.5 py-[1px] text-[5.8px]' : 'px-2.5 py-0.5 text-[7.5px]'
                }`}
                style={{
                  background: 'rgba(16,185,129,0.16)',
                  borderColor: 'rgba(16,185,129,0.45)',
                }}
              >
                <span ref={gateDotRef} className={`${compact ? 'w-1.5 h-1.5' : 'w-2 h-2'} rounded-full bg-emerald-400`} />
                <span ref={gateTxtRef} className="text-emerald-300">GATE OPEN</span>
              </div>
              {onOpenLegacyGeq && (
                <button
                  type="button"
                  onClick={onOpenLegacyGeq}
                  className="hw-btn px-2 py-0.5 rounded text-[7px] font-extrabold text-slate-300 hover:text-sky-200"
                >
                  GEQ 31 / ROOM
                </button>
              )}
            </div>
          </div>

          {/* Canvas */}
          <div className={`flex-1 relative rounded-lg overflow-hidden border border-slate-700/70 bg-[#08090e] ${compact ? 'min-h-[70px]' : 'min-h-[150px]'}`}>
            <canvas
              ref={canvasRef}
              onPointerDown={(e) => handlePointer(e, 'down')}
              onPointerMove={(e) => handlePointer(e, 'move')}
              onPointerUp={(e) => handlePointer(e, 'up')}
              onPointerCancel={(e) => handlePointer(e, 'up')}
              className="w-full h-full block cursor-crosshair touch-none"
            />
          </div>
        </div>

        {/* RIGHT: OUTPUT Vertical dBFS Meter */}
        <div className={`${compact ? 'w-[30px]' : 'w-[46px]'} shrink-0 flex flex-col items-center gap-0.5`}>
          <span className={`${compact ? 'text-[5.5px]' : 'text-[7.5px]'} font-extrabold tracking-[0.12em] text-slate-400`}>OUTPUT</span>
          <div className={`relative flex-1 ${compact ? 'w-4' : 'w-7'} rounded-md bg-[#06070a] border border-slate-700/80 overflow-hidden shadow-inner`}>
            <div
              ref={outBarRef}
              className="absolute left-0 right-0 bottom-0 transition-[height] duration-75"
              style={{
                height: '50%',
                background: 'linear-gradient(to top, #16a34a 0%, #22c55e 38%, #eab308 62%, #f97316 82%, #ef4444 100%)',
              }}
            />
            <div className="absolute left-0 right-0 bottom-[60%] h-[1px] bg-black/55" />
            <div
              ref={outPeakLineRef}
              className="absolute left-0.5 right-0.5 h-[2px] bg-white shadow-[0_0_6px_rgba(255,255,255,0.9)]"
              style={{ bottom: '84%' }}
            />
          </div>
          <div className="flex flex-col items-center leading-tight">
            <span
              ref={outDbTextRef}
              className={`${compact ? 'text-[7.5px]' : 'text-[10.5px]'} font-mono-tech font-extrabold text-orange-300 tabular-nums`}
            >
              -30.0
            </span>
            <span className={`${compact ? 'text-[5px]' : 'text-[6.5px]'} font-mono-tech text-slate-500`}>dBFS</span>
          </div>
        </div>
      </div>

      {/* Compact Real-Time Gate / Compressor / Limiter Controls */}
      <div className={`grid shrink-0 ${compact ? 'grid-cols-3 gap-1' : 'grid-cols-1 sm:grid-cols-3 gap-1.5'}`}>
        {/* GATE Card */}
        <div className={`rounded bg-[#10131c] border border-cyan-500/30 flex flex-col ${compact ? 'px-1.5 py-0.5 gap-0.5' : 'px-2 py-1.5 gap-1'}`}>
          <div className="flex items-center justify-between">
            <span className={`${compact ? 'text-[6.5px]' : 'text-[8px]'} font-extrabold text-cyan-300 tracking-wide`}>GATE</span>
            <button
              type="button"
              onClick={() => onUpdateChannel?.(ch.id, { gateOn: !ch.gateOn })}
              className={`${compact ? 'px-1 py-0 text-[5.5px]' : 'px-2 py-0.5 text-[6.5px]'} rounded font-extrabold border ${
                ch.gateOn
                  ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                  : 'bg-slate-900 border-slate-700 text-slate-400'
              }`}
            >
              {ch.gateOn ? 'ON' : 'BYP'}
            </button>
          </div>
          <div className={`flex items-center gap-1 ${compact ? 'text-[5.8px]' : 'text-[7px]'} font-mono-tech text-slate-300`}>
            <span className={`${compact ? 'w-5' : 'w-7'} text-cyan-200`}>THR</span>
            <input
              type="range"
              min={-60}
              max={-6}
              step={1}
              value={gateThr}
              onChange={(e) => onUpdateChannel?.(ch.id, { gateOn: true, gateThr: Number(e.target.value) })}
              className="flex-1 min-w-0 h-1 accent-cyan-400 cursor-pointer"
            />
            <span className={`${compact ? 'w-6' : 'w-10'} text-right font-bold tabular-nums`}>{gateThr}</span>
          </div>
          {!compact && (
            <div className="flex items-center gap-2 text-[7px] font-mono-tech text-slate-300">
              <span className="w-7 text-cyan-200">HOLD</span>
              <input
                type="range"
                min={0}
                max={500}
                step={10}
                value={Math.round(ch.heater?.gateHold ?? 80)}
                onChange={(e) => updateHeater({ gateHold: Number(e.target.value) })}
                className="flex-1 h-1 accent-cyan-400 cursor-pointer"
              />
              <span className="w-10 text-right font-bold tabular-nums">{Math.round(ch.heater?.gateHold ?? 80)}ms</span>
            </div>
          )}
        </div>

        {/* COMPRESSOR Card */}
        <div className={`rounded bg-[#10131c] border border-purple-500/35 flex flex-col ${compact ? 'px-1.5 py-0.5 gap-0.5' : 'px-2 py-1.5 gap-1'}`}>
          <div className="flex items-center justify-between gap-1">
            <span className={`${compact ? 'text-[6.5px]' : 'text-[8px]'} font-extrabold text-purple-300 tracking-wide truncate`}>
              COMP {compRatio}:1
            </span>
            <div className="flex items-center gap-0.5">
              {!compact && (
                <select
                  aria-label="Kiểu Compressor"
                  value={ch.heater?.compModel ?? 'VCA Punch'}
                  onChange={(e) => updateHeater({ compModel: e.target.value as MixerChannel['heater']['compModel'] })}
                  className="bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-[6px] font-bold text-purple-200"
                >
                  <option value="VCA Punch">VCA</option>
                  <option value="Opto 2A">OPTO</option>
                  <option value="FET 76">FET</option>
                  <option value="Diode Bridge">DIODE</option>
                </select>
              )}
              <button
                type="button"
                onClick={() => onUpdateChannel?.(ch.id, { compOn: !ch.compOn })}
                className={`${compact ? 'px-1 py-0 text-[5.5px]' : 'px-2 py-0.5 text-[6.5px]'} rounded font-extrabold border ${
                  ch.compOn
                    ? 'bg-purple-500/25 border-purple-400 text-purple-200'
                    : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                {ch.compOn ? 'ON' : 'BYP'}
              </button>
            </div>
          </div>
          <div className={`flex items-center gap-1 ${compact ? 'text-[5.8px]' : 'text-[7px]'} font-mono-tech text-slate-300`}>
            <span className={`${compact ? 'w-5' : 'w-7'} text-purple-200`}>THR</span>
            <input
              type="range"
              min={-48}
              max={-2}
              step={1}
              value={compThr}
              onChange={(e) => onUpdateChannel?.(ch.id, { compOn: true, compThr: Number(e.target.value) })}
              className="flex-1 min-w-0 h-1 accent-purple-400 cursor-pointer"
            />
            <span className={`${compact ? 'w-6' : 'w-10'} text-right font-bold tabular-nums`}>{compThr}</span>
          </div>
          {!compact && (
            <div className="flex items-center gap-2 text-[7px] font-mono-tech text-slate-300">
              <span className="w-7 text-purple-200">AMT</span>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={compPct}
                onChange={(e) => updateHeater({ compPct: Number(e.target.value) })}
                className="flex-1 h-1 accent-purple-400 cursor-pointer"
              />
              <span className="w-10 text-right font-bold tabular-nums">{compPct}%</span>
            </div>
          )}
        </div>

        {/* LIMITER / CEILING Card */}
        <div className={`rounded bg-[#10131c] border border-orange-500/35 flex flex-col ${compact ? 'px-1.5 py-0.5 gap-0.5' : 'px-2 py-1.5 gap-1'}`}>
          <div className="flex items-center justify-between">
            <span className={`${compact ? 'text-[6.5px]' : 'text-[8px]'} font-extrabold text-orange-300 tracking-wide truncate`}>
              {compact ? `LIM ${ceilingDb.toFixed(1)}` : `LIMIT / CEIL ${ceilingDb.toFixed(1)}`}
            </span>
            <button
              type="button"
              onClick={() => updateHeater({ limiter: !limOn, stages: { ...ch.heater.stages, clipper: !limOn } })}
              className={`${compact ? 'px-1 py-0 text-[5.5px]' : 'px-2 py-0.5 text-[6.5px]'} rounded font-extrabold border ${
                limOn
                  ? 'bg-orange-500/25 border-orange-400 text-orange-200'
                  : 'bg-slate-900 border-slate-700 text-slate-400'
              }`}
            >
              {limOn ? 'ON' : 'BYP'}
            </button>
          </div>
          <div className={`flex items-center gap-1 ${compact ? 'text-[5.8px]' : 'text-[7px]'} font-mono-tech text-slate-300`}>
            <span className={`${compact ? 'w-5' : 'w-7'} text-orange-200`}>LIM</span>
            <input
              type="range"
              min={-24}
              max={0}
              step={0.5}
              value={limThr}
              onChange={(e) => updateHeater({ limiter: true, clipThr: Number(e.target.value) })}
              className="flex-1 min-w-0 h-1 accent-orange-400 cursor-pointer"
            />
            <span className={`${compact ? 'w-6' : 'w-10'} text-right font-bold tabular-nums`}>{limThr.toFixed(1)}</span>
          </div>
          {!compact && (
            <div className="flex items-center gap-2 text-[7px] font-mono-tech text-slate-300">
              <span className="w-7 text-orange-200">GAIN</span>
              <input
                type="range"
                min={-6}
                max={12}
                step={0.5}
                value={makeupDb}
                onChange={(e) => updateHeater({ compOut: Number(e.target.value) })}
                className="flex-1 h-1 accent-amber-400 cursor-pointer"
              />
              <span className="w-10 text-right font-bold tabular-nums">
                {makeupDb >= 0 ? `+${makeupDb.toFixed(1)}` : makeupDb.toFixed(1)}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
