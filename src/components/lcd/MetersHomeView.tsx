import React, { useEffect, useRef, useState } from 'react';
import { CH_15_EQ_FREQS, CH_15_NODE_COLORS, GEQ_31_FREQS } from '../../data/consolePresets';
import { EqBandKey, MixerChannel, ProQBand } from '../../types/mixer';
import {
  computeLogRtaSpectrum,
  evalCombinedChannelEqDb,
  evalProQBandDb,
  findNearest15BandIndex,
  formatHzCompact,
  freqToMusicalNote,
} from '../../utils/dspMath';
import { audioEngine } from '../../audio/audioEngine';
import { CompGateTransferView } from './CompGateTransferView';
import { ProQ4FloatingHud } from './ProQ4FloatingHud';

export interface MeterTickPayload {
  tpDb: string;
  lufsStr: string;
  isClip: boolean;
  masterLevelPct: number;
  masterLPct: number;
  masterRPct: number;
  phaseCorr: number;
  masterGrDb?: number;
  selectedInPct: number;
  selectedOutPct: number;
  selectedGrPct: number;
  chLevels: Map<number, number>;
  chGrs: Map<number, number>;
  mtxLevels?: number[];
  mtxGrs?: number[];
  fxInLevels?: Record<1 | 2 | 3 | 4, number>;
}

interface MetersHomeViewProps {
  channels: MixerChannel[];
  proQBands: ProQBand[];
  selectedProQIdx: number;
  selectedChannel: MixerChannel;
  onSelectProQBand: (idx: number) => void;
  onUpdateProQBand: (idx: number, patch: Partial<ProQBand>) => void;
  onSelectChannel: (chId: number) => void;
  onUpdateEqBand: (band: EqBandKey, freq: number, gain: number) => void;
  onUpdateCh15Band: (chId: number, bandIdx: number, gainDb: number) => void;
  onResetCh15Flat: (chId: number) => void;
  onUpdateGeqBand: (idx: number, db: number) => void;
  onUpdateChannel?: (chId: number, patch: Partial<MixerChannel>) => void;
  geqBands: number[];
  geqActive: boolean;
  roomEqActive?: boolean;
  onToggleRoomEq?: () => void;
  onSelectGeqBand: (idx: number) => void;
  onToggleChannelFbe?: (chId: number) => void;
  onScanFbeChannel?: (chId: number, source?: 'fbe' | 'vocal') => void;
  onClearFbeNotches?: (chId: number) => void;
  onToggleFbeNotch?: (chId: number, idx: number) => void;
  lastFbeEvent?: string | null;
  registerTick: (cb: ((info: MeterTickPayload) => void) | null) => void;
}

const GEQ_31_LABELS = [
  '20', '25', '31', '40', '50', '63', '80', '100', '125', '160', '200', '250', '315', '400', '500', '630',
  '800', '1k', '1.2', '1.6', '2k', '2.5', '3.1', '4k', '5k', '6.3', '8k', '10k', '12.5', '16k', '20k',
];
const GEQ_RAINBOW_COLORS = [
  '#f97316', '#f59e0b', '#eab308', '#a3e635', '#4ade80', '#22c55e', '#14b8a6', '#2dd4bf', '#38bdf8', '#60a5fa',
  '#818cf8', '#a855f7', '#d946ef', '#ec4899', '#f43f5e',
];
const ROOM_SPOTS = [
  { id: 'P1', color: '#f59e0b', freq: 63.8 },
  { id: 'P2', color: '#a855f7', freq: 145 },
  { id: 'P3', color: '#3b82f6', freq: 480 },
  { id: 'P4', color: '#22c55e', freq: 2100 },
  { id: 'P5', color: '#ef4444', freq: 8400 },
] as const;

