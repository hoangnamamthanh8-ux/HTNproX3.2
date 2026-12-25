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
  proQBands,
  selectedProQIdx,
  selectedChannel,
  onSelectProQBand,
  onUpdateProQBand,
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
  const [hudBandQ, setHudBandQ] = useState<number>(1.0);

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
  const smoothBars31Ref = useRef<number[]>(new Array(31).fill(0.03));
  const peakBars31Ref = useRef<number[]>(new Array(31).fill(0.03));
  const bottomRtaRef = useRef<number[]>(new Array(64).fill(0.04));
  const spec96BufRef = useRef<number[]>(new Array(96).fill(0));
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

    const bg = ctx.createLinearGradient(0, 0, 0, ch);
    bg.addColorStop(0, '#070c16');
    bg.addColorStop(0.55, '#050a14');
    bg.addColorStop(1, '#04070e');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);

    const padL = 28;
    const padR = 8;
    const padT = 13;
    const padB = 13;
    const plotW = cw - padL - padR;
    const plotH = ch - padT - padB;
    const minDb = -90;
    const maxDb = 6;
    const eqZeroY = padT + plotH * 0.5;
    const eqHalfSpan = plotH * 0.44;
    const yFromEqDb = (db: number) => eqZeroY - (Math.max(-18, Math.min(18, db)) / 18) * eqHalfSpan;

    const xFromFreq = (f: number) =>
      padL + ((Math.log10(Math.max(20, Math.min(24000, f))) - Math.log10(20)) / Math.log10(24000 / 20)) * plotW;
    const yFromDb = (db: number) =>
      padT + ((maxDb - Math.max(minDb, Math.min(maxDb, db))) / (maxDb - minDb)) * plotH;

    // Subtle vertical rainbow glow curtains behind active 15-band nodes (Image 1 aesthetic)
    const glowGains = propsRef.current.selectedChannel.eq15Gains || [];
    for (let gi = 0; gi < CH_15_EQ_FREQS.length; gi++) {
      const col = CH_15_NODE_COLORS[gi % CH_15_NODE_COLORS.length];
      const gx = xFromFreq(CH_15_EQ_FREQS[gi]);
      const gAbs = Math.abs(glowGains[gi] ?? 0);
      const alpha = gi === propsRef.current.selected15Idx ? 0.14 : Math.min(0.11, 0.025 + gAbs * 0.008);
      const rg = ctx.createRadialGradient(gx, eqZeroY, 4, gx, eqZeroY, Math.max(36, plotW * 0.07));
      rg.addColorStop(0, `${col}${Math.round(alpha * 255).toString(16).padStart(2, '0')}`);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(padL, padT, plotW, plotH);
    }

    // Horizontal EQ dB grid (+18 .. -18 matching Image 1)
    [18, 12, 6, 0, -6, -12, -18].forEach((db) => {
      const y = yFromEqDb(db);
      ctx.strokeStyle = db === 0 ? 'rgba(248,250,252,0.28)' : 'rgba(148,163,184,0.09)';
      ctx.lineWidth = db === 0 ? 1.2 : 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(cw - padR, y);
      ctx.stroke();
      ctx.fillStyle = db === 0 ? '#e2e8f0' : '#94a3b8';
      ctx.font = '700 6.5px monospace';
      ctx.fillText(db > 0 ? `+${db}` : `${db}`, 3, y + 2);
    });

    // Vertical log frequency grid & labels across top
    [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].forEach((f) => {
      const x = xFromFreq(f);
      ctx.strokeStyle = 'rgba(148,163,184,0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, ch - padB);
      ctx.stroke();
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '700 6.5px monospace';
      const lbl = f >= 1000 ? `${f / 1000}k` : String(f);
      ctx.fillText(lbl, Math.min(cw - 18, Math.max(padL, x - 5)), 9);
    });

    // Frequency band label footer
    const zones: [string, number, number][] = [
      ['SUB', 20, 60],
      ['BASS', 60, 250],
      ['LOW MID', 250, 600],
      ['MID', 600, 2200],
      ['PRESENCE', 2200, 6000],
      ['AIR', 6000, 20000],
    ];
    zones.forEach(([lbl, f1, f2]) => {
      const x1 = xFromFreq(f1);
      const x2 = xFromFreq(f2);
      ctx.fillStyle = 'rgba(148,163,184,0.52)';
      ctx.font = '700 5.5px monospace';
      const tw = ctx.measureText(lbl).width;
      if (x2 - x1 > tw + 6) ctx.fillText(lbl, (x1 + x2) / 2 - tw / 2, ch - 3);
    });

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
    let bars31Spec: number[] | null = null;

    if (isRunning) {
      let fftBuf: Float32Array<ArrayBuffer> | null = null;
      let fftSize = 2048;
      if (srcMode === 'ch' && selChain) {
        selChain.analyser.getFloatFrequencyData(selChain.postFloatFft);
        fftBuf = selChain.postFloatFft;
        fftSize = selChain.analyser.fftSize;
      } else if (srcMode === 'pre' && audioEngine.masterPreAnalyser) {
        audioEngine.masterPreAnalyser.getFloatFrequencyData(audioEngine.masterPreFloatFft);
        fftBuf = audioEngine.masterPreFloatFft;
        fftSize = audioEngine.masterPreAnalyser.fftSize;
      } else if (audioEngine.masterAnalyser) {
        audioEngine.masterAnalyser.getFloatFrequencyData(audioEngine.masterFloatFft);
        fftBuf = audioEngine.masterFloatFft;
        fftSize = audioEngine.masterAnalyser.fftSize;
      }
      if (fftBuf) {
        activeSpec = computeLogRtaSpectrum(fftBuf, sr, fftSize, N_RTA, 20, 24000, minDb, maxDb, spec96BufRef.current);
        bars31Spec = computeLogRtaSpectrum(fftBuf, sr, fftSize, 31, 20, 20000, minDb, maxDb, spec31BufRef.current);
      }
    }

    const atkAlpha = speedMode === 'fast' ? 0.78 : speedMode === 'slow' ? 0.32 : 0.56;
    const relDecay = speedMode === 'fast' ? 0.76 : speedMode === 'slow' ? 0.92 : 0.85;
    const peakFalloff = speedMode === 'fast' ? 0.986 : speedMode === 'slow' ? 0.997 : 0.993;

    for (let i = 0; i < N_RTA; i++) {
      const target = activeSpec ? activeSpec[i] : 0.025;
      const prev = smoothRtaRef.current[i] || 0;
      const sm = target > prev ? prev + (target - prev) * atkAlpha : Math.max(0.025, prev * relDecay);
      smoothRtaRef.current[i] = sm;
      peakHoldRef.current[i] = holdOn ? Math.max(sm, (peakHoldRef.current[i] || 0) * peakFalloff) : sm;
    }

    for (let i = 0; i < 31; i++) {
      const target = bars31Spec ? bars31Spec[i] : 0.025;
      const prev = smoothBars31Ref.current[i] || 0;
      const sm = target > prev ? prev + (target - prev) * atkAlpha : Math.max(0.025, prev * relDecay);
      smoothBars31Ref.current[i] = sm;
      peakBars31Ref.current[i] = holdOn ? Math.max(sm, (peakBars31Ref.current[i] || 0) * peakFalloff) : sm;
    }

    const botY = padT + plotH;

    // 1) Optional 31-Band 1/3-Octave Precision RTA Bars (when BARS or DUAL mode)
    if (styleMode === 'bars' || styleMode === 'dual') {
      const barStep = plotW / 31;
      const barW = Math.max(2, barStep - 2);
      const isDual = styleMode === 'dual';
      for (let i = 0; i < 31; i++) {
        const bx = padL + i * barStep + 1;
        const val = smoothBars31Ref.current[i] || 0;
        const bh = Math.max(1, val * plotH);
        const by = botY - bh;
        ctx.fillStyle = isDual
          ? 'rgba(56, 189, 248, 0.22)'
          : val > 0.82
            ? 'rgba(244, 63, 94, 0.82)'
            : val > 0.64
              ? 'rgba(245, 158, 11, 0.8)'
              : 'rgba(45, 212, 191, 0.72)';
        ctx.fillRect(bx, by, barW, bh);

        if (holdOn) {
          const py = botY - (peakBars31Ref.current[i] || 0) * plotH;
          ctx.fillStyle = isDual ? 'rgba(251, 191, 36, 0.75)' : '#fbbf24';
          ctx.fillRect(bx, py - 1, barW, 1.6);
        }
      }
    }

    // 2) Smooth Cubic Bezier Filled Real-Time Spectrum Wave (when WAVE or DUAL mode)
    if (styleMode === 'wave' || styleMode === 'dual') {
      const pts: { x: number; y: number }[] = [];
      for (let i = 0; i < N_RTA; i++) {
        pts.push({
          x: padL + (i / (N_RTA - 1)) * plotW,
          y: botY - smoothRtaRef.current[i] * plotH,
        });
      }

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(padL, botY);
      ctx.lineTo(pts[0].x, pts[0].y);
      for (let i = 0; i < pts.length - 1; i++) {
        const xc = (pts[i].x + pts[i + 1].x) * 0.5;
        const yc = (pts[i].y + pts[i + 1].y) * 0.5;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
      }
      ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
      ctx.lineTo(padL + plotW, botY);
      ctx.closePath();
      const specGrad = ctx.createLinearGradient(0, padT, 0, botY);
      specGrad.addColorStop(0, 'rgba(45, 212, 191, 0.46)');
      specGrad.addColorStop(0.55, 'rgba(20, 184, 166, 0.16)');
      specGrad.addColorStop(1, 'rgba(6, 10, 16, 0.04)');
      ctx.fillStyle = specGrad;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 0; i < pts.length - 1; i++) {
        const xc = (pts[i].x + pts[i + 1].x) * 0.5;
        const yc = (pts[i].y + pts[i + 1].y) * 0.5;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
      }
      ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
      ctx.strokeStyle = '#2dd4bf';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // True Peak-Hold Envelope Trace when HOLD is active
      if (holdOn && isRunning) {
        ctx.beginPath();
        for (let i = 0; i < N_RTA; i++) {
          const x = padL + (i / (N_RTA - 1)) * plotW;
          const y = botY - peakHoldRef.current[i] * plotH;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 3) Image-1 Rainbow Split EQ Curves + Numbered Circular Nodes + Amber "A" Split Nodes + White Composite Sum Curve
    if (showEqCurve) {
      const chGains =
        Array.isArray(selCh.eq15Gains) && selCh.eq15Gains.length === 15
          ? selCh.eq15Gains
          : new Array(15).fill(0);
      const selNodeIdx = propsRef.current.selected15Idx;
      const showGhost = propsRef.current.showSplitGhost;
      const activeNotches = (selCh.fbeNotches || []).filter((n) => n.active);

      // 3a) Individual glowing colored bell curves for non-flat bands (or active selected band)
      const qWidth = Math.max(0.18, Math.min(1.6, 0.9 / Math.max(0.5, propsRef.current.hudBandQ)));
      for (let bi = 0; bi < 15; bi++) {
        const gVal = chGains[bi] ?? 0;
        const col = CH_15_NODE_COLORS[bi % CH_15_NODE_COLORS.length];
        const f0 = CH_15_EQ_FREQS[bi];
        if (Math.abs(gVal) > 0.1 || bi === selNodeIdx) {
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(padL, eqZeroY);
          for (let px = 0; px <= plotW; px += 4) {
            const f = 20 * Math.pow(24000 / 20, px / plotW);
            const oct = Math.log2(f / f0);
            const val = gVal * Math.exp(-(oct * oct) / (2 * qWidth * qWidth));
            ctx.lineTo(padL + px, yFromEqDb(val));
          }
          ctx.lineTo(padL + plotW, eqZeroY);
          ctx.closePath();
          ctx.fillStyle = `${col}${bi === selNodeIdx ? '30' : '1d'}`;
          ctx.fill();

          ctx.beginPath();
          for (let px = 0; px <= plotW; px += 4) {
            const f = 20 * Math.pow(24000 / 20, px / plotW);
            const oct = Math.log2(f / f0);
            const val = gVal * Math.exp(-(oct * oct) / (2 * qWidth * qWidth));
            const y = yFromEqDb(val);
            if (px === 0) ctx.moveTo(padL + px, y);
            else ctx.lineTo(padL + px, y);
          }
          ctx.strokeStyle = col;
          ctx.lineWidth = bi === selNodeIdx ? 1.8 : 1.15;
          ctx.stroke();

          // Split Attack dashed orange curve (Image 1 signature style)
          if (showGhost && Math.abs(gVal) > 1.2) {
            const atkVal = gVal * 1.32;
            ctx.beginPath();
            for (let px = 0; px <= plotW; px += 4) {
              const f = 20 * Math.pow(24000 / 20, px / plotW);
              const oct = Math.log2(f / f0);
              const y = yFromEqDb(atkVal * Math.exp(-(oct * oct) / (2 * qWidth * 0.72 * (qWidth * 0.72))));
              if (px === 0) ctx.moveTo(padL + px, y);
              else ctx.lineTo(padL + px, y);
            }
            ctx.strokeStyle = 'rgba(251, 146, 60, 0.78)';
            ctx.lineWidth = 1.1;
            ctx.setLineDash([4, 3]);
            ctx.stroke();
            ctx.setLineDash([]);
          }
          ctx.restore();
        }
      }

      // 3b) Sharp Glowing Feedback Notch Spikes (for captured howling frequencies on selected CH)
      activeNotches.forEach((n) => {
        const nx = xFromFreq(n.freq);
        const ny = yFromEqDb(Math.max(-18, n.gain));
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(nx - 14, eqZeroY);
        ctx.quadraticCurveTo(nx - 4, eqZeroY, nx, Math.min(ch - padB - 2, ny + 4));
        ctx.quadraticCurveTo(nx + 4, eqZeroY, nx + 14, eqZeroY);
        ctx.strokeStyle = n.source === 'vocal' ? '#34d399' : '#38bdf8';
        ctx.lineWidth = 2;
        ctx.shadowColor = n.source === 'vocal' ? '#10b981' : '#0ea5e9';
        ctx.shadowBlur = 10;
        ctx.stroke();

        // Vertical laser indicator
        ctx.beginPath();
        ctx.moveTo(nx, padT);
        ctx.lineTo(nx, ch - padB);
        ctx.strokeStyle = n.source === 'vocal' ? 'rgba(52,211,153,0.4)' : 'rgba(244,63,94,0.45)';
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 2]);
        ctx.stroke();
        ctx.setLineDash([]);

        // Badge label with Hz + cut dB
        const tag = `${formatHzCompact(n.freq)} ${n.gain.toFixed(0)}dB`;
        ctx.font = '800 6.5px monospace';
        const tw = ctx.measureText(tag).width + 6;
        const bx = Math.min(cw - padR - tw, Math.max(padL, nx - tw / 2));
        const by = Math.min(ch - padB - 13, Math.max(padT + 2, ny - 13));
        ctx.shadowBlur = 0;
        ctx.fillStyle = n.source === 'vocal' ? 'rgba(6, 78, 59, 0.92)' : 'rgba(136, 19, 55, 0.92)';
        ctx.strokeStyle = n.source === 'vocal' ? '#34d399' : '#fb7185';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.roundRect(bx, by, tw, 11, 2.5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.fillText(tag, bx + 3, by + 8);
        ctx.restore();
      });

      // 3c) Crisp glowing white Composite EQ Curve (combined channel EQ + HPF/LPF + FBE notches)
      ctx.save();
      ctx.beginPath();
      for (let px = 0; px <= plotW; px += 3) {
        const f = 20 * Math.pow(24000 / 20, px / plotW);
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
        const y = yFromEqDb(eqDb);
        if (px === 0) ctx.moveTo(padL + px, y);
        else ctx.lineTo(padL + px, y);
      }
      ctx.strokeStyle = selCh.eqOn ? 'rgba(248, 250, 252, 0.94)' : 'rgba(148, 163, 184, 0.5)';
      ctx.lineWidth = 2;
      ctx.shadowColor = 'rgba(255, 255, 255, 0.35)';
      ctx.shadowBlur = selCh.eqOn ? 6 : 0;
      ctx.stroke();
      ctx.restore();

      // 3d) Numbered Glowing Circular Band Nodes (1..15) + Amber "A" Split Ghost Nodes (Image 1!)
      for (let bi = 0; bi < 15; bi++) {
        const gVal = chGains[bi] ?? 0;
        const bx = xFromFreq(CH_15_EQ_FREQS[bi]);
        const by = yFromEqDb(gVal);
        const col = CH_15_NODE_COLORS[bi % CH_15_NODE_COLORS.length];
        const isSel = bi === selNodeIdx;

        // Connected amber Split Attack ghost node (e.g. "2A", "4A", "7A") when band is boosted/cut
        if (showGhost && Math.abs(gVal) > 1.2) {
          const ay = yFromEqDb(Math.max(-17, Math.min(17, gVal * 1.32)));
          ctx.save();
          ctx.strokeStyle = 'rgba(251, 146, 60, 0.72)';
          ctx.lineWidth = 1;
          ctx.setLineDash([2, 2]);
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(bx + 7, ay);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(bx + 7, ay, 6.2, 0, Math.PI * 2);
          ctx.fillStyle = '#d97706';
          ctx.fill();
          ctx.strokeStyle = '#fde68a';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.fillStyle = '#fff';
          ctx.font = '800 5.5px monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${bi + 1}A`, bx + 7, ay + 0.5);
          ctx.restore();
        }

        ctx.save();
        if (isSel) {
          ctx.beginPath();
          ctx.arc(bx, by, 10.5, 0, Math.PI * 2);
          ctx.fillStyle = `${col}44`;
          ctx.fill();
        }
        ctx.beginPath();
        ctx.arc(bx, by, isSel ? 7.6 : 6.4, 0, Math.PI * 2);
        ctx.fillStyle = isSel ? col : '#0b1120';
        ctx.shadowColor = col;
        ctx.shadowBlur = isSel ? 12 : 4;
        ctx.fill();
        ctx.strokeStyle = isSel ? '#ffffff' : col;
        ctx.lineWidth = isSel ? 1.8 : 1.5;
        ctx.stroke();
        ctx.shadowBlur = 0;

        ctx.fillStyle = isSel ? '#050810' : '#f8fafc';
        ctx.font = '800 6.2px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(bi + 1), bx, by + 0.5);
        ctx.restore();
      }
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';

      // 3e) Interactive Master Room EQ (6-band Pro-Q overlay when ROOM EQ is active)
      if (rEqActive && pqBands.length > 0) {
        const zeroY = eqZeroY;
        const eqScale = eqHalfSpan / 18;
        ctx.save();
        ctx.beginPath();
        for (let px = 0; px <= plotW; px += 4) {
          const f = 20 * Math.pow(24000 / 20, px / plotW);
          let sumDb = 0;
          for (let bi = 0; bi < pqBands.length; bi++) {
            sumDb += evalProQBandDb(pqBands[bi], f);
          }
          const y = zeroY - Math.max(-18, Math.min(18, sumDb)) * eqScale;
          if (px === 0) ctx.moveTo(padL + px, y);
          else ctx.lineTo(padL + px, y);
        }
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 2.0;
        ctx.stroke();

        pqBands.forEach((b, idx) => {
          const bx = xFromFreq(b.freq);
          const dbDraw = b.type === 'hpf' ? 0 : Math.max(-15, Math.min(15, b.gain));
          const by = zeroY - dbDraw * eqScale;
          const isSel = idx === pqSelIdx;
          ctx.beginPath();
          ctx.arc(bx, by, isSel ? 4.8 : 3.4, 0, Math.PI * 2);
          ctx.fillStyle = b.color || '#f59e0b';
          ctx.fill();
          ctx.strokeStyle = isSel ? '#ffffff' : '#0f172a';
          ctx.lineWidth = isSel ? 1.4 : 1;
          ctx.stroke();
        });
        ctx.restore();
      }
    }

    // 4) Live Dominant Resonance / Peak Auto-Markers (when PEAKS active & running)
    if (showPeakDetect && isRunning) {
      let avgNorm = 0;
      for (let i = 4; i < N_RTA - 4; i++) avgNorm += smoothRtaRef.current[i];
      avgNorm /= N_RTA - 8;
      const candidates: { idx: number; val: number }[] = [];
      for (let i = 4; i < N_RTA - 4; i++) {
        const v = smoothRtaRef.current[i];
        if (
          v > avgNorm + 0.14 &&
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
        if (topPeaks.every((p) => Math.abs(p.idx - c.idx) >= 8)) {
          topPeaks.push(c);
          if (topPeaks.length >= 3) break;
        }
      }
      topPeaks.forEach((pk, rank) => {
        const f = 20 * Math.pow(24000 / 20, pk.idx / (N_RTA - 1));
        const px = padL + (pk.idx / (N_RTA - 1)) * plotW;
        const py = botY - pk.val * plotH;
        const dbVal = minDb + pk.val * (maxDb - minDb);
        ctx.save();
        ctx.beginPath();
        ctx.arc(px, py, rank === 0 ? 3.5 : 2.8, 0, Math.PI * 2);
        ctx.fillStyle = rank === 0 ? '#f43f5e' : '#fbbf24';
        ctx.fill();
        const tag = `${f >= 1000 ? `${(f / 1000).toFixed(1)}k` : Math.round(f)} ${Math.round(dbVal)}dB`;
        ctx.font = '700 6.5px monospace';
        ctx.fillStyle = rank === 0 ? '#fda4af' : '#fde68a';
        ctx.fillText(tag, Math.min(cw - padR - 46, Math.max(padL + 2, px - 14)), Math.max(padT + 8, py - 5));
        ctx.restore();
      });
    } else if (!isRunning) {
      ctx.fillStyle = 'rgba(148,163,184,0.55)';
      ctx.font = '700 7px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('RTA STANDBY · Bấm PLAY BAND / FILE / MIC để đo phổ thời gian thực', padL + plotW * 0.5, padT + plotH * 0.5);
      ctx.textAlign = 'left';
    }

    // 5) Spot Cursor Crosshair + Pill Tag
    const sx = xFromFreq(sFreq);
    const sIdx = Math.max(
      0,
      Math.min(
        N_RTA - 1,
        Math.round(((Math.log10(Math.max(20, Math.min(24000, sFreq))) - Math.log10(20)) / Math.log10(24000 / 20)) * (N_RTA - 1)),
      ),
    );
    const sNorm = smoothRtaRef.current[sIdx] || 0.025;
    const sDb = minDb + sNorm * (maxDb - minDb);
    const sy = botY - sNorm * plotH;

    ctx.save();
    ctx.strokeStyle = 'rgba(45, 212, 191, 0.55)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(sx, padT);
    ctx.lineTo(sx, botY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.arc(sx, sy, 3.8, 0, Math.PI * 2);
    ctx.fillStyle = '#2dd4bf';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    const lbl = `${sFreq >= 1000 ? `${(sFreq / 1000).toFixed(1)} kHz` : `${sFreq.toFixed(1)} Hz`} / ${sDb.toFixed(1)} dBFS`;
    ctx.font = '800 7.5px monospace';
    const bw = ctx.measureText(lbl).width + 10;
    const bx = Math.min(cw - padR - bw, sx + 6);
    const by = Math.max(padT + 2, sy - 18);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.strokeStyle = '#475569';
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, 13, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(lbl, bx + 5, by + 9);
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
          drawBottom15Or31Eq();
        }
      } else if (!idleSettledRef.current) {
        idleSettledRef.current = true;
        drawProQ();
        drawPanel2Eq15();
        drawBottom15Or31Eq();
      }
    });
    return () => registerTick(null);
  }, [registerTick]);

  const handleProQPointer = (e: React.PointerEvent<HTMLCanvasElement>, isDown: boolean) => {
    if (topRightMode !== 'room_rta') return;
    const cvs = proqCanvasRef.current;
    if (!cvs) return;
    const rect = cvs.getBoundingClientRect();
    const padL = 28;
    const padR = 8;
    const padT = 13;
    const padB = 13;
    const plotW = Math.max(20, rect.width - padL - padR);
    const plotH = Math.max(20, rect.height - padT - padB);
    const px = Math.max(0, Math.min(plotW, e.clientX - rect.left - padL));
    const py = Math.max(0, Math.min(plotH, e.clientY - rect.top - padT));
    const freq = Math.max(20, Math.min(20000, 20 * Math.pow(24000 / 20, px / plotW)));
    const srcModeForDrag = rtaSource;
    let targetBandIdx = dragProQBandIdxRef.current ?? selectedProQIdx;
    if (isDown) {
      dragProQRef.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      let closestIdx = selectedProQIdx;
      let bestDist = 1e9;
      proQBands.forEach((b, idx) => {
        const bx = ((Math.log10(b.freq) - Math.log10(20)) / Math.log10(24000 / 20)) * plotW;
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
        const zeroY = plotH * 0.5;
        const eqScale = (plotH * 0.44) / 18;
        const gainRaw = (zeroY - py) / eqScale;
        const gain = Math.max(-15, Math.min(15, Math.round(gainRaw * 2) / 2));
        onUpdateProQBand(targetBandIdx, {
          freq: Math.round(freq),
          ...(band.type !== 'hpf' ? { gain } : {}),
        });
      } else if (srcModeForDrag === 'ch' && showBandsOverlay) {
        const zeroY = plotH * 0.5;
        const eqScale = (plotH * 0.44) / 18;
        const gainRaw = (zeroY - py) / eqScale;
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
        {/* Top Hero Room EQ / Real-Time RTA + Right Mini Level & Gain Rail */}
        <div className="studio-lcd-panel flex-1 min-h-0">
          <div className="flex items-center justify-between gap-1 mb-0.5 flex-wrap">
            <div className="flex items-center gap-1 flex-wrap">
              <div className="flex items-center gap-0.5 bg-[#060a10] border border-slate-800 rounded p-0.5">
                {(
                  [
                    ['wave', 'WAVE'],
                    ['bars', 'BARS'],
                    ['dual', 'DUAL'],
                  ] as const
                ).map(([stId, lbl]) => (
                  <button
                    key={stId}
                    type="button"
                    onClick={() => setRtaStyle(stId)}
                    aria-pressed={rtaStyle === stId}
                    className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold whitespace-nowrap ${
                      rtaStyle === stId ? 'active-blue' : 'text-slate-400'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setRtaSpeed((s) => (s === 'fast' ? 'med' : s === 'med' ? 'slow' : 'fast'))}
                title="Tốc độ đáp ứng sóng RTA (FAST / MED / SLOW)"
                className="hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold text-teal-300 whitespace-nowrap"
              >
                {rtaSpeed.toUpperCase()}
              </button>
              <button
                type="button"
                onClick={() => setShowProblems((v) => !v)}
                aria-pressed={showProblems}
                title="Tự động đánh dấu các đỉnh cộng hưởng nổi bật trên RTA"
                className={`px-1.5 py-0.5 rounded border text-[6.5px] font-bold whitespace-nowrap ${
                  showProblems ? 'bg-[#172230] border-amber-400/70 text-amber-300' : 'bg-[#0b1018] border-slate-800 text-slate-400'
                }`}
              >
                PEAKS
              </button>
              <button
                type="button"
                onClick={() => setShowBandsOverlay((v) => !v)}
                aria-pressed={showBandsOverlay}
                title="Hiển thị đường đáp ứng EQ đang kích hoạt (ẩn khi phẳng)"
                className={`px-1.5 py-0.5 rounded border text-[6.5px] font-bold whitespace-nowrap ${
                  showBandsOverlay ? 'bg-[#172230] border-teal-400/70 text-teal-300' : 'bg-[#0b1018] border-slate-800 text-slate-400'
                }`}
              >
                EQ CURVE
              </button>
              {onToggleRoomEq && (
                <button
                  type="button"
                  onClick={onToggleRoomEq}
                  aria-pressed={roomEqActive}
                  title="Bật/Tắt bộ lọc Room EQ 6-Band trên Master Main L/R (kéo node trực tiếp trên RTA)"
                  className={`px-1.5 py-0.5 rounded border text-[6.5px] font-bold whitespace-nowrap ${
                    roomEqActive ? 'bg-[#2a1f0d] border-amber-400/80 text-amber-300' : 'bg-[#0b1018] border-slate-800 text-slate-400'
                  }`}
                >
                  ROOM EQ
                </button>
              )}
              <button
                type="button"
                onClick={() => setRtaSource((s) => (s === 'post' ? 'pre' : s === 'pre' ? 'ch' : 'post'))}
                className="hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold text-sky-300 whitespace-nowrap"
              >
                {rtaSource === 'ch' ? `CH:${selectedChannel.code}` : `LR:${rtaSource.toUpperCase()}`}
              </button>
              <div className="flex items-center gap-0.5 bg-[#060a10] border border-slate-800 rounded p-0.5">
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
                    className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold whitespace-nowrap ${
                      topRightMode === modeId ? 'active-green' : 'text-slate-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setRtaHoldOn((v) => !v)}
                aria-pressed={rtaHoldOn}
                className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold ${rtaHoldOn ? 'active-yellow' : ''}`}
              >
                HOLD
              </button>
              <button
                type="button"
                onClick={() => {
                  peakHoldRef.current.fill(0.025);
                  peakBars31Ref.current.fill(0.025);
                  clipLatchRef.current = false;
                  if (clipBadgeRef.current) {
                    clipBadgeRef.current.style.opacity = '0.28';
                    clipBadgeRef.current.style.backgroundColor = '#0f172a';
                    clipBadgeRef.current.style.color = '#64748b';
                    clipBadgeRef.current.style.borderColor = '#334155';
                  }
                  drawProQ();
                }}
                title="Xóa đỉnh Peak Hold & cảnh báo Clip"
                className="hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold text-rose-300 whitespace-nowrap"
              >
                CLR PEAK
              </button>
            </div>

            <div className="flex items-center gap-2 text-[7px] font-mono-tech shrink-0">
              <span
                ref={clipBadgeRef}
                onClick={() => {
                  clipLatchRef.current = false;
                }}
                title="Nhấn để xóa cảnh báo CLIP"
                className="px-1 py-0.2 rounded border text-[6.5px] font-extrabold tracking-wider cursor-pointer"
                style={{ opacity: 0.28, backgroundColor: '#0f172a', color: '#64748b', borderColor: '#334155' }}
              >
                CLIP
              </span>
              <span title="Master True-Peak Limiter Gain Reduction">
                LIM <span ref={limGrRef} className="text-slate-400 font-bold">0.0dB</span>
              </span>
              <span title="Tương quan pha Stereo L/R (+1.00 = đồng pha)">
                Φ <span ref={corrRef} className="text-emerald-400 font-bold">+1.00</span>
              </span>
              <span className="text-emerald-300">
                TP: <span ref={tpRef}>-14.2 dBTP</span>
              </span>
              <span className="text-sky-300">
                LUFS: <span ref={lufsRef}>-16.4</span>
              </span>
            </div>
          </div>

          <div className="flex-1 min-h-0 flex gap-1.5">
            <canvas
              ref={proqCanvasRef}
              data-testid="proq-canvas"
              className="flex-1 min-w-0 min-h-0 h-full rounded border border-slate-800 cursor-crosshair"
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
                const cur = proQBands[selectedProQIdx];
                if (!cur) return;
                onUpdateProQBand(selectedProQIdx, { q: Math.max(0.4, Math.min(12, cur.q + (e.deltaY < 0 ? 0.25 : -0.25))) });
              }}
            />

            {/* Right-edge Compact LEVEL L/R + Mic Gain Strip matching Image 3 */}
            <div className="w-[96px] shrink-0 bg-[#060a10] border border-slate-800 rounded p-1 flex flex-col justify-between">
              <div className="text-[6.5px] font-extrabold text-slate-300 text-center tracking-wider">
                LEVEL L / R
              </div>
              <div className="flex items-center justify-around flex-1 my-0.5 px-1">
                <div className="flex items-center gap-1 h-full">
                  <div className="w-2 h-full bg-black border border-slate-800 rounded-sm overflow-hidden flex flex-col justify-end">
                    <div ref={homeLevelLRef} className="w-full bg-gradient-to-t from-teal-500 via-cyan-300 to-amber-400" style={{ height: '30%' }} />
                  </div>
                  <div className="w-2 h-full bg-black border border-slate-800 rounded-sm overflow-hidden flex flex-col justify-end">
                    <div ref={homeLevelRRef} className="w-full bg-gradient-to-t from-teal-500 via-cyan-300 to-amber-400" style={{ height: '28%' }} />
                  </div>
                </div>
                <div className="flex flex-col items-center h-full justify-between">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateChannel &&
                      onUpdateChannel(selectedChannel.id, { phantom48v: !selectedChannel.phantom48v })
                    }
                    className={`px-1 rounded text-[5.5px] font-extrabold border ${
                      selectedChannel.phantom48v
                        ? 'bg-rose-600 border-rose-400 text-white'
                        : 'bg-slate-800 border-slate-700 text-slate-400'
                    }`}
                  >
                    48V
                  </button>
                  <input
                    type="range"
                    aria-label="Home Mic Gain"
                    min={-12}
                    max={40}
                    value={selectedChannel.gain}
                    onChange={(e) =>
                      onUpdateChannel &&
                      onUpdateChannel(selectedChannel.id, { gain: Number(e.target.value) })
                    }
                    className="h-14 w-2 accent-teal-400"
                    style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                  />
                  <span className="text-[6px] font-mono-tech text-teal-300">
                    +{Math.round(selectedChannel.gain)}dB
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-between text-[6px] font-mono-tech border-t border-slate-800 pt-0.5">
                <span className="text-slate-400">
                  PK:<span ref={homePeakRef} className="text-slate-100 font-bold">-14.7</span>
                </span>
                <span className="text-teal-300">
                  RM:<span ref={homeRmsRef} className="font-bold">-43.8</span>
                </span>
              </div>
            </div>
          </div>

          {/* Image-1 Style Floating Brushed-Metal EQ / KEY / AUTO-FBE Inspector HUD Bar */}
          {(() => {
            const activeFreq = CH_15_EQ_FREQS[selected15Idx] || 1000;
            const activeNote = freqToMusicalNote(activeFreq);
            const activeNotches = (selectedChannel.fbeNotches || []).filter((n) => n.active);
            return (
              <div className="mt-1 shrink-0 rounded-md border border-slate-600/75 bg-gradient-to-b from-[#1f2633] via-[#131822] to-[#0c1018] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_4px_12px_rgba(0,0,0,0.6)] px-2 py-1 flex flex-wrap items-center justify-between gap-2">
                {/* Left: EQ Power + Band Stepper + Musical KEY */}
                <div className="flex items-center gap-1.5 min-w-0">
                  <button
                    type="button"
                    aria-pressed={selectedChannel.eqOn}
                    onClick={() => onUpdateChannel?.(selectedChannel.id, { eqOn: !selectedChannel.eqOn })}
                    title="Bật/Tắt EQ kênh đang chọn"
                    className={`w-6 h-6 rounded-full border flex items-center justify-center text-[9px] font-extrabold cursor-pointer ${
                      selectedChannel.eqOn
                        ? 'bg-rose-600 border-rose-300 text-white shadow-[0_0_8px_rgba(244,63,94,0.6)]'
                        : 'bg-slate-800 border-slate-600 text-slate-400'
                    }`}
                  >
                    ⏻
                  </button>
                  <div className="flex items-center gap-0.5 rounded border border-slate-700 bg-[#0b1019] px-1 py-0.5">
                    <button
                      type="button"
                      onClick={() => setSelected15Idx((i) => Math.max(0, i - 1))}
                      className="text-slate-300 hover:text-white px-0.5 text-[9px] font-bold cursor-pointer"
                    >
                      ‹
                    </button>
                    <span className="text-[8px] font-extrabold text-white px-1 whitespace-nowrap">
                      Band {selected15Idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelected15Idx((i) => Math.min(14, i + 1))}
                      className="text-slate-300 hover:text-white px-0.5 text-[9px] font-bold cursor-pointer"
                    >
                      ›
                    </button>
                  </div>
                  <div
                    className="flex items-center gap-1 rounded border border-amber-500/60 bg-amber-950/40 px-1.5 py-0.5"
                    title="Nốt nhạc tương ứng với tần số Band đang chọn"
                  >
                    <span className="text-[6.5px] font-extrabold text-amber-400/80">KEY</span>
                    <span className="text-[8px] font-mono-tech font-extrabold text-amber-200 whitespace-nowrap">
                      {activeNote}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-pressed={showSplitGhost}
                    onClick={() => setShowSplitGhost((v) => !v)}
                    title="Hiện/Ẩn đường cong động Split Attack (A)"
                    className={`px-1.5 py-0.5 rounded border text-[6.5px] font-extrabold cursor-pointer whitespace-nowrap ${
                      showSplitGhost
                        ? 'bg-orange-500/25 border-orange-400/80 text-orange-200'
                        : 'bg-[#0b1019] border-slate-700 text-slate-400'
                    }`}
                  >
                    SPLIT {showSplitGhost ? 'ON' : 'OFF'}
                  </button>
                </div>

                {/* Center: FREQ · GAIN · Q Readouts & Sliders */}
                <div className="flex items-center gap-2.5 text-[7.5px] font-mono-tech">
                  <div className="flex flex-col leading-none items-center">
                    <span className="text-[6px] font-bold text-slate-400">FREQ</span>
                    <span className="text-sky-300 font-extrabold whitespace-nowrap">
                      {formatHzCompact(activeFreq)}Hz
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="flex flex-col leading-none items-center min-w-[40px]">
                      <span className="text-[6px] font-bold text-slate-400">GAIN</span>
                      <span className="text-amber-200 font-extrabold">
                        {cur15Gain >= 0 ? '+' : ''}
                        {cur15Gain.toFixed(1)}dB
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="EQ Band Gain"
                      min={-15}
                      max={15}
                      step={0.5}
                      value={cur15Gain}
                      onChange={(e) => onUpdateCh15Band(selectedChannel.id, selected15Idx, Number(e.target.value))}
                      className="w-16 h-1.5 accent-amber-400 cursor-pointer"
                    />
                  </div>
                  <div className="hidden md:flex items-center gap-1">
                    <div className="flex flex-col leading-none items-center min-w-[28px]">
                      <span className="text-[6px] font-bold text-slate-400">Q</span>
                      <span className="text-purple-300 font-extrabold">{hudBandQ.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      aria-label="EQ Display Q"
                      min={0.5}
                      max={4.0}
                      step={0.1}
                      value={hudBandQ}
                      onChange={(e) => setHudBandQ(Number(e.target.value))}
                      className="w-12 h-1.5 accent-purple-400 cursor-pointer"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => onResetCh15Flat(selectedChannel.id)}
                    className="hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold text-slate-300"
                    title="Đưa EQ 15-Band của kênh về phẳng 0 dB"
                  >
                    FLAT
                  </button>
                </div>

                {/* Right: Selected CH Feedback Frequency Capture (Bắt Hú) */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    aria-pressed={Boolean(selectedChannel.fbeActive)}
                    onClick={() => onToggleChannelFbe?.(selectedChannel.id)}
                    title={`Tự động dò & cắt tần số hú cho ${selectedChannel.code}`}
                    className={`px-2 py-1 rounded border text-[7.5px] font-extrabold cursor-pointer whitespace-nowrap transition-all ${
                      selectedChannel.fbeActive
                        ? 'bg-gradient-to-b from-orange-500 to-amber-600 border-amber-200 text-white shadow-[0_0_12px_rgba(245,158,11,0.55)]'
                        : 'bg-[#1a1410] border-orange-500/60 text-orange-300 hover:bg-orange-950/60'
                    }`}
                  >
                    {selectedChannel.fbeActive ? '● ĐANG BẮT HÚ ' : 'BẮT HÚ '}
                    {selectedChannel.code}
                  </button>
                  <button
                    type="button"
                    onClick={() => onScanFbeChannel?.(selectedChannel.id, 'fbe')}
                    title="Quét đỉnh cộng hưởng lớn nhất & cắt Notch ngay lập tức"
                    className="px-2 py-1 rounded border border-cyan-400/70 bg-cyan-950/60 hover:bg-cyan-900/70 text-cyan-200 text-[7px] font-extrabold cursor-pointer whitespace-nowrap"
                  >
                    QUÉT & CẮT
                  </button>
                  {activeNotches.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onClearFbeNotches?.(selectedChannel.id)}
                      className="px-1.5 py-1 rounded border border-rose-500/60 bg-rose-950/50 hover:bg-rose-900/60 text-rose-200 text-[7px] font-extrabold cursor-pointer whitespace-nowrap"
                    >
                      XÓA ({activeNotches.length})
                    </button>
                  )}
                </div>
              </div>
            );
          })()}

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

          {/* PANEL 3: 15-BAND MASTER MATRIX EQ (Image 3 Bottom-Right) */}
          <div className="studio-lcd-panel">
            <div className="flex flex-wrap items-center justify-between gap-1 mb-0.5">
              <div className="flex items-center gap-1 min-w-0">
                <span className="text-[7.5px] font-extrabold text-teal-300 uppercase truncate">
                  {bottomRightMode === 'ch15'
                    ? 'PANEL 3: 15-BAND MASTER MATRIX EQ'
                    : '31-BAND MASTER GEQ'}
                </span>
                <button
                  type="button"
                  onClick={() => setBottomRightMode((m) => (m === 'ch15' ? 'geq31' : 'ch15'))}
                  className="hw-btn px-1 py-0.5 rounded text-[6px] font-extrabold text-sky-300"
                >
                  {bottomRightMode === 'ch15' ? '31-GEQ' : '15-NODE'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowBottomRta((v) => !v)}
                  aria-pressed={showBottomRta}
                  className={`hw-btn px-1 py-0.5 rounded text-[6px] font-extrabold ${showBottomRta ? 'active-blue' : ''}`}
                >
                  RTA BG
                </button>
              </div>
              <div className="flex items-center gap-1 text-[6.5px] font-mono-tech">
                {bottomRightMode === 'ch15' ? (
                  <>
                    <span className="text-amber-300">
                      N{selected15Idx + 1}:{formatHzCompact(CH_15_EQ_FREQS[selected15Idx])}({cur15Gain >= 0 ? '+' : ''}
                      {cur15Gain.toFixed(1)})
                    </span>
                    <button
                      type="button"
                      onClick={() => onResetCh15Flat(selectedChannel.id)}
                      className="hw-btn px-1 py-0.5 rounded text-[6px] font-extrabold text-rose-300"
                    >
                      FLAT
                    </button>
                  </>
                ) : (
                  <span className="text-slate-400">{geqActive ? 'ON' : 'BYPASS'}</span>
                )}
              </div>
            </div>
            <canvas
              ref={bottom15CanvasRef}
              data-testid="home-geq-canvas"
              className="w-full flex-1 min-h-0 rounded border border-slate-800 cursor-crosshair"
              onPointerDown={(e) => handleBottomPointer(e, true)}
              onPointerMove={(e) => handleBottomPointer(e, false)}
              onPointerUp={() => {
                drag15IdxRef.current = null;
                dragGeqRef.current = false;
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