export const MetersHomeView: React.FC<MetersHomeViewProps> = ({
  channels,
  proQBands,
  selectedProQIdx,
  selectedChannel,
  onSelectProQBand,
  onUpdateProQBand,
  onSelectChannel,
  onUpdateCh15Band,
  onResetCh15Flat,
  onUpdateGeqBand,
  onUpdateChannel,
  geqBands,
  geqActive,
  roomEqActive = false,
  onToggleRoomEq,
  onSelectGeqBand,
  onToggleChannelFbe,
  onScanFbeChannel,
  onClearFbeNotches,
  onToggleFbeNotch,
  lastFbeEvent,
  registerTick,
}) => {
  const [topRightMode, setTopRightMode] = useState<'room_rta' | 'ir_phase' | 'vectorscope'>('room_rta');
  const [rtaSource, setRtaSource] = useState<'post' | 'pre' | 'ch'>('ch');
  const [rtaStyle, setRtaStyle] = useState<'wave' | 'bars' | 'dual'>('dual');
  const [rtaSpeed, setRtaSpeed] = useState<'fast' | 'med' | 'slow'>('med');
  const [showProblems, setShowProblems] = useState<boolean>(true);
  const [showBandsOverlay, setShowBandsOverlay] = useState<boolean>(true);
  const [showSplitGhost, setShowSplitGhost] = useState<boolean>(true);
  const [spotFreqHz, setSpotFreqHz] = useState<number>(1000);
  const [rtaHoldOn, setRtaHoldOn] = useState<boolean>(true);
  const [showBottomRta, setShowBottomRta] = useState<boolean>(true);
  const [bottomRightMode, setBottomRightMode] = useState<'ch15' | 'geq31'>('geq31');
  const [selected15Idx, setSelected15Idx] = useState<number>(8);
  const [hudBandQ, setHudBandQ] = useState<number>(1.4);
  const [eqRangeDb, setEqRangeDb] = useState<6 | 12 | 18 | 30>(12);
  const [phaseMode, setPhaseMode] = useState<'Natural Phase' | 'Zero Latency'>('Natural Phase');
  const [hudOpen, setHudOpen] = useState<boolean>(true);
  const [eqShapeIdx, setEqShapeIdx] = useState<number>(0);
  const [abCompareSlot, setAbCompareSlot] = useState<'A' | 'B'>('A');
  const compGateTickRef = useRef<((info: MeterTickPayload) => void) | null>(null);

  const homeLevelLRef = useRef<HTMLDivElement | null>(null);
  const homeLevelRRef = useRef<HTMLDivElement | null>(null);
  const homePeakRef = useRef<HTMLSpanElement | null>(null);
  const homeRmsRef = useRef<HTMLSpanElement | null>(null);
  const tpRef = useRef<HTMLSpanElement | null>(null);
  const lufsRef = useRef<HTMLSpanElement | null>(null);
  const corrRef = useRef<HTMLSpanElement | null>(null);
  const limGrRef = useRef<HTMLSpanElement | null>(null);
  const lastLimGrRef = useRef<number>(0);
  const clipBadgeRef = useRef<HTMLSpanElement | null>(null);
  const clipLatchRef = useRef<boolean>(false);

  const proqCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const panel2Eq15CanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bottom15CanvasRef = useRef<HTMLCanvasElement | null>(null);

  const peakHoldRef = useRef<number[]>(new Array(96).fill(0.03));
  const smoothRtaRef = useRef<number[]>(new Array(96).fill(0.03));
  const smoothPreRtaRef = useRef<number[]>(new Array(96).fill(0.025));
  const smoothBars31Ref = useRef<number[]>(new Array(31).fill(0.03));
  const peakBars31Ref = useRef<number[]>(new Array(31).fill(0.03));
  const bottomRtaRef = useRef<number[]>(new Array(64).fill(0.04));
  const spec96BufRef = useRef<number[]>(new Array(96).fill(0));
  const specPre96BufRef = useRef<number[]>(new Array(96).fill(0));
  const spec31BufRef = useRef<number[]>(new Array(31).fill(0));
  const spec48BufRef = useRef<number[]>(new Array(48).fill(0));
  const spec64BufRef = useRef<number[]>(new Array(64).fill(0));
  const cvsSizeMapRef = useRef<WeakMap<HTMLCanvasElement, { w: number; h: number }>>(new WeakMap());
  const idleSettledRef = useRef(false);

  const dragProQRef = useRef(false);
  const dragProQBandIdxRef = useRef<number | null>(null);
  const dragPanel2IdxRef = useRef<number | null>(null);
  const drag15IdxRef = useRef<number | null>(null);
  const dragGeqRef = useRef(false);

  const getCvsDims = (cvs: HTMLCanvasElement) => {
    const cached = cvsSizeMapRef.current.get(cvs);
    if (cached && cached.w >= 10 && cached.h >= 10) return cached;
    const rect = cvs.getBoundingClientRect();
    const dims = { w: rect.width, h: rect.height };
    if (dims.w >= 10 && dims.h >= 10) cvsSizeMapRef.current.set(cvs, dims);
    return dims;
  };

  const propsRef = useRef({
    proQBands,
    selectedProQIdx,
    selectedChannel,
    geqBands,
    geqActive,
    roomEqActive,
    topRightMode,
    rtaSource,
    rtaStyle,
    rtaSpeed,
    showProblems,
    showBandsOverlay,
    showSplitGhost,
    spotFreqHz,
    rtaHoldOn,
    showBottomRta,
    bottomRightMode,
    selected15Idx,
    hudBandQ,
    eqRangeDb,
  });
  propsRef.current = {
    proQBands,
    selectedProQIdx,
    selectedChannel,
    geqBands,
    geqActive,
    roomEqActive,
    topRightMode,
    rtaSource,
    rtaStyle,
    rtaSpeed,
    showProblems,
    showBandsOverlay,
    showSplitGhost,
    spotFreqHz,
    rtaHoldOn,
    showBottomRta,
    bottomRightMode,
    selected15Idx,
    hudBandQ,
    eqRangeDb,
  };

  const drawIrPhase = (ctx: CanvasRenderingContext2D, cw: number, ch: number) => {
    ctx.fillStyle = '#070b11';
    ctx.fillRect(0, 0, cw, ch);

    const splitY = Math.floor(ch * 0.42);
    const irH = splitY - 4;
    const phaTop = splitY + 4;
    const phaH = ch - phaTop - 12;

    const waveData = audioEngine.masterTimeData;
    const isRunning = Boolean(audioEngine.masterAnalyser && audioEngine.isAudioRunning);
    if (isRunning && audioEngine.masterAnalyser) {
      audioEngine.masterAnalyser.getFloatTimeDomainData(waveData);
    }

    const irZeroY = irH * 0.5;
    const irPlotLeft = 26;
    const irPlotW = cw - 32;
    ctx.beginPath();
    const energy = isRunning ? Math.min(1.0, 0.72 + Math.abs(waveData[0] || 0) * 1.4) : 0.96;
    for (let px = 0; px <= irPlotW; px++) {
      const dist = -40 + (px / irPlotW) * 80;
      const amp = Math.abs(dist) < 1.2 ? Math.exp(-dist * dist * 18) * Math.cos(dist * 12) * energy : 0;
      const x = irPlotLeft + px;
      const y = irZeroY - amp * (irH * 0.44);
      if (px === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 7.5px monospace';
    ctx.fillText('IMPULSE RESPONSE (LIN)  Đỉnh: 0.00 ms', 30, 11);

    const phaZeroY = phaTop + phaH * 0.5;
    ctx.strokeStyle = 'rgba(148,163,184,0.22)';
    ctx.beginPath();
    ctx.moveTo(irPlotLeft, phaZeroY);
    ctx.lineTo(cw - 6, phaZeroY);
    ctx.stroke();

    const sel = propsRef.current.selectedChannel;
    ctx.beginPath();
    for (let px = 0; px <= irPlotW; px += 2) {
      const f = 20 * Math.pow(10, (px / irPlotW) * 3);
      let phaseDeg = 0;
      if (sel.eqOn) {
        (sel.eq15Gains || []).forEach((g, idx) => {
          if (Math.abs(g) < 0.05) return;
          const oct = Math.log2(f / CH_15_EQ_FREQS[idx]);
          phaseDeg += -g * 5.2 * (oct / (1 + oct * oct * 1.4));
        });
      }
      const x = irPlotLeft + px;
      const y = phaZeroY - (Math.max(-175, Math.min(175, phaseDeg)) / 180) * (phaH * 0.45);
      if (px === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#2dd4bf';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 7.5px monospace';
    ctx.fillText('PHA (Phase)', 30, phaTop + 10);
  };

  const drawVectorscope = (ctx: CanvasRenderingContext2D, cw: number, ch: number) => {
    const bg = ctx.createLinearGradient(0, 0, 0, ch);
    bg.addColorStop(0, '#091119');
    bg.addColorStop(1, '#060a10');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);

    const cx = cw * 0.5;
    const cy = ch * 0.52;
    const radius = Math.max(36, Math.min(cw * 0.34, ch * 0.41));

    // Concentric goniometer circles
    ctx.strokeStyle = 'rgba(148,163,184,0.14)';
    ctx.lineWidth = 1;
    [1, 0.65, 0.32].forEach((s) => {
      ctx.beginPath();
      ctx.arc(cx, cy, radius * s, 0, Math.PI * 2);
      ctx.stroke();
    });

    // +M / -M and +S / -S axes + L/R 45-degree diagonals
    ctx.strokeStyle = 'rgba(148,163,184,0.16)';
    ctx.beginPath();
    ctx.moveTo(cx, cy - radius);
    ctx.lineTo(cx, cy + radius);
    ctx.moveTo(cx - radius, cy);
    ctx.lineTo(cx + radius, cy);
    ctx.stroke();

    const diag = radius * 0.7071;
    ctx.strokeStyle = 'rgba(45, 212, 191, 0.22)';
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(cx - diag, cy - diag);
    ctx.lineTo(cx + diag, cy + diag);
    ctx.moveTo(cx + diag, cy - diag);
    ctx.lineTo(cx - diag, cy + diag);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 7px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('+M (MONO)', cx, cy - radius - 4);
    ctx.fillText('L', cx - diag - 7, cy - diag - 2);
    ctx.fillText('R', cx + diag + 7, cy - diag - 2);
    ctx.fillText('-S', cx - radius - 10, cy + 3);
    ctx.fillText('+S', cx + radius + 10, cy + 3);
    ctx.textAlign = 'left';

    const isRunning = Boolean(audioEngine.isAudioRunning && audioEngine.masterAnalyserL && audioEngine.masterAnalyserR);
    let midEnergy = 0;
    let sideEnergy = 0;

    if (isRunning && audioEngine.masterAnalyserL && audioEngine.masterAnalyserR) {
      audioEngine.masterAnalyserL.getFloatTimeDomainData(audioEngine.masterTimeL);
      audioEngine.masterAnalyserR.getFloatTimeDomainData(audioEngine.masterTimeR);
      const bufL = audioEngine.masterTimeL;
      const bufR = audioEngine.masterTimeR;
      const n = Math.min(bufL.length, bufR.length);

      let maxMag = 0.02;
      for (let i = 0; i < n; i += 2) {
        const a = Math.max(Math.abs(bufL[i]), Math.abs(bufR[i]));
        if (a > maxMag) maxMag = a;
      }
      const scale = Math.min(2.4, Math.max(0.85, 0.72 / maxMag)) * radius;

      ctx.save();
      ctx.beginPath();
      const step = Math.max(1, Math.floor(n / 360));
      let first = true;
      for (let i = 0; i < n; i += step) {
        const l = bufL[i];
        const r = bufR[i];
        const mid = (l + r) * 0.7071;
        const side = (l - r) * 0.7071;
        midEnergy += mid * mid;
        sideEnergy += side * side;
        const px = cx + Math.max(-radius, Math.min(radius, side * scale));
        const py = cy - Math.max(-radius, Math.min(radius, mid * scale));
        if (first) {
          ctx.moveTo(px, py);
          first = false;
        } else {
          ctx.lineTo(px, py);
        }
      }
      ctx.strokeStyle = 'rgba(45, 212, 191, 0.72)';
      ctx.lineWidth = 1.25;
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.fillStyle = 'rgba(148,163,184,0.65)';
      ctx.font = '700 7.5px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('VECTORSCOPE · STANDBY', cx, cy + 3);
      ctx.textAlign = 'left';
    }

    // Left HUD: Title & M/S Stereo Width ratio
    const totalMs = midEnergy + sideEnergy;
    const widthPct = totalMs > 1e-6 ? Math.min(100, Math.round((sideEnergy / totalMs) * 200)) : 0;
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '800 7px monospace';
    ctx.fillText('STEREO VECTORSCOPE', 10, 12);
    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 6.5px monospace';
    ctx.fillText(`WIDTH: ${isRunning ? `${widthPct}%` : '--'}`, 10, 23);

    // Right HUD: Live True-Peak Limiter GR Bar
    const grDb = Math.max(-24, Math.min(0, lastLimGrRef.current || 0));
    const barW = 10;
    const barH = Math.max(40, ch - 34);
    const barX = cw - 24;
    const barY = 18;
    ctx.fillStyle = '#04070d';
    ctx.strokeStyle = '#334155';
    ctx.fillRect(barX, barY, barW, barH);
    ctx.strokeRect(barX, barY, barW, barH);
    const grFrac = Math.min(1, Math.abs(grDb) / 12);
    if (grFrac > 0.01) {
      const fillH = Math.max(2, grFrac * barH);
      ctx.fillStyle = Math.abs(grDb) > 4 ? '#f43f5e' : '#f59e0b';
      ctx.fillRect(barX + 1, barY + 1, barW - 2, Math.max(0, fillH - 2));
    }
    ctx.fillStyle = '#fbbf24';
    ctx.font = '800 6.5px monospace';
    ctx.textAlign = 'right';
    ctx.fillText('LIM GR', cw - 8, 12);
    ctx.fillText(`${grDb.toFixed(1)}`, cw - 8, ch - 4);
    ctx.textAlign = 'left';
  };

  // Top-Right Hero Panel: Room EQ / Real-Time RTA Spectrum (Image 3 Centerpiece)
  const drawProQ = () => {
    const cvs = proqCanvasRef.current;
    if (!cvs) return;
    const { w: cw, h: ch } = getCvsDims(cvs);
    if (cw < 10 || ch < 10) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.floor(cw * dpr);
    const h = Math.floor(ch * dpr);
    if (cvs.width !== w || cvs.height !== h) {
      cvs.width = w;
      cvs.height = h;
    }
    const ctx = cvs.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (propsRef.current.topRightMode === 'ir_phase') {
      drawIrPhase(ctx, cw, ch);
      return;
    }
    if (propsRef.current.topRightMode === 'vectorscope') {
      drawVectorscope(ctx, cw, ch);
      return;
    }

    // Pro-Q 4 Warm Matte Dark Charcoal Background
    const bg = ctx.createRadialGradient(cw * 0.48, ch * 0.34, cw * 0.08, cw * 0.5, ch * 0.5, cw * 0.72);
    bg.addColorStop(0, '#232125');
    bg.addColorStop(0.55, '#19181b');
    bg.addColorStop(1, '#100f12');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);

    const padL = 8;
    const padR = 42;
    const padT = 10;
    const padB = 18;
    const plotW = cw - padL - padR;
    const plotH = ch - padT - padB;
    const rangeDb = propsRef.current.eqRangeDb || 12;
    const eqSpanDb = rangeDb * 1.18;
    const minDb = -120;
    const maxDb = 0;
    const eqZeroY = padT + plotH * 0.42;
    const yFromEqDb = (db: number) => eqZeroY - (Math.max(-eqSpanDb, Math.min(eqSpanDb, db)) / eqSpanDb) * (plotH * 0.44);

    const xFromFreq = (f: number) =>
      padL + ((Math.log10(Math.max(15, Math.min(24000, f))) - Math.log10(15)) / Math.log10(24000 / 15)) * plotW;

    // 1) Hairline Vertical Log Frequency Grid + Subtle Labels along Bottom
    [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].forEach((f) => {
      const x = xFromFreq(f);
      ctx.strokeStyle = 'rgba(255,255,255,0.055)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, ch - padB);
      ctx.stroke();
      ctx.fillStyle = 'rgba(203,213,225,0.58)';
      ctx.font = '600 7px system-ui, monospace';
      const lbl = f >= 1000 ? `${f / 1000}k` : String(f);
      ctx.textAlign = 'center';
      ctx.fillText(lbl, x, ch - 5);
    });
    ctx.textAlign = 'left';

    // 2) Subtle Horizontal Gain Grid + Inner-Right Yellow EQ Gain Scale
    const stepDb = rangeDb === 6 ? 1.5 : rangeDb === 12 ? 3 : rangeDb === 18 ? 6 : 10;
    const ticks: number[] = [];
    for (let d = -rangeDb; d <= rangeDb + 0.01; d += stepDb) {
      ticks.push(Math.round(d * 10) / 10);
    }
    ticks.forEach((db) => {
      const y = yFromEqDb(db);
      if (y < padT - 2 || y > ch - padB + 2) return;
      if (db === 0) return;
      ctx.strokeStyle = 'rgba(255,255,255,0.048)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(cw - padR, y);
      ctx.stroke();
      ctx.fillStyle = 'rgba(250, 204, 21, 0.72)';
      ctx.font = '600 7px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${db > 0 ? '+' : ''}${db}`, cw - 20, y + 2.5);
    });

    // 3) Far-Right Muted dBFS Spectrum Scale (0 .. -120)
    [0, -10, -20, -30, -40, -50, -60, -70, -80, -90, -100, -110, -120].forEach((db) => {
      const y = padT + ((maxDb - db) / (maxDb - minDb)) * plotH;
      ctx.fillStyle = 'rgba(148,163,184,0.52)';
      ctx.font = '600 6px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${db}`, cw - 3, y + 2);
    });
    ctx.textAlign = 'left';

    const N_RTA = 96;
    const isRunning = Boolean(audioEngine.masterAnalyser && audioEngine.isAudioRunning);
    const sr = audioEngine.sampleRate;
    const {
      rtaSource: srcMode,
      rtaStyle: styleMode,
      rtaSpeed: speedMode,
      selectedChannel: selCh,
      geqBands: gBands,
      geqActive: gActive,
      proQBands: pqBands,
      selectedProQIdx: pqSelIdx,
      roomEqActive: rEqActive,
      showProblems: showPeakDetect,
      showBandsOverlay: showEqCurve,
      rtaHoldOn: holdOn,
      spotFreqHz: sFreq,
    } = propsRef.current;
    const selChain = audioEngine.chains.get(selCh.id);

    let activeSpec: number[] | null = null;
    let preSpec: number[] | null = null;
    let bars31Spec: number[] | null = null;

    if (isRunning) {
      let fftBuf: Float32Array<ArrayBuffer> | null = null;
      let preFftBuf: Float32Array<ArrayBuffer> | null = null;
      let fftSize = 2048;
      let preFftSize = 1024;
      if (srcMode === 'ch' && selChain) {
        selChain.analyser.getFloatFrequencyData(selChain.postFloatFft);
        selChain.preAnalyser.getFloatFrequencyData(selChain.preFftData);
        fftBuf = selChain.postFloatFft;
        preFftBuf = selChain.preFftData;
        fftSize = selChain.analyser.fftSize;
        preFftSize = selChain.preAnalyser.fftSize;
      } else if (srcMode === 'pre' && audioEngine.masterPreAnalyser) {
        audioEngine.masterPreAnalyser.getFloatFrequencyData(audioEngine.masterPreFloatFft);
        fftBuf = audioEngine.masterPreFloatFft;
        fftSize = audioEngine.masterPreAnalyser.fftSize;
      } else if (audioEngine.masterAnalyser) {
        audioEngine.masterAnalyser.getFloatFrequencyData(audioEngine.masterFloatFft);
        fftBuf = audioEngine.masterFloatFft;
        fftSize = audioEngine.masterAnalyser.fftSize;
        if (audioEngine.masterPreAnalyser) {
          audioEngine.masterPreAnalyser.getFloatFrequencyData(audioEngine.masterPreFloatFft);
          preFftBuf = audioEngine.masterPreFloatFft;
          preFftSize = audioEngine.masterPreAnalyser.fftSize;
        }
      }
      if (fftBuf) {
        activeSpec = computeLogRtaSpectrum(fftBuf, sr, fftSize, N_RTA, 15, 24000, -108, -6, spec96BufRef.current);
        bars31Spec = computeLogRtaSpectrum(fftBuf, sr, fftSize, 31, 20, 20000, -108, -6, spec31BufRef.current);
      }
      if (preFftBuf) {
        preSpec = computeLogRtaSpectrum(preFftBuf, sr, preFftSize, N_RTA, 15, 24000, -108, -6, specPre96BufRef.current);
      }
    }

    const atkAlpha = speedMode === 'fast' ? 0.78 : speedMode === 'slow' ? 0.3 : 0.54;
    const relDecay = speedMode === 'fast' ? 0.78 : speedMode === 'slow' ? 0.92 : 0.86;
    const peakFalloff = speedMode === 'fast' ? 0.986 : speedMode === 'slow' ? 0.996 : 0.992;

    for (let i = 0; i < N_RTA; i++) {
      const target = activeSpec ? activeSpec[i] : 0.01;
      const prev = smoothRtaRef.current[i] || 0;
      const sm = target > prev ? prev + (target - prev) * atkAlpha : Math.max(0.01, prev * relDecay);
      smoothRtaRef.current[i] = sm;
      peakHoldRef.current[i] = holdOn ? Math.max(sm, (peakHoldRef.current[i] || 0) * peakFalloff) : sm;

      const preTarget = preSpec ? preSpec[i] : sm * 0.86;
      const prePrev = smoothPreRtaRef.current[i] || 0;
      smoothPreRtaRef.current[i] =
        preTarget > prePrev ? prePrev + (preTarget - prePrev) * atkAlpha : Math.max(0.008, prePrev * relDecay);
    }

    for (let i = 0; i < 31; i++) {
      const target = bars31Spec ? bars31Spec[i] : 0.01;
      const prev = smoothBars31Ref.current[i] || 0;
      const sm = target > prev ? prev + (target - prev) * atkAlpha : Math.max(0.01, prev * relDecay);
      smoothBars31Ref.current[i] = sm;
      peakBars31Ref.current[i] = holdOn ? Math.max(sm, (peakBars31Ref.current[i] || 0) * peakFalloff) : sm;
    }

    const botY = padT + plotH;

    // 4) Optional Minimal Gray Bars (only when user explicitly selects BARS)
    if (styleMode === 'bars') {
      const barStep = plotW / 31;
      const barW = Math.max(2, barStep - 2);
      for (let i = 0; i < 31; i++) {
        const bx = padL + i * barStep + 1;
        const val = smoothBars31Ref.current[i] || 0;
        const bh = Math.max(1, val * plotH * 0.92);
        const by = botY - bh;
        ctx.fillStyle = 'rgba(226, 232, 240, 0.16)';
        ctx.fillRect(bx, by, barW, bh);
        if (holdOn) {
          const py = botY - (peakBars31Ref.current[i] || 0) * plotH * 0.92;
          ctx.fillStyle = 'rgba(250, 204, 21, 0.6)';
          ctx.fillRect(bx, py - 1, barW, 1.2);
        }
      }
    }

    // 5) Pro-Q 4 Signature Pre+Post Razor-Sharp White/Gray Analyzer Traces
    if (styleMode === 'wave' || styleMode === 'dual') {
      const tracePts = (arr: number[]) =>
        arr.map((v, i) => ({
          x: padL + (i / (N_RTA - 1)) * plotW,
          y: botY - Math.min(0.95, v) * plotH * 0.94,
        }));

      // Softer Pre spectrum fill & faint stroke
      const prePts = tracePts(smoothPreRtaRef.current);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(padL, botY);
      prePts.forEach((p) => ctx.lineTo(p.x, p.y));
      ctx.lineTo(padL + plotW, botY);
      ctx.closePath();
      const preGrad = ctx.createLinearGradient(0, padT + plotH * 0.2, 0, botY);
      preGrad.addColorStop(0, 'rgba(180, 178, 185, 0.14)');
      preGrad.addColorStop(1, 'rgba(18, 17, 20, 0.02)');
      ctx.fillStyle = preGrad;
      ctx.fill();
      ctx.beginPath();
      prePts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.strokeStyle = 'rgba(160, 160, 170, 0.28)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Bright crisp Post spectrum outline + smoky translucent fill
      const postPts = tracePts(smoothRtaRef.current);
      ctx.beginPath();
      ctx.moveTo(padL, botY);
      postPts.forEach((p) => ctx.lineTo(p.x, p.y));
      ctx.lineTo(padL + plotW, botY);
      ctx.closePath();
      const postGrad = ctx.createLinearGradient(0, padT + plotH * 0.15, 0, botY);
      postGrad.addColorStop(0, 'rgba(235, 232, 240, 0.22)');
      postGrad.addColorStop(0.6, 'rgba(120, 118, 128, 0.08)');
      postGrad.addColorStop(1, 'rgba(15, 14, 18, 0.02)');
      ctx.fillStyle = postGrad;
      ctx.fill();

      ctx.beginPath();
      postPts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.strokeStyle = 'rgba(241, 245, 249, 0.56)';
      ctx.lineWidth = 1.1;
      ctx.stroke();

      if (holdOn && isRunning) {
        ctx.beginPath();
        for (let i = 0; i < N_RTA; i++) {
          const x = padL + (i / (N_RTA - 1)) * plotW;
          const y = botY - Math.min(0.95, peakHoldRef.current[i]) * plotH * 0.94;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)';
        ctx.lineWidth = 0.85;
        ctx.stroke();
      }
      ctx.restore();
    }

    // Centered crisp cyan 0 dB reference line (signature Pro-Q 4 look!)
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.62)';
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(padL, eqZeroY);
    ctx.lineTo(cw - padR, eqZeroY);
    ctx.stroke();
    ctx.restore();

    // Pro-Q 4 signature band color palette matching IMG_1104
    const PROQ4_PALETTE = [
      '#bef264', // lime (Low Cut / band 1)
      '#f87171', // coral red
      '#38bdf8', // sky blue
      '#c084fc', // vibrant purple
      '#818cf8', // indigo violet
      '#34d399', // emerald mint
    ];

    // 6) Translucent Colored Individual Band Envelopes + Dynamic Range Arrows + Golden-Yellow Composite Curve
    if (showEqCurve) {
      const chGains =
        Array.isArray(selCh.eq15Gains) && selCh.eq15Gains.length === 15
          ? selCh.eq15Gains
          : new Array(15).fill(0);
      const selNodeIdx = propsRef.current.selected15Idx;
      const showDynSkirt = propsRef.current.showSplitGhost;
      const activeNotches = (selCh.fbeNotches || []).filter((n) => n.active);
      const dynTel = audioEngine.getChannelDynTelemetry(selCh.id);

      // 6a) Individual translucent shaded bell curves for active non-flat bands
      const qWidth = Math.max(0.18, Math.min(1.5, 0.92 / Math.max(0.4, propsRef.current.hudBandQ)));
      for (let bi = 0; bi < 15; bi++) {
        const gVal = chGains[bi] ?? 0;
        if (Math.abs(gVal) <= 0.15 && bi !== selNodeIdx) continue;
        const col = PROQ4_PALETTE[bi % PROQ4_PALETTE.length];
        const f0 = CH_15_EQ_FREQS[bi];

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(padL, eqZeroY);
        for (let px = 0; px <= plotW; px += 3) {
          const f = 15 * Math.pow(24000 / 15, px / plotW);
          const oct = Math.log2(f / f0);
          const val = gVal * Math.exp(-(oct * oct) / (2 * qWidth * qWidth));
          ctx.lineTo(padL + px, yFromEqDb(val));
        }
        ctx.lineTo(padL + plotW, eqZeroY);
        ctx.closePath();

        // Rich vertical translucent fill matching Pro-Q 4 screenshot
        const fg = ctx.createLinearGradient(0, yFromEqDb(gVal), 0, eqZeroY);
        fg.addColorStop(0, `${col}${bi === selNodeIdx ? '88' : '66'}`);
        fg.addColorStop(0.65, `${col}30`);
        fg.addColorStop(1, `${col}12`);
        ctx.fillStyle = fg;
        ctx.fill();

        // Crisp colored band outline
        ctx.beginPath();
        for (let px = 0; px <= plotW; px += 3) {
          const f = 15 * Math.pow(24000 / 15, px / plotW);
          const oct = Math.log2(f / f0);
          const y = yFromEqDb(gVal * Math.exp(-(oct * oct) / (2 * qWidth * qWidth)));
          if (px === 0) ctx.moveTo(padL + px, y);
          else ctx.lineTo(padL + px, y);
        }
        ctx.strokeStyle = `${col}cc`;
        ctx.lineWidth = bi === selNodeIdx ? 1.5 : 1.0;
        ctx.stroke();

        // Dynamic EQ translucent skirt + tiny ▲▼ range indicator arrows
        if (showDynSkirt && Math.abs(gVal) > 1.0) {
          const dynSwing = (selCh.dynEqOn ? Math.max(2.2, Math.abs(dynTel.dynEqGrDb) + 1.8) : 2.6) * (gVal >= 0 ? -1 : 1);
          const nx = xFromFreq(f0);
          const ay = yFromEqDb(gVal + dynSwing);
          ctx.fillStyle = 'rgba(241, 245, 249, 0.72)';
          ctx.font = '700 6px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(gVal >= 0 ? '▲' : '▼', nx, ay + 2);
          ctx.textAlign = 'left';
        }
        ctx.restore();
      }

      // 6b) Real-time Dynamic EQ shaded band indicator when active on channel
      if (selCh.dynEqOn) {
        const df = Math.max(120, Math.min(12000, selCh.dynEqFreq ?? 2800));
        const dGr = Math.min(-0.6, dynTel.dynEqGrDb || (selCh.dynEqMaxCutDb ?? -6) * 0.45);
        const dq = Math.max(0.2, Math.min(1.0, 0.65 / Math.max(0.5, selCh.dynEqQ ?? 2.2)));
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(padL, eqZeroY);
        for (let px = 0; px <= plotW; px += 3) {
          const f = 15 * Math.pow(24000 / 15, px / plotW);
          const oct = Math.log2(f / df);
          ctx.lineTo(padL + px, yFromEqDb(dGr * Math.exp(-(oct * oct) / (2 * dq * dq))));
        }
        ctx.lineTo(padL + plotW, eqZeroY);
        ctx.closePath();
        ctx.fillStyle = 'rgba(139, 92, 246, 0.36)';
        ctx.fill();
        const dx = xFromFreq(df);
        const dy = yFromEqDb(dGr);
        ctx.beginPath();
        ctx.arc(dx, eqZeroY, 5.2, 0, Math.PI * 2);
        ctx.fillStyle = '#8b5cf6';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.fillStyle = '#e9d5ff';
        ctx.font = '700 6px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('▲', dx, dy + 4);
        ctx.textAlign = 'left';
        ctx.restore();
      }

      // 6c) Sharp Pro-Q 4 style Notch Spikes (FBE howling cuts)
      activeNotches.forEach((n) => {
        const nx = xFromFreq(n.freq);
        const ny = yFromEqDb(Math.max(-eqSpanDb, n.gain));
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(nx - 16, eqZeroY);
        ctx.quadraticCurveTo(nx - 4, eqZeroY, nx, Math.min(ch - padB - 2, ny + 4));
        ctx.quadraticCurveTo(nx + 4, eqZeroY, nx + 16, eqZeroY);
        ctx.strokeStyle = n.source === 'vocal' ? '#34d399' : '#38bdf8';
        ctx.lineWidth = 1.8;
        ctx.fillStyle = n.source === 'vocal' ? 'rgba(52,211,153,0.18)' : 'rgba(56,189,248,0.22)';
        ctx.fill();
        ctx.stroke();

        // Notch node on 0 dB line
        ctx.beginPath();
        ctx.arc(nx, eqZeroY, 4.8, 0, Math.PI * 2);
        ctx.fillStyle = n.source === 'vocal' ? '#34d399' : '#38bdf8';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.restore();
      });

      // 6d) Iconic Golden-Yellow (#facc15) Master Composite EQ Curve!
      ctx.save();
      ctx.beginPath();
      for (let px = 0; px <= plotW; px += 2) {
        const f = 15 * Math.pow(24000 / 15, px / plotW);
        let eqDb = 0;
        if (srcMode === 'ch' || !gActive) {
          eqDb = evalCombinedChannelEqDb(f, {
            eqOn: selCh.eqOn,
            eqModel: selCh.eqModel,
            eqBands: selCh.eqBands,
            eq15Gains: chGains,
            freqs15: CH_15_EQ_FREQS,
            hpfOn: selCh.hpfOn,
            hpfFreq: selCh.hpfFreq,
            lpfOn: selCh.lpfOn,
            lpfFreq: selCh.lpfFreq,
            fbeNotches: selCh.fbeNotches,
            licenseActivated: true,
          }).totalDb;
        } else {
          const pos = (Math.log10(Math.max(20, Math.min(20000, f))) / 3) * 30;
          const i0 = Math.max(0, Math.min(30, Math.floor(pos)));
          const i1 = Math.max(0, Math.min(30, Math.ceil(pos)));
          const frac = pos - i0;
          eqDb = (gBands[i0] || 0) * (1 - frac) + (gBands[i1] || 0) * frac;
        }
        if (rEqActive && pqBands.length > 0) {
          for (let bi = 0; bi < pqBands.length; bi++) {
            eqDb += evalProQBandDb(pqBands[bi], f);
          }
        }
        const y = yFromEqDb(eqDb);
        if (px === 0) ctx.moveTo(padL + px, y);
        else ctx.lineTo(padL + px, y);
      }
      ctx.strokeStyle = selCh.eqOn ? '#facc15' : 'rgba(148, 163, 184, 0.55)';
      ctx.lineWidth = 2.0;
      ctx.shadowColor = 'rgba(250, 204, 21, 0.45)';
      ctx.shadowBlur = selCh.eqOn ? 6 : 0;
      ctx.stroke();
      ctx.restore();

      // 6e) Clean Glowing Halo Nodes (Pro-Q 4 style dots — no busy text inside dots!)
      for (let bi = 0; bi < 15; bi++) {
        const gVal = chGains[bi] ?? 0;
        const isSel = bi === selNodeIdx;
        if (!isSel && Math.abs(gVal) < 0.12) {
          // Subtle ghost dot on 0 dB line for untouched bands
          const bx = xFromFreq(CH_15_EQ_FREQS[bi]);
          ctx.beginPath();
          ctx.arc(bx, eqZeroY, 2.1, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,255,255,0.2)';
          ctx.fill();
          continue;
        }
        const bx = xFromFreq(CH_15_EQ_FREQS[bi]);
        const by = yFromEqDb(gVal);
        const col = PROQ4_PALETTE[bi % PROQ4_PALETTE.length];

        ctx.save();
        // Soft outer halo ring
        ctx.beginPath();
        ctx.arc(bx, by, isSel ? 9.5 : 6.8, 0, Math.PI * 2);
        ctx.fillStyle = `${col}${isSel ? '44' : '28'}`;
        ctx.fill();

        // Crisp colored center dot with white Pro-Q rim
        ctx.beginPath();
        ctx.arc(bx, by, isSel ? 5.6 : 4.2, 0, Math.PI * 2);
        ctx.fillStyle = isSel ? col : col;
        ctx.shadowColor = col;
        ctx.shadowBlur = isSel ? 12 : 5;
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = isSel ? 1.8 : 1.1;
        ctx.stroke();
        ctx.restore();
      }
    }

    // 7) Subtle Live Peak Auto-Markers
    if (showPeakDetect && isRunning) {
      let avgNorm = 0;
      for (let i = 4; i < N_RTA - 4; i++) avgNorm += smoothRtaRef.current[i];
      avgNorm /= N_RTA - 8;
      const candidates: { idx: number; val: number }[] = [];
      for (let i = 4; i < N_RTA - 4; i++) {
        const v = smoothRtaRef.current[i];
        if (
          v > avgNorm + 0.16 &&
          v > smoothRtaRef.current[i - 1] &&
          v >= smoothRtaRef.current[i + 1] &&
          v > smoothRtaRef.current[i - 2] &&
          v > smoothRtaRef.current[i + 2]
        ) {
          candidates.push({ idx: i, val: v });
        }
      }
      candidates.sort((a, b) => b.val - a.val);
      const topPeaks: { idx: number; val: number }[] = [];
      for (const c of candidates) {
        if (topPeaks.every((p) => Math.abs(p.idx - c.idx) >= 9)) {
          topPeaks.push(c);
          if (topPeaks.length >= 2) break;
        }
      }
      topPeaks.forEach((pk) => {
        const f = 15 * Math.pow(24000 / 15, pk.idx / (N_RTA - 1));
        const px = padL + (pk.idx / (N_RTA - 1)) * plotW;
        const py = botY - Math.min(0.95, pk.val) * plotH * 0.94;
        ctx.save();
        ctx.fillStyle = 'rgba(250, 204, 21, 0.85)';
        ctx.font = '600 6.5px monospace';
        const tag = f >= 1000 ? `${(f / 1000).toFixed(1)}k` : `${Math.round(f)}`;
        ctx.fillText(tag, Math.min(cw - padR - 26, Math.max(padL + 4, px - 8)), Math.max(padT + 9, py - 4));
        ctx.restore();
      });
    } else if (!isRunning) {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.34)';
      ctx.font = '600 7.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Kéo điểm hoặc xoay núm FREQ · GAIN · Q · Bật âm thanh để xem phổ Pre+Post', padL + plotW * 0.5, padT + plotH * 0.2);
      ctx.textAlign = 'left';
    }

    // 8) Subtle Hover/Spot Cursor vertical crosshair + Pro-Q 4 pill readout
    const sx = xFromFreq(sFreq);
    const sIdx = Math.max(
      0,
      Math.min(
        N_RTA - 1,
        Math.round(
          ((Math.log10(Math.max(15, Math.min(24000, sFreq))) - Math.log10(15)) /
            Math.log10(24000 / 15)) *
            (N_RTA - 1),
        ),
      ),
    );
    const sNorm = smoothRtaRef.current[sIdx] || 0.01;
    const sDb = -108 + sNorm * 102;
    const sy = botY - Math.min(0.95, sNorm) * plotH * 0.94;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(sx, padT);
    ctx.lineTo(sx, botY);
    ctx.stroke();
    ctx.setLineDash([]);

    const lbl = `${sFreq >= 1000 ? `${(sFreq / 1000).toFixed(1)} kHz` : `${sFreq.toFixed(0)} Hz`} · ${sDb.toFixed(1)} dB`;
    ctx.font = '700 6.8px monospace';
    const bw = ctx.measureText(lbl).width + 8;
    const bx = Math.min(cw - padR - bw - 2, sx + 6);
    const by = Math.max(padT + 2, Math.min(botY - 18, sy - 16));
    ctx.fillStyle = 'rgba(28, 27, 32, 0.9)';
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.35)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, 12, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fef3c7';
    ctx.fillText(lbl, bx + 4, by + 8.5);
    ctx.restore();
  };

  // PANEL 2: 15-BAND INPUT CHANNEL EQ (25Hz - 16kHz per-channel)
  const drawPanel2Eq15 = () => {
    const cvs = panel2Eq15CanvasRef.current;
    if (!cvs) return;
    const { w: cw, h: ch } = getCvsDims(cvs);
    if (cw < 10 || ch < 10) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.floor(cw * dpr);
    const h = Math.floor(ch * dpr);
    if (cvs.width !== w || cvs.height !== h) {
      cvs.width = w;
      cvs.height = h;
    }
    const ctx = cvs.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#060a10';
    ctx.fillRect(0, 0, cw, ch);

    const padL = 26;
    const padR = 8;
    const padT = 8;
    const padB = 14;
    const plotW = cw - padL - padR;
    const plotH = ch - padT - padB;
    const yFromDb = (db: number) => padT + ((15 - Math.max(-15, Math.min(15, db))) / 30) * plotH;
    const xForBand = (i: number) => padL + ((i + 0.5) / 15) * plotW;

    // Horizontal dB grid (+12, +6, 0, -6, -12)
    [12, 6, 0, -6, -12].forEach((db) => {
      const y = yFromDb(db);
      ctx.strokeStyle = db === 0 ? 'rgba(148,163,184,0.36)' : 'rgba(148,163,184,0.09)';
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(cw - padR, y);
      ctx.stroke();
      if (db !== 6 && db !== -6) {
        ctx.fillStyle = '#94a3b8';
        ctx.font = '600 6.5px monospace';
        ctx.fillText(`${db > 0 ? '+' : ''}${db}`, 2, y + 2);
      }
    });

    // Vertical 15-band frequency rails & labels
    CH_15_EQ_FREQS.forEach((f, idx) => {
      const x = xForBand(idx);
      ctx.strokeStyle = 'rgba(148,163,184,0.08)';
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, ch - padB);
      ctx.stroke();
      if (idx % 2 === 0 || idx === 14) {
        ctx.fillStyle = '#94a3b8';
        ctx.font = '600 6px monospace';
        const lbl = f >= 1000 ? `${f / 1000}k` : String(f);
        ctx.fillText(lbl, x - 6, ch - 2);
      }
    });

    // Live RTA BG spectrum behind 15-Band Channel EQ
    const { showBottomRta: showRta, selectedChannel: selCh, selected15Idx: selIdx } = propsRef.current;
    if (showRta && audioEngine.isAudioRunning) {
      const selChain = audioEngine.chains.get(selCh.id);
      const N = 48;
      if (selChain) {
        selChain.analyser.getFloatFrequencyData(selChain.postFloatFft);
        const spec = computeLogRtaSpectrum(
          selChain.postFloatFft,
          audioEngine.sampleRate,
          selChain.analyser.fftSize,
          N,
          20,
          20000,
          -88,
          -6,
          spec48BufRef.current,
        );
        const botY = ch - padB;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(padL, botY);
        for (let i = 0; i < N; i++) {
          const x = padL + (i / (N - 1)) * plotW;
          const y = botY - (spec[i] || 0) * plotH * 0.85;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(padL + plotW, botY);
        ctx.closePath();
        ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
        ctx.fill();
        ctx.restore();
      }
    }

    const gains =
      selCh.eq15Gains && selCh.eq15Gains.length === 15
        ? selCh.eq15Gains
        : new Array(15).fill(0);
    const zeroY = yFromDb(0);
    const colW = Math.max(4, (plotW / 15) * 0.56);

    // 15 Color-coded Vertical EQ Bars
    gains.forEach((g, idx) => {
      const x = xForBand(idx);
      const y = yFromDb(g);
      const col = CH_15_NODE_COLORS[idx];
      const barTop = Math.min(zeroY, y);
      const barH = Math.max(1.5, Math.abs(y - zeroY));
      ctx.fillStyle = selCh.eqOn ? `${col}55` : 'rgba(100,116,139,0.28)';
      ctx.fillRect(x - colW / 2, barTop, colW, barH);
    });

    // Smooth 15-Band EQ Curve + Translucent Fill
    const pts = gains.map((g, idx) => ({ x: xForBand(idx), y: yFromDb(g) }));
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(padL, zeroY);
    ctx.lineTo(pts[0].x, pts[0].y);
    for (let i = 0; i < pts.length - 1; i++) {
      const xc = (pts[i].x + pts[i + 1].x) / 2;
      const yc = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
    }
    const lastPt = pts[pts.length - 1];
    ctx.lineTo(lastPt.x, lastPt.y);
    ctx.lineTo(cw - padR, zeroY);
    ctx.closePath();
    ctx.fillStyle = selCh.eqOn ? 'rgba(45, 212, 191, 0.16)' : 'rgba(100, 116, 139, 0.12)';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(padL, yFromDb(gains[0]));
    ctx.lineTo(pts[0].x, pts[0].y);
    for (let i = 0; i < pts.length - 1; i++) {
      const xc = (pts[i].x + pts[i + 1].x) / 2;
      const yc = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
    }
    ctx.lineTo(lastPt.x, lastPt.y);
    ctx.lineTo(cw - padR, yFromDb(gains[14]));
    ctx.strokeStyle = selCh.eqOn ? '#38bdf8' : '#64748b';
    ctx.lineWidth = 1.9;
    ctx.stroke();

    // 15 Numbered Circular Nodes (+ FBE/Vocal Assist cut rings)
    const activeFbeNotches = Array.isArray(selCh.fbeNotches)
      ? selCh.fbeNotches.filter((n) => n.active)
      : [];
    pts.forEach((p, idx) => {
      const col = CH_15_NODE_COLORS[idx];
      const isSel = idx === selIdx;
      const fbeHit = activeFbeNotches.find((n) => n.band15Idx === idx);
      if (fbeHit) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, isSel ? 9.5 : 8, 0, Math.PI * 2);
        ctx.strokeStyle = fbeHit.source === 'vocal' ? '#34d399' : '#f43f5e';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, isSel ? 7.5 : 5.8, 0, Math.PI * 2);
      ctx.fillStyle = '#090f18';
      ctx.fill();
      ctx.lineWidth = isSel ? 2.2 : 1.5;
      ctx.strokeStyle = isSel ? '#f8fafc' : col;
      ctx.stroke();

      ctx.fillStyle = isSel ? '#ffffff' : '#e2e8f0';
      ctx.font = '800 6.5px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(idx + 1), p.x, p.y + 0.5);
    });
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.restore();
  };

  // PANEL 3: 15-BAND MASTER MATRIX EQ (Image 3 Bottom-Right)
  const drawBottom15Or31Eq = () => {
    const cvs = bottom15CanvasRef.current;
    if (!cvs) return;
    const { w: cw, h: ch } = getCvsDims(cvs);
    if (cw < 10 || ch < 10) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.floor(cw * dpr);
    const h = Math.floor(ch * dpr);
    if (cvs.width !== w || cvs.height !== h) {
      cvs.width = w;
      cvs.height = h;
    }
    const ctx = cvs.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#06080d';
    ctx.fillRect(0, 0, cw, ch);

    const { showBottomRta: showRta, bottomRightMode: eqMode, selectedChannel: curSelCh } = propsRef.current;
    if (showRta && audioEngine.isAudioRunning) {
      const N_BOT = 64;
      const sr = audioEngine.sampleRate;
      const selChain = audioEngine.chains.get(curSelCh.id);
      let rawSpec: number[] | null = null;
      if (eqMode === 'ch15' && selChain) {
        selChain.analyser.getFloatFrequencyData(selChain.postFloatFft);
        rawSpec = computeLogRtaSpectrum(selChain.postFloatFft, sr, selChain.analyser.fftSize, N_BOT, 20, 20000, -88, -6, spec64BufRef.current);
      } else if (audioEngine.masterAnalyser) {
        audioEngine.masterAnalyser.getFloatFrequencyData(audioEngine.masterFloatFft);
        rawSpec = computeLogRtaSpectrum(audioEngine.masterFloatFft, sr, audioEngine.masterAnalyser.fftSize, N_BOT, 20, 20000, -88, -6, spec64BufRef.current);
      }
      if (rawSpec) {
        const botY = ch - 13;
        const maxH = (ch - 18) * 0.88;
        const pts: { x: number; y: number }[] = [];
        for (let i = 0; i < N_BOT; i++) {
          const t = rawSpec[i] || 0;
          const p = bottomRtaRef.current[i] || 0;
          const sm = t > p ? p + (t - p) * 0.55 : p * 0.84;
          bottomRtaRef.current[i] = sm;
          pts.push({ x: ((i + 0.5) / N_BOT) * cw, y: botY - sm * maxH });
        }
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(0, botY);
        for (let i = 0; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.lineTo(cw, botY);
        ctx.closePath();
        const rtaBgGrad = ctx.createLinearGradient(0, botY - maxH, 0, botY);
        rtaBgGrad.addColorStop(0, 'rgba(56, 189, 248, 0.3)');
        rtaBgGrad.addColorStop(1, 'rgba(56, 189, 248, 0.03)');
        ctx.fillStyle = rtaBgGrad;
        ctx.fill();
        ctx.restore();
      }
    }

    if (eqMode === 'geq31') {
      const { geqBands: bands, geqActive: active } = propsRef.current;
      const midY = ch * 0.48;
      ctx.strokeStyle = 'rgba(148,163,184,0.28)';
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(cw, midY);
      ctx.stroke();
      const stepX = cw / 31;
      const pts: { x: number; y: number }[] = [];
      for (let i = 0; i < 31; i++) {
        const db = bands[i] || 0;
        const x = i * stepX + stepX / 2;
        const y = midY - (db / 15) * (ch * 0.36);
        pts.push({ x, y });
        if (i % 3 === 0) {
          ctx.fillStyle = '#94a3b8';
          ctx.font = '700 6.5px monospace';
          ctx.fillText(GEQ_31_LABELS[i], x - 5, ch - 2);
        }
      }
      ctx.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.strokeStyle = active ? '#38bdf8' : '#64748b';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      pts.forEach((p, i) => {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.8, 0, Math.PI * 2);
        ctx.fillStyle = GEQ_RAINBOW_COLORS[Math.min(GEQ_RAINBOW_COLORS.length - 1, Math.floor((i / 31) * GEQ_RAINBOW_COLORS.length))];
        ctx.fill();
      });
      return;
    }

    // 15-Node Rainbow Matrix / Channel EQ
    const { selected15Idx: selNodeIdx } = propsRef.current;
    const gains = curSelCh.eq15Gains && curSelCh.eq15Gains.length === 15 ? curSelCh.eq15Gains : new Array(15).fill(0);
    const padLeft = 26;
    const padRight = 10;
    const padTop = 8;
    const padBot = 13;
    const plotW = cw - padLeft - padRight;
    const plotH = ch - padTop - padBot;
    const yFromDb = (db: number) => padTop + ((8 - db) / 28) * plotH;
    const xForNode = (i: number) => padLeft + ((i + 0.35) / 15.2) * plotW;

    [6, 0, -6, -12, -18].forEach((db) => {
      const y = yFromDb(db);
      ctx.strokeStyle = db === 0 ? 'rgba(148,163,184,0.3)' : 'rgba(148,163,184,0.09)';
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(cw - padRight, y);
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 6.5px monospace';
      ctx.fillText(`${db}`, 2, y + 2);
    });

    CH_15_EQ_FREQS.forEach((f, idx) => {
      const x = xForNode(idx);
      ctx.strokeStyle = 'rgba(148,163,184,0.08)';
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, ch - padBot);
      ctx.stroke();
      if (idx % 2 === 0 || idx === 14) {
        ctx.fillStyle = '#94a3b8';
        ctx.font = '600 6.5px monospace';
        ctx.fillText(f >= 1000 ? `${f / 1000}k` : String(f), x - 6, ch - 2);
      }
    });

    const pts = gains.map((g, idx) => ({ x: xForNode(idx), y: yFromDb(g) }));
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(padLeft, yFromDb(gains[0]));
    ctx.lineTo(pts[0].x, pts[0].y);
    for (let i = 0; i < pts.length - 1; i++) {
      const xc = (pts[i].x + pts[i + 1].x) / 2;
      const yc = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.lineTo(cw - padRight, yFromDb(gains[14]));
    ctx.strokeStyle = curSelCh.eqOn ? '#2dd4bf' : '#64748b';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.restore();

    pts.forEach((p, idx) => {
      const col = CH_15_NODE_COLORS[idx];
      const isSel = idx === selNodeIdx;
      ctx.beginPath();
      ctx.arc(p.x, p.y, isSel ? 8 : 6.8, 0, Math.PI * 2);
      ctx.fillStyle = '#090d14';
      ctx.fill();
      ctx.lineWidth = isSel ? 2.2 : 1.7;
      ctx.strokeStyle = col;
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 7px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(idx + 1), p.x, p.y + 0.5);
    });
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  };

  useEffect(() => {
    const els = [proqCanvasRef.current, panel2Eq15CanvasRef.current, bottom15CanvasRef.current].filter(
      Boolean,
    ) as HTMLCanvasElement[];
    if (els.length === 0 || typeof ResizeObserver === 'undefined') return;
    let resizeRaf = 0;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const target = entry.target as HTMLCanvasElement;
        cvsSizeMapRef.current.set(target, { w: entry.contentRect.width, h: entry.contentRect.height });
      }
      idleSettledRef.current = false;
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        drawProQ();
        drawPanel2Eq15();
        drawBottom15Or31Eq();
      });
    });
    els.forEach((el) => ro.observe(el));
    return () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      ro.disconnect();
    };
  }, []);

  useEffect(() => {
    idleSettledRef.current = false;
    drawProQ();
    drawPanel2Eq15();
    drawBottom15Or31Eq();
  }, [
    proQBands,
    selectedProQIdx,
    selectedChannel,
    geqBands,
    geqActive,
    roomEqActive,
    topRightMode,
    rtaSource,
    rtaStyle,
    rtaSpeed,
    showProblems,
    showBandsOverlay,
    showSplitGhost,
    spotFreqHz,
    rtaHoldOn,
    showBottomRta,
    bottomRightMode,
    selected15Idx,
    hudBandQ,
  ]);

  useEffect(() => {
    let lastTp = '';
    let lastLufs = '';
    let lastCorr = '';
    let lastCorrColor = '';
    let lastLimText = '';
    let lastLimColor = '';
    let lastClipWritten: boolean | null = null;
    let lastLvlL = -1;
    let lastLvlR = -1;
    let lastPeakTxt = '';

    registerTick((info) => {
      if (tpRef.current && info.tpDb !== lastTp) {
        lastTp = info.tpDb;
        tpRef.current.textContent = info.tpDb;
      }
      if (lufsRef.current && info.lufsStr !== lastLufs) {
        lastLufs = info.lufsStr;
        lufsRef.current.textContent = info.lufsStr;
      }
      const grVal = info.masterGrDb ?? 0;
      lastLimGrRef.current = grVal;
      if (limGrRef.current) {
        const limTxt = `${grVal <= -0.1 ? grVal.toFixed(1) : '0.0'}dB`;
        const limCol = grVal <= -4 ? '#fb7185' : grVal <= -0.2 ? '#fbbf24' : '#64748b';
        if (limTxt !== lastLimText) {
          lastLimText = limTxt;
          limGrRef.current.textContent = limTxt;
        }
        if (limCol !== lastLimColor) {
          lastLimColor = limCol;
          limGrRef.current.style.color = limCol;
        }
      }
      if (corrRef.current) {
        const corrText = `${info.phaseCorr >= 0 ? '+' : ''}${info.phaseCorr.toFixed(2)}`;
        const corrColor =
          info.phaseCorr < 0 ? '#f87171' : info.phaseCorr < 0.35 ? '#fbbf24' : '#34d399';
        if (corrText !== lastCorr) {
          lastCorr = corrText;
          corrRef.current.textContent = corrText;
        }
        if (corrColor !== lastCorrColor) {
          lastCorrColor = corrColor;
          corrRef.current.style.color = corrColor;
        }
      }
      if (info.isClip && !clipLatchRef.current) {
        clipLatchRef.current = true;
      }
      if (clipBadgeRef.current && lastClipWritten !== clipLatchRef.current) {
        const latched = clipLatchRef.current;
        lastClipWritten = latched;
        clipBadgeRef.current.style.opacity = latched ? '1' : '0.28';
        clipBadgeRef.current.style.backgroundColor = latched ? '#dc2626' : '#0f172a';
        clipBadgeRef.current.style.color = latched ? '#ffffff' : '#64748b';
        clipBadgeRef.current.style.borderColor = latched ? '#f87171' : '#334155';
      }
      const mLvlL = Math.max(4, Math.min(100, Math.round(info.masterLPct ?? info.masterLevelPct)));
      const mLvlR = Math.max(4, Math.min(100, Math.round(info.masterRPct ?? info.masterLevelPct)));
      if (homeLevelLRef.current && mLvlL !== lastLvlL) {
        lastLvlL = mLvlL;
        homeLevelLRef.current.style.height = `${mLvlL}%`;
      }
      if (homeLevelRRef.current && mLvlR !== lastLvlR) {
        lastLvlR = mLvlR;
        homeLevelRRef.current.style.height = `${mLvlR}%`;
      }
      const peakShort = info.tpDb.replace(' dBTP', '');
      if (homePeakRef.current && peakShort !== lastPeakTxt) {
        lastPeakTxt = peakShort;
        homePeakRef.current.textContent = peakShort;
      }
      if (homeRmsRef.current && homeRmsRef.current.textContent !== info.lufsStr) {
        homeRmsRef.current.textContent = info.lufsStr;
      }

      if (audioEngine.isAudioRunning) {
        idleSettledRef.current = false;
        drawProQ();
        if (propsRef.current.showBottomRta) {
          drawPanel2Eq15();
        }
      } else if (!idleSettledRef.current) {
        idleSettledRef.current = true;
        drawProQ();
        drawPanel2Eq15();
      }

      if (compGateTickRef.current) {
        compGateTickRef.current(info);
      }
    });
    return () => registerTick(null);
  }, [registerTick]);

  const handleProQPointer = (e: React.PointerEvent<HTMLCanvasElement>, isDown: boolean) => {
    if (topRightMode !== 'room_rta') return;
    const cvs = proqCanvasRef.current;
    if (!cvs) return;
    const rect = cvs.getBoundingClientRect();
    const padL = 8;
    const padR = 42;
    const padT = 10;
    const padB = 18;
    const plotW = Math.max(20, rect.width - padL - padR);
    const plotH = Math.max(20, rect.height - padT - padB);
    const px = Math.max(0, Math.min(plotW, e.clientX - rect.left - padL));
    const py = Math.max(0, Math.min(plotH, e.clientY - rect.top - padT));
    const freq = Math.max(20, Math.min(20000, 15 * Math.pow(24000 / 15, px / plotW)));
    const srcModeForDrag = rtaSource;
    const eqZeroY = plotH * 0.42;
    const eqSpanDb = eqRangeDb * 1.18;
    const eqScale = (plotH * 0.44) / eqSpanDb;
    let targetBandIdx = dragProQBandIdxRef.current ?? selectedProQIdx;
    if (isDown) {
      dragProQRef.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      let closestIdx = selectedProQIdx;
      let bestDist = 1e9;
      proQBands.forEach((b, idx) => {
        const bx = ((Math.log10(b.freq) - Math.log10(15)) / Math.log10(24000 / 15)) * plotW;
        const d = Math.abs(bx - px);
        if (d < bestDist) {
          bestDist = d;
          closestIdx = idx;
        }
      });
      targetBandIdx = closestIdx;
      dragProQBandIdxRef.current = closestIdx;
      onSelectProQBand(closestIdx);
    }
    if (isDown || dragProQRef.current) {
      setSpotFreqHz(Number(freq.toFixed(1)));
      const band15Idx = findNearest15BandIndex(freq, CH_15_EQ_FREQS);
      setSelected15Idx(band15Idx);
      const geqIdx = Math.max(
        0,
        Math.min(30, Math.round(((Math.log10(Math.max(20, Math.min(20000, freq))) - Math.log10(20)) / 3) * 30)),
      );
      onSelectGeqBand(geqIdx);
      if (roomEqActive && proQBands[targetBandIdx]) {
        const band = proQBands[targetBandIdx];
        const gainRaw = (eqZeroY - py) / eqScale;
        const gain = Math.max(-15, Math.min(15, Math.round(gainRaw * 2) / 2));
        onUpdateProQBand(targetBandIdx, {
          freq: Math.round(freq),
          ...(band.type !== 'hpf' ? { gain } : {}),
        });
      } else if (srcModeForDrag === 'ch' && showBandsOverlay) {
        const gainRaw = (eqZeroY - py) / eqScale;
        const gain = Math.max(-15, Math.min(15, Math.round(gainRaw * 2) / 2));
        onUpdateCh15Band(selectedChannel.id, band15Idx, gain);
      }
    }
  };

  const handlePanel2Pointer = (e: React.PointerEvent<HTMLCanvasElement>, isDown: boolean) => {
    const cvs = panel2Eq15CanvasRef.current;
    if (!cvs) return;
    const rect = cvs.getBoundingClientRect();
    const padL = 26;
    const padR = 8;
    const padT = 8;
    const padB = 14;
    const plotW = Math.max(20, rect.width - padL - padR);
    const plotH = Math.max(20, rect.height - padT - padB);
    const px = Math.max(0, Math.min(plotW, e.clientX - rect.left - padL));
    const py = Math.max(0, Math.min(plotH, e.clientY - rect.top - padT));
    const gain = Math.max(-15, Math.min(15, Math.round((15 - (py / plotH) * 30) * 2) / 2));

    if (isDown) {
      const bandIdx = Math.max(0, Math.min(14, Math.floor((px / plotW) * 15)));
      dragPanel2IdxRef.current = bandIdx;
      setSelected15Idx(bandIdx);
      e.currentTarget.setPointerCapture(e.pointerId);
      onUpdateCh15Band(selectedChannel.id, bandIdx, gain);
    } else if (dragPanel2IdxRef.current !== null) {
      onUpdateCh15Band(selectedChannel.id, dragPanel2IdxRef.current, gain);
    }
  };

  const handleBottomPointer = (e: React.PointerEvent<HTMLCanvasElement>, isDown: boolean) => {
    const cvs = bottom15CanvasRef.current;
    if (!cvs) return;
    const rect = cvs.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width - 1, e.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));

    if (bottomRightMode === 'geq31') {
      if (isDown) {
        dragGeqRef.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      if (isDown || dragGeqRef.current) {
        const idx = Math.max(0, Math.min(30, Math.floor((x / rect.width) * 31)));
        const midY = rect.height * 0.48;
        const db = Math.max(-15, Math.min(15, Math.round((((midY - y) / (rect.height * 0.36)) * 15) * 2) / 2));
        onSelectGeqBand(idx);
        onUpdateGeqBand(idx, db);
      }
      return;
    }

    const padLeft = 26;
    const padRight = 10;
    const padTop = 8;
    const padBot = 13;
    const plotW = Math.max(20, rect.width - padLeft - padRight);
    const plotH = Math.max(20, rect.height - padTop - padBot);
    const dbRaw = 8 - ((y - padTop) / plotH) * 28;
    const db = Math.max(-18, Math.min(6, Math.round(dbRaw * 2) / 2));

    if (isDown) {
      let bestIdx = 0;
      let bestDist = 1e9;
      for (let i = 0; i < 15; i++) {
        const nx = padLeft + ((i + 0.35) / 15.2) * plotW;
        const d = Math.abs(nx - x);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      drag15IdxRef.current = bestIdx;
      setSelected15Idx(bestIdx);
      e.currentTarget.setPointerCapture(e.pointerId);
      onUpdateCh15Band(selectedChannel.id, bestIdx, db);
    } else if (drag15IdxRef.current !== null) {
      onUpdateCh15Band(selectedChannel.id, drag15IdxRef.current, db);
    }
  };

  const cur15Gain = (selectedChannel.eq15Gains && selectedChannel.eq15Gains[selected15Idx]) ?? 0;

  return (
    <div className="meters-home-shell">
      {/* FULL-WIDTH MAIN LCD: Hero Room EQ / Live RTA (Top) + Split Panel 2 & Panel 3 (Bottom) */}
      <div className="meters-home-right-col">
        {/* Top Hero EQ Panel 1 — Pro-Q 4 Warm Charcoal Studio Style */}
        <div
          className="studio-lcd-panel flex-1 min-h-0 overflow-hidden !p-0 flex flex-col border-[#323036]"
          style={{ background: 'linear-gradient(180deg, #1b1a1e 0%, #141316 100%)' }}
        >
          {/* Minimalist Pro-Q 4 Top Header Bar */}
          <div className="flex items-center justify-between gap-2 px-2.5 py-1 border-b border-white/[0.06] bg-gradient-to-b from-[#252329] to-[#1a191d] shrink-0">
            {/* Left: HTNproX Pro•Q4 Brand + A/B Compare */}
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[11px] font-extrabold tracking-tight text-neutral-100 whitespace-nowrap leading-none">
                HTNproX <span className="text-amber-300 font-black">Pro•Q</span>
                <sup className="text-[7px] text-amber-200 ml-0.5">4</sup>
              </span>
              <button
                type="button"
                onClick={() => setAbCompareSlot((s) => (s === 'A' ? 'B' : 'A'))}
                className="px-1.5 py-0.5 rounded bg-black/40 border border-white/10 text-[6.5px] font-mono-tech font-bold text-neutral-300 hover:text-white cursor-pointer"
                title="Chuyển nhanh cấu hình so sánh A / B"
              >
                <span className={abCompareSlot === 'A' ? 'text-amber-300' : 'text-neutral-500'}>A</span>
                <span className="text-neutral-600 mx-0.5">/</span>
                <span className={abCompareSlot === 'B' ? 'text-amber-300' : 'text-neutral-500'}>B</span>
              </button>
              <button
                type="button"
                onClick={() => onResetCh15Flat(selectedChannel.id)}
                title="Đưa toàn bộ EQ kênh về phẳng 0 dB"
                className="text-[6.5px] font-bold text-neutral-400 hover:text-neutral-100 cursor-pointer"
              >
                FLAT
              </button>
            </div>

            {/* Center: Channel Preset Stepper */}
            <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-black/30 border border-white/[0.06] text-[7.5px] font-semibold text-neutral-200">
              <button
                type="button"
                onClick={() => onSelectChannel(Math.max(1, selectedChannel.id - 1))}
                className="text-neutral-500 hover:text-white cursor-pointer px-0.5"
                aria-label="Kênh trước"
              >
                ‹
              </button>
              <span className="w-1.5 h-1.5 rounded-full bg-lime-400 shrink-0" />
              <span className="truncate max-w-[140px]">
                {selectedChannel.code} · {selectedChannel.name}
              </span>
              <button
                type="button"
                onClick={() => onSelectChannel(Math.min(32, selectedChannel.id + 1))}
                className="text-neutral-500 hover:text-white cursor-pointer px-0.5"
                aria-label="Kênh sau"
              >
                ›
              </button>
            </div>

            {/* Right: Live Telemetry + Yellow 12 dB Range Pill */}
            <div className="flex items-center gap-2 text-[6.5px] font-mono-tech shrink-0">
              <span
                ref={clipBadgeRef}
                onClick={() => {
                  clipLatchRef.current = false;
                }}
                title="Nhấn để xóa cảnh báo CLIP"
                className="px-1 py-0.2 rounded border text-[6px] font-extrabold tracking-wider cursor-pointer"
                style={{ opacity: 0.28, backgroundColor: '#0f172a', color: '#64748b', borderColor: '#334155' }}
              >
                CLIP
              </span>
              <span className="hidden md:inline text-neutral-400" title="Master Limiter Gain Reduction">
                LIM <span ref={limGrRef} className="text-neutral-200 font-bold">0.0dB</span>
              </span>
              <span className="hidden lg:inline text-neutral-400" title="Tương quan pha Stereo L/R">
                Φ <span ref={corrRef} className="text-lime-400 font-bold">+1.00</span>
              </span>
              <span className="text-lime-300/90">
                <span ref={tpRef}>-14.2 dBTP</span>
              </span>
              <span className="hidden sm:inline text-neutral-300">
                <span ref={lufsRef}>-16.4</span>
              </span>
              <button
                type="button"
                onClick={() =>
                  setEqRangeDb((r) => (r === 6 ? 12 : r === 12 ? 18 : r === 18 ? 30 : 6))
                }
                title="Đổi biên độ hiển thị dB (±6 / ±12 / ±18 / ±30 dB)"
                className="px-1.5 py-0.5 rounded bg-amber-400/15 border border-amber-400/60 text-amber-300 font-extrabold text-[7px] hover:bg-amber-400/25 cursor-pointer tabular-nums"
              >
                {eqRangeDb} dB
              </button>
            </div>
          </div>

          {/* Main Pro-Q 4 Canvas + Floating Curved Controller + Slim Neon Stereo Meter Rail */}
          <div className="flex-1 min-h-0 flex relative">
            <div className="flex-1 min-w-0 min-h-0 relative">
              <canvas
                ref={proqCanvasRef}
                data-testid="proq-canvas"
                className="w-full h-full block cursor-crosshair"
                onPointerDown={(e) => handleProQPointer(e, true)}
                onPointerMove={(e) => handleProQPointer(e, false)}
                onPointerUp={() => {
                  dragProQRef.current = false;
                  dragProQBandIdxRef.current = null;
                }}
                onPointerCancel={() => {
                  dragProQRef.current = false;
                  dragProQBandIdxRef.current = null;
                }}
                onWheel={(e) => {
                  if (topRightMode !== 'room_rta') return;
                  e.preventDefault();
                  setHudBandQ((q) => Math.max(0.4, Math.min(8.0, Math.round((q + (e.deltaY < 0 ? 0.2 : -0.2)) * 10) / 10)));
                }}
              />

              {/* Centered Floating Sculpted Pro-Q 4 Knob HUD */}
              {hudOpen && topRightMode === 'room_rta' && (() => {
                const SHAPES = ['Bell', 'Low Cut', 'Low Shelf', 'High Shelf', 'High Cut'] as const;
                const activeFreq = CH_15_EQ_FREQS[selected15Idx] || 1000;
                const activeNotches = (selectedChannel.fbeNotches || []).filter((n) => n.active);
                const dynTel = audioEngine.getChannelDynTelemetry(selectedChannel.id);
                return (
                  <div className="pointer-events-none absolute inset-x-0 bottom-5 flex justify-center px-2 z-10">
                    <ProQ4FloatingHud
                      eqOn={selectedChannel.eqOn}
                      onToggleEqOn={() =>
                        onUpdateChannel?.(selectedChannel.id, { eqOn: !selectedChannel.eqOn })
                      }
                      bandIndex={selected15Idx}
                      bandCount={15}
                      onStepBand={(d) => setSelected15Idx((i) => Math.max(0, Math.min(14, i + d)))}
                      bandLabel={`Band ${selected15Idx + 1} · ${formatHzCompact(activeFreq)}Hz`}
                      shapeLabel={SHAPES[eqShapeIdx % SHAPES.length]}
                      onCycleShape={() => {
                        const nextIdx = (eqShapeIdx + 1) % SHAPES.length;
                        setEqShapeIdx(nextIdx);
                        if (SHAPES[nextIdx] === 'Low Cut') {
                          onUpdateChannel?.(selectedChannel.id, { hpfOn: true });
                        } else if (SHAPES[nextIdx] === 'High Cut') {
                          onUpdateChannel?.(selectedChannel.id, { lpfOn: true });
                        }
                      }}
                      freqHz={activeFreq}
                      gainDb={cur15Gain}
                      qVal={hudBandQ}
                      rangeDb={eqRangeDb}
                      dynEqOn={Boolean(selectedChannel.dynEqOn)}
                      dynGrDb={dynTel.dynEqGrDb}
                      fbeActive={Boolean(selectedChannel.fbeActive)}
                      activeNotchCount={activeNotches.length}
                      noteLabel={freqToMusicalNote(activeFreq)}
                      onChangeFreqNorm={(dn) => {
                        if (Math.abs(dn) < 0.015) return;
                        setSelected15Idx((i) => Math.max(0, Math.min(14, i + (dn > 0 ? 1 : -1))));
                      }}
                      onResetFreq={() => setSelected15Idx(8)}
                      onChangeGainDb={(g) => onUpdateCh15Band(selectedChannel.id, selected15Idx, g)}
                      onChangeQ={(q) => setHudBandQ(q)}
                      onToggleDynEq={() =>
                        onUpdateChannel?.(selectedChannel.id, {
                          dynEqOn: !selectedChannel.dynEqOn,
                          dynEqFreq: selectedChannel.dynEqFreq ?? activeFreq,
                        })
                      }
                      onToggleFbe={() => onToggleChannelFbe?.(selectedChannel.id)}
                      onScanFbe={() => onScanFbeChannel?.(selectedChannel.id, 'fbe')}
                      onClearNotches={() => onClearFbeNotches?.(selectedChannel.id)}
                      onResetFlat={() => onResetCh15Flat(selectedChannel.id)}
                    />
                  </div>
                );
              })()}
            </div>

            {/* Far-Right Slim Dual Neon Lime-Green Stereo Output Meter matching Pro-Q 4 */}
            <div className="w-[34px] shrink-0 bg-[#121115] border-l border-white/[0.06] py-1.5 px-1 flex flex-col items-center justify-between gap-1">
              <div className="text-[5.5px] font-mono-tech text-neutral-500">0</div>
              <div className="flex-1 flex items-center justify-center gap-1 w-full min-h-0">
                <div className="w-[5px] h-full bg-[#09080b] rounded-full overflow-hidden flex flex-col justify-end border border-white/[0.05]">
                  <div
                    ref={homeLevelLRef}
                    className="w-full rounded-full"
                    style={{
                      height: '32%',
                      background: 'linear-gradient(to top, #65a30d 0%, #a3e635 65%, #facc15 88%, #ef4444 100%)',
                    }}
                  />
                </div>
                <div className="w-[5px] h-full bg-[#09080b] rounded-full overflow-hidden flex flex-col justify-end border border-white/[0.05]">
                  <div
                    ref={homeLevelRRef}
                    className="w-full rounded-full"
                    style={{
                      height: '30%',
                      background: 'linear-gradient(to top, #65a30d 0%, #a3e635 65%, #facc15 88%, #ef4444 100%)',
                    }}
                  />
                </div>
              </div>
              <div className="flex flex-col items-center gap-0.5 text-[5.5px] font-mono-tech leading-none">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateChannel &&
                    onUpdateChannel(selectedChannel.id, { phantom48v: !selectedChannel.phantom48v })
                  }
                  className={`px-1 rounded text-[5px] font-extrabold border cursor-pointer ${
                    selectedChannel.phantom48v
                      ? 'bg-rose-600 border-rose-400 text-white'
                      : 'bg-neutral-900 border-neutral-700 text-neutral-500'
                  }`}
                >
                  48V
                </button>
                <span ref={homePeakRef} className="text-lime-300 font-bold tabular-nums">
                  -14
                </span>
                <span ref={homeRmsRef} className="text-neutral-500 tabular-nums hidden">
                  -43
                </span>
              </div>
            </div>
          </div>

          {/* Slim Pro-Q 4 Bottom Status Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1 border-t border-white/[0.06] bg-[#141317] text-[6.8px] font-mono-tech shrink-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() =>
                  setPhaseMode((m) => (m === 'Natural Phase' ? 'Zero Latency' : 'Natural Phase'))
                }
                className="text-neutral-300 hover:text-white font-semibold cursor-pointer"
                title="Chế độ pha xử lý EQ"
              >
                {phaseMode}
              </button>
              <span className="text-neutral-600">·</span>
              <button
                type="button"
                onClick={() =>
                  setRtaSpeed((s) => (s === 'fast' ? 'med' : s === 'med' ? 'slow' : 'fast'))
                }
                className="text-amber-300/90 hover:text-amber-200 font-bold cursor-pointer"
              >
                {rtaSpeed === 'fast' ? 'High' : rtaSpeed === 'med' ? 'Med' : 'Smooth'}
              </button>
              <div className="flex items-center gap-0.5 ml-1 bg-black/40 border border-white/[0.07] rounded px-0.5 py-0.2">
                {(
                  [
                    ['room_rta', 'RTA'],
                    ['ir_phase', 'IR/PHA'],
                    ['vectorscope', 'VEC'],
                  ] as const
                ).map(([modeId, label]) => (
                  <button
                    key={modeId}
                    type="button"
                    onClick={() => setTopRightMode(modeId)}
                    aria-pressed={topRightMode === modeId}
                    className={`px-1 py-0.2 rounded text-[6px] font-extrabold cursor-pointer ${
                      topRightMode === modeId ? 'bg-amber-400/20 text-amber-200' : 'text-neutral-500 hover:text-neutral-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {onToggleRoomEq && (
                <button
                  type="button"
                  onClick={onToggleRoomEq}
                  aria-pressed={roomEqActive}
                  className={`px-1.5 py-0.2 rounded border text-[6px] font-bold cursor-pointer ${
                    roomEqActive
                      ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                      : 'border-white/[0.08] text-neutral-400 hover:text-white'
                  }`}
                >
                  ROOM EQ
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowSplitGhost((v) => !v)}
                className={`px-1 py-0.2 rounded text-[6px] font-bold cursor-pointer ${
                  showSplitGhost ? 'text-purple-300' : 'text-neutral-500'
                }`}
              >
                DYN
              </button>
              <button
                type="button"
                onClick={() => setHudOpen((v) => !v)}
                className={`px-1 py-0.2 rounded border text-[6px] font-bold cursor-pointer ${
                  hudOpen ? 'border-white/20 text-white' : 'border-white/[0.06] text-neutral-500'
                }`}
                title="Ẩn/Hiện bảng núm xoay nổi Pro-Q 4"
              >
                HUD
              </button>
            </div>

            <div className="flex items-center gap-1.5 text-neutral-300">
              <span className="w-1.5 h-1.5 rounded-full bg-lime-400" />
              <span className="font-bold">{selectedChannel.name}</span>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setRtaSource((s) => (s === 'ch' ? 'post' : s === 'post' ? 'pre' : 'ch'))}
                className="text-neutral-300 hover:text-white cursor-pointer"
                title="Chuyển nguồn phổ Analyzer (CH / Post / Pre)"
              >
                Analyzer:{' '}
                <span className="text-neutral-100 font-bold">
                  {rtaSource === 'ch' ? 'Pre+Post' : rtaSource === 'post' ? 'Main Post' : 'Main Pre'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setRtaStyle((s) => (s === 'dual' ? 'bars' : 'dual'))}
                className="text-neutral-400 hover:text-white cursor-pointer"
              >
                {rtaStyle === 'bars' ? 'Bars' : 'Curve'}
              </button>
              <button
                type="button"
                onClick={() => setRtaHoldOn((v) => !v)}
                className={`cursor-pointer font-bold ${rtaHoldOn ? 'text-amber-300' : 'text-neutral-500'}`}
              >
                HOLD
              </button>
              <button
                type="button"
                onClick={() => setShowProblems((v) => !v)}
                className={`cursor-pointer font-bold ${showProblems ? 'text-amber-200' : 'text-neutral-500'}`}
              >
                PEAKS
              </button>
              <span className="text-neutral-400 tabular-nums">
                100% · {selectedChannel.gain >= 0 ? '+' : ''}
                {selectedChannel.gain.toFixed(1)} dB
              </span>
            </div>
          </div>

          {/* Compact active FBE notch chips when feedback notches are captured for selected CH */}
          {Array.isArray(selectedChannel.fbeNotches) && selectedChannel.fbeNotches.some((n) => n.active) && (
            <div className="mt-0.5 flex items-center gap-1 overflow-x-auto no-scrollbar px-0.5 shrink-0">
              <span className="text-[6.5px] font-extrabold text-rose-300 whitespace-nowrap shrink-0">
                NOTCH {selectedChannel.code}:
              </span>
              {selectedChannel.fbeNotches.map((n, idx) => {
                if (!n.active) return null;
                return (
                  <button
                    key={`${n.freq}-${idx}`}
                    type="button"
                    onClick={() => onToggleFbeNotch?.(selectedChannel.id, idx)}
                    title="Nhấn để tắt/bật lại notch này"
                    className="px-1.5 py-0.2 rounded border border-rose-500/50 bg-rose-950/60 text-rose-200 text-[6.5px] font-mono-tech font-bold whitespace-nowrap shrink-0 cursor-pointer hover:border-white"
                  >
                    {formatHzCompact(n.freq)}Hz {n.gain.toFixed(1)}dB ×
                  </button>
                );
              })}
              {lastFbeEvent && (
                <span className="text-[6.5px] text-slate-400 truncate ml-auto">{lastFbeEvent}</span>
              )}
            </div>
          )}
        </div>

        {/* Bottom Split Row: Panel 2 (15-Band Input CH EQ) + Panel 3 (31-Band Master GEQ / 15-Node) */}
        <div className="meters-home-bottom-split">
          {/* PANEL 2: 15-BAND INPUT CHANNEL EQ */}
          <div className="studio-lcd-panel">
            <div className="flex flex-wrap items-center justify-between gap-1 mb-0.5">
              <div className="flex items-center gap-1 min-w-0">
                <span className="text-[7.5px] font-extrabold text-sky-300 uppercase truncate">
                  PANEL 2: 15-BAND CH EQ ({selectedChannel.code})
                </span>
                {onUpdateChannel && (
                  <button
                    type="button"
                    onClick={() => onUpdateChannel(selectedChannel.id, { eqOn: !selectedChannel.eqOn })}
                    aria-pressed={selectedChannel.eqOn}
                    className={`hw-btn px-1 py-0.5 rounded text-[6px] font-extrabold ${
                      selectedChannel.eqOn ? 'active-green' : 'text-slate-400'
                    }`}
                  >
                    {selectedChannel.eqOn ? 'ON' : 'BYP'}
                  </button>
                )}
                {selectedChannel.fbeActive && (
                  <span className="px-1 py-0.2 rounded bg-amber-500/20 border border-amber-400/60 text-amber-300 text-[5.5px] font-extrabold">
                    FBE
                  </span>
                )}
                {selectedChannel.vocalAssistActive && (
                  <span className="px-1 py-0.2 rounded bg-emerald-500/20 border border-emerald-400/60 text-emerald-300 text-[5.5px] font-extrabold">
                    VOX
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 text-[6.5px] font-mono-tech shrink-0">
                <span className="text-amber-300">
                  B{selected15Idx + 1}:{formatHzCompact(CH_15_EQ_FREQS[selected15Idx])}Hz{' '}
                  {cur15Gain >= 0 ? '+' : ''}
                  {cur15Gain.toFixed(1)}dB
                </span>
                <button
                  type="button"
                  onClick={() => onResetCh15Flat(selectedChannel.id)}
                  className="hw-btn px-1 py-0.5 rounded text-[6px] font-extrabold text-rose-300"
                >
                  FLAT
                </button>
              </div>
            </div>
            <canvas
              ref={panel2Eq15CanvasRef}
              data-testid="panel2-eq15-canvas"
              className="w-full flex-1 min-h-0 rounded border border-slate-800 cursor-crosshair"
              onPointerDown={(e) => handlePanel2Pointer(e, true)}
              onPointerMove={(e) => handlePanel2Pointer(e, false)}
              onPointerUp={() => {
                dragPanel2IdxRef.current = null;
              }}
              onWheel={(e) => {
                e.preventDefault();
                const delta = e.deltaY < 0 ? 0.5 : -0.5;
                const nextDb = Math.max(-15, Math.min(15, Math.round((cur15Gain + delta) * 2) / 2));
                onUpdateCh15Band(selectedChannel.id, selected15Idx, nextDb);
              }}
            />
          </div>

          {/* PANEL 3: COMP/GATE TRANSFER CURVE + RTA */}
          <div className="studio-lcd-panel p-0.5 overflow-hidden flex flex-col min-h-0">
            <CompGateTransferView
              compact
              channels={channels}
              selectedChannel={selectedChannel}
              onSelectChannel={onSelectChannel}
              onUpdateChannel={onUpdateChannel}
              registerTick={(cb) => {
                compGateTickRef.current = cb;
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
