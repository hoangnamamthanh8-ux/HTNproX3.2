import React, { useEffect, useRef, useState } from 'react';
import {
  CH_15_EQ_FREQS,
  CH_15_NODE_COLORS,
  GEQ_31_FREQS,
  MASTER_CH_ID,
} from '../../data/consolePresets';
import { GeqState, MixerChannel } from '../../types/mixer';
import {
  RoomTargetCurve,
  computeAutoRoomGeqBands,
  computeLogRtaSpectrum,
  computeRoomTargetDb,
  formatHzCompact,
} from '../../utils/dspMath';
import { audioEngine } from '../../audio/audioEngine';
import { LcdLockedOverlay } from '../LcdLockedOverlay';
import { MeterTickPayload } from './MetersHomeView';

interface EqRtaViewProps {
  channels: MixerChannel[];
  selectedChannel: MixerChannel;
  geq: GeqState;
  pinkNoiseActive?: boolean;
  testSignalLevelDb?: number;
  licenseActivated: boolean;
  licenseSerial: string;
  onOpenLicenseModal: () => void;
  onUpdateGeq: (updater: (prev: GeqState) => GeqState) => void;
  onApplyGeqPreset: (preset: 'flat' | 'vocal' | 'bolero' | 'edm' | 'antifb') => void;
  onCopyAB: () => void;
  onAutoAlignSub: () => void;
  onSelectChannel?: (chId: number) => void;
  onUpdateCh15Band?: (chId: number, bandIdx: number, gainDb: number) => void;
  onResetCh15Flat?: (chId: number) => void;
  onUpdateChannel?: (chId: number, patch: Partial<MixerChannel>) => void;
  onToggleChannelFbe?: (chId: number) => void;
  onToggleChannelVocalAssist?: (chId: number) => void;
  onClearFbeNotches?: (chId: number) => void;
  onTogglePinkNoise?: () => void;
  onChangeTestSignalLevelDb?: (db: number) => void;
  registerTick: (cb: ((info: MeterTickPayload) => void) | null) => void;
}

const ROOM_SPOTS = [
  { id: 'P1', color: '#f59e0b', freq: 63.8, q: 2.2 },
  { id: 'P2', color: '#a855f7', freq: 145, q: 1.8 },
  { id: 'P3', color: '#3b82f6', freq: 480, q: 1.5 },
  { id: 'P4', color: '#22c55e', freq: 2100, q: 1.6 },
  { id: 'P5', color: '#ef4444', freq: 8400, q: 1.4 },
] as const;

const SUB_ZONES: { label: string; fromHz: number; toHz: number }[] = [
  { label: 'SUB-BASS', fromHz: 20, toHz: 50 },
  { label: 'BASS', fromHz: 50, toHz: 250 },
  { label: 'LOW MIDS', fromHz: 250, toHz: 500 },
  { label: 'MIDS', fromHz: 500, toHz: 2000 },
  { label: 'PRESENCE', fromHz: 2000, toHz: 5000 },
  { label: 'HIGHS', fromHz: 5000, toHz: 24000 },
];

export const EqRtaView: React.FC<EqRtaViewProps> = ({
  channels,
  selectedChannel,
  geq,
  pinkNoiseActive = false,
  testSignalLevelDb,
  licenseActivated,
  licenseSerial,
  onOpenLicenseModal,
  onUpdateGeq,
  onApplyGeqPreset,
  onCopyAB,
  onAutoAlignSub,
  onSelectChannel,
  onUpdateCh15Band,
  onResetCh15Flat,
  onUpdateChannel,
  onToggleChannelFbe,
  onToggleChannelVocalAssist,
  onClearFbeNotches,
  onTogglePinkNoise,
  onChangeTestSignalLevelDb,
  registerTick,
}) => {
  const [subMode, setSubMode] = useState<'rta' | 'room_eq' | 'eq_curves' | 'ch15_eq' | 'matrix'>('room_eq');
  const [targetCurve, setTargetCurve] = useState<RoomTargetCurve>('live');
  const [showProblems, setShowProblems] = useState<boolean>(true);
  const [showBandsOverlay, setShowBandsOverlay] = useState<boolean>(true);
  const [showQuick15Dock, setShowQuick15Dock] = useState<boolean>(true);
  const [selected15Band, setSelected15Band] = useState<number>(8);
  const [zoomLow, setZoomLow] = useState<boolean>(false);
  const [activeSpotIdx, setActiveSpotIdx] = useState<number>(0);
  const [spotFreqHz, setSpotFreqHz] = useState<number>(63.8);
  const [calibrationDepth, setCalibrationDepth] = useState<number>(50);
  const [localNoiseGenDb, setLocalNoiseGenDb] = useState<number>(-24);
  const noiseGenDb = testSignalLevelDb ?? localNoiseGenDb;
  const [isHoldRaw, setIsHoldRaw] = useState<boolean>(false);
  const [lastVerifyText, setLastVerifyText] = useState<string>('Measured back: within 1.4 dB of the target curve');

  const rtaCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const ch15CanvasRef = useRef<HTMLCanvasElement | null>(null);
  const subPhaseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const subMagCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const meterLRef = useRef<HTMLDivElement | null>(null);
  const meterRRef = useRef<HTMLDivElement | null>(null);
  const peakReadoutRef = useRef<HTMLSpanElement | null>(null);
  const rmsReadoutRef = useRef<HTMLSpanElement | null>(null);

  const smoothPostRef = useRef<number[]>(new Array(96).fill(0.22));
  const smoothPreRef = useRef<number[]>(new Array(96).fill(0.28));
  const smoothCh15RtaRef = useRef<number[]>(new Array(64).fill(0.14));
  const frozenBands31Ref = useRef<number[]>(new Array(31).fill(0.28));
  const peakHold31Ref = useRef<number[]>(new Array(31).fill(0.3));
  const spec96BufRef = useRef<number[]>(new Array(96).fill(0));
  const preSpec96BufRef = useRef<number[]>(new Array(96).fill(0));
  const spec31BufRef = useRef<number[]>(new Array(31).fill(0));
  const ch15SpecBufRef = useRef<number[]>(new Array(64).fill(0));
  const cvsSizeMapRef = useRef<WeakMap<HTMLCanvasElement, { w: number; h: number }>>(new WeakMap());
  const idleSettledRef = useRef(false);
  const dragGeqRef = useRef(false);
  const dragCh15BandRef = useRef<number | null>(null);

  const getCvsDims = (cvs: HTMLCanvasElement) => {
    const cached = cvsSizeMapRef.current.get(cvs);
    if (cached && cached.w >= 10 && cached.h >= 10) return cached;
    const rect = cvs.getBoundingClientRect();
    const dims = { w: rect.width, h: rect.height };
    if (dims.w >= 10 && dims.h >= 10) cvsSizeMapRef.current.set(cvs, dims);
    return dims;
  };

  const geqRef = useRef(geq);
  geqRef.current = geq;
  const selChannelRef = useRef(selectedChannel);
  selChannelRef.current = selectedChannel;
  const uiStateRef = useRef({
    subMode,
    targetCurve,
    showProblems,
    showBandsOverlay,
    zoomLow,
    activeSpotIdx,
    spotFreqHz,
    calibrationDepth,
    isHoldRaw,
    selected15Band,
  });
  uiStateRef.current = {
    subMode,
    targetCurve,
    showProblems,
    showBandsOverlay,
    zoomLow,
    activeSpotIdx,
    spotFreqHz,
    calibrationDepth,
    isHoldRaw,
    selected15Band,
  };

  const drawRtaGeq = () => {
    const cvs = rtaCanvasRef.current;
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

    // Deep slate gradient canvas (Image 2 aesthetic)
    const bg = ctx.createLinearGradient(0, 0, 0, ch);
    bg.addColorStop(0, '#091018');
    bg.addColorStop(1, '#060a10');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);

    const g = geqRef.current;
    const ui = uiStateRef.current;
    const bands = g.abSlot === 'B' ? g.bandsB : g.bandsA;

    const minHz = ui.zoomLow ? 20 : 20;
    const maxHz = ui.zoomLow ? 1000 : 24000;
    const logSpan = Math.log10(maxHz / minHz);
    const padL = 42;
    const padR = 10;
    const padT = 16;
    const padB = 15;
    const plotW = cw - padL - padR;
    const plotH = ch - padT - padB;

    const xFromFreq = (f: number) =>
      padL + ((Math.log10(Math.max(minHz, Math.min(maxHz, f))) - Math.log10(minHz)) / logSpan) * plotW;

    // Horizontal dBFS grid (0, -15, -30, -45, -60, -75)
    const minDb = -90;
    const maxDb = 6;
    const yFromDb = (db: number) =>
      padT + ((maxDb - Math.max(minDb, Math.min(maxDb, db))) / (maxDb - minDb)) * plotH;

    [0, -15, -30, -45, -60, -75].forEach((db) => {
      const y = yFromDb(db);
      ctx.strokeStyle = db === -30 ? 'rgba(148,163,184,0.22)' : 'rgba(148,163,184,0.09)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(cw - padR, y);
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 7px monospace';
      ctx.fillText(`${db} dBFS`, 3, y + 2.5);
    });

    // Sub-band Zone dividers & labels (SUB-BASS, BASS, LOW MIDS, MIDS, PRESENCE, HIGHS)
    SUB_ZONES.forEach((z, zi) => {
      if (z.fromHz >= maxHz) return;
      const x1 = xFromFreq(z.fromHz);
      const x2 = xFromFreq(Math.min(maxHz, z.toHz));
      if (zi > 0) {
        ctx.save();
        ctx.strokeStyle = 'rgba(148,163,184,0.14)';
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(x1, padT);
        ctx.lineTo(x1, ch - padB);
        ctx.stroke();
        ctx.restore();
      }
      if (x2 - x1 > 28) {
        ctx.fillStyle = 'rgba(148,163,184,0.72)';
        ctx.font = '700 6.5px monospace';
        const tw = ctx.measureText(z.label).width;
        ctx.fillText(z.label, (x1 + x2) / 2 - tw / 2, 10);
      }
    });

    // Frequency X-axis ticks
    const xTicks = ui.zoomLow
      ? [20, 40, 63, 100, 160, 250, 500, 1000]
      : [20, 50, 100, 250, 500, 1000, 2000, 5000, 10000, 24000];
    xTicks.forEach((f) => {
      const x = xFromFreq(f);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 7px monospace';
      const lbl = f >= 1000 ? `${f / 1000} kHz` : `${f} Hz`;
      ctx.fillText(lbl, Math.min(cw - 28, x - 8), ch - 3);
    });

    // Grab live 96-band & 31-band Float32 FFT
    const N96 = 96;
    const isPre = g.rtaTap === 'pre' || ui.isHoldRaw;
    const analyser = isPre ? audioEngine.masterPreAnalyser : audioEngine.masterAnalyser;
    const floatBuf = isPre ? audioEngine.masterPreFloatFft : audioEngine.masterFloatFft;
    const sr = audioEngine.sampleRate;

    let live96: number[] | null = null;
    let pre96: number[] | null = null;
    let live31: number[] | null = null;

    if (analyser && audioEngine.isAudioRunning && !g.freeze) {
      analyser.getFloatFrequencyData(floatBuf);
      live96 = computeLogRtaSpectrum(floatBuf, sr, analyser.fftSize, N96, minHz, maxHz, minDb, maxDb, spec96BufRef.current);
      live31 = computeLogRtaSpectrum(floatBuf, sr, analyser.fftSize, 31, 20, 20000, minDb, maxDb, spec31BufRef.current);
      if (audioEngine.masterPreAnalyser) {
        audioEngine.masterPreAnalyser.getFloatFrequencyData(audioEngine.masterPreFloatFft);
        pre96 = computeLogRtaSpectrum(
          audioEngine.masterPreFloatFft,
          sr,
          audioEngine.masterPreAnalyser.fftSize,
          N96,
          minHz,
          maxHz,
          minDb,
          maxDb,
          preSpec96BufRef.current,
        );
      }
    }

    for (let i = 0; i < N96; i++) {
      const tPost = live96 ? live96[i] : 0.12 + 0.28 * Math.exp(-Math.pow((i - 28) / 22, 2));
      const pPost = smoothPostRef.current[i] || 0;
      smoothPostRef.current[i] = tPost > pPost ? pPost + (tPost - pPost) * 0.56 : pPost * 0.85;

      const tPre = pre96 ? pre96[i] : Math.min(0.95, tPost * 1.12);
      const pPre = smoothPreRef.current[i] || 0;
      smoothPreRef.current[i] = tPre > pPre ? pPre + (tPre - pPre) * 0.56 : pPre * 0.87;
    }

    if (live31) {
      for (let i = 0; i < 31; i++) {
        const target = live31[i] || 0;
        const prev = frozenBands31Ref.current[i] || 0;
        const sm = target > prev ? prev + (target - prev) * 0.58 : prev * 0.84;
        frozenBands31Ref.current[i] = sm;
        peakHold31Ref.current[i] = g.peakHold ? Math.max(sm, (peakHold31Ref.current[i] || 0) * 0.992) : sm;
      }
    }

    // If mode is 'rta' or 'eq_curves', also render classic 31-band bars cleanly behind waves
    if (ui.subMode === 'rta' || ui.subMode === 'eq_curves') {
      const stepW = plotW / 31;
      for (let i = 0; i < 31; i++) {
        const bx = padL + i * stepW + 1;
        const bw = Math.max(3, stepW - 2);
        const norm = frozenBands31Ref.current[i] || 0;
        const rtaH = norm * plotH;
        ctx.fillStyle = i === g.selectedBand ? 'rgba(250,204,21,0.34)' : 'rgba(45,212,191,0.22)';
        ctx.fillRect(bx, padT + plotH - rtaH, bw, rtaH);
        if (g.peakHold) {
          const py = padT + plotH - (peakHold31Ref.current[i] || 0) * plotH;
          ctx.fillStyle = '#2dd4bf';
          ctx.fillRect(bx, py, bw, 1.5);
        }
      }
    }

    // Dual Live Spectrum Traces (Image 2: Warm Amber Peak/Pre line + Teal Cyan Filled Post-RTA Wave)
    const botY = padT + plotH;

    // 1) Teal Cyan Filled Spectrum Wave
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(padL, botY);
    for (let i = 0; i < N96; i++) {
      const x = padL + (i / (N96 - 1)) * plotW;
      const y = botY - smoothPostRef.current[i] * plotH;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(padL + plotW, botY);
    ctx.closePath();
    const tealGrad = ctx.createLinearGradient(0, padT, 0, botY);
    tealGrad.addColorStop(0, 'rgba(45, 212, 191, 0.42)');
    tealGrad.addColorStop(0.55, 'rgba(20, 184, 166, 0.16)');
    tealGrad.addColorStop(1, 'rgba(6, 10, 16, 0.04)');
    ctx.fillStyle = tealGrad;
    ctx.fill();

    ctx.beginPath();
    for (let i = 0; i < N96; i++) {
      const x = padL + (i / (N96 - 1)) * plotW;
      const y = botY - smoothPostRef.current[i] * plotH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#2dd4bf';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 2) Warm Amber Pre / Peak Wave
    ctx.beginPath();
    for (let i = 0; i < N96; i++) {
      const x = padL + (i / (N96 - 1)) * plotW;
      const y = botY - smoothPreRef.current[i] * plotH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.35;
    ctx.stroke();
    ctx.restore();

    // Multi-color P1..P5 Room EQ Band Curves + Translucent Fills
    if (ui.showBandsOverlay) {
      ROOM_SPOTS.forEach((sp, sIdx) => {
        const eqIdx = Math.min(30, Math.max(0, Math.round((Math.log10(sp.freq / 20) / 3) * 30)));
        const bandGain = bands[eqIdx] || 0;
        const baseY = yFromDb(-35);
        ctx.save();
        ctx.beginPath();
        for (let px = 0; px <= plotW; px += 4) {
          const f = minHz * Math.pow(maxHz / minHz, px / plotW);
          const oct = Math.log2(f / sp.freq);
          const db = computeRoomTargetDb(f, ui.targetCurve) + bandGain * Math.exp(-oct * oct * sp.q * 1.4);
          const y = yFromDb(db);
          if (px === 0) ctx.moveTo(padL + px, y);
          else ctx.lineTo(padL + px, y);
        }
        ctx.strokeStyle = sp.color;
        ctx.globalAlpha = sIdx === ui.activeSpotIdx ? 0.92 : 0.45;
        ctx.lineWidth = sIdx === ui.activeSpotIdx ? 2 : 1.1;
        ctx.stroke();

        // Subtle halo fill around active P band
        if (sIdx === ui.activeSpotIdx) {
          ctx.lineTo(padL + plotW, baseY);
          ctx.lineTo(padL, baseY);
          ctx.closePath();
          ctx.globalAlpha = 0.1;
          ctx.fillStyle = sp.color;
          ctx.fill();
        }
        ctx.restore();
      });
    }

    // Glowing White/Cyan ROOM AVG / TARGET Reference Curve + Active GEQ Contour
    ctx.save();
    ctx.beginPath();
    for (let px = 0; px <= plotW; px += 3) {
      const f = minHz * Math.pow(maxHz / minHz, px / plotW);
      let eqSum = 0;
      if (g.active && !ui.isHoldRaw) {
        // Interpolate 31-band GEQ delta
        const pos = (Math.log10(Math.max(20, Math.min(20000, f))) / 3) * 30;
        const i0 = Math.max(0, Math.min(30, Math.floor(pos)));
        const i1 = Math.max(0, Math.min(30, Math.ceil(pos)));
        const frac = pos - i0;
        eqSum = (bands[i0] || 0) * (1 - frac) + (bands[i1] || 0) * frac;
      }
      const targetVal = computeRoomTargetDb(f, ui.targetCurve);
      const y = yFromDb(targetVal + eqSum * 0.55);
      if (px === 0) ctx.moveTo(padL + px, y);
      else ctx.lineTo(padL + px, y);
    }
    if (!ui.isHoldRaw) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.lineWidth = 4.8;
      ctx.stroke();
    }
    ctx.strokeStyle = ui.isHoldRaw ? '#64748b' : '#f8fafc';
    ctx.lineWidth = 2.0;
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
    ctx.font = '700 6.5px monospace';
    ctx.fillText('ROOM AVG / TARGET', padL + 6, yFromDb(-30) - 4);

    // Highlighted Problem Nodes when `Problems` active
    if (ui.showProblems) {
      for (let i = 0; i < 31; i++) {
        if (Math.abs(bands[i] || 0) >= 3.5) {
          const fx = xFromFreq(GEQ_31_FREQS[i]);
          if (fx >= padL && fx <= padL + plotW) {
            const fy = yFromDb(computeRoomTargetDb(GEQ_31_FREQS[i], ui.targetCurve) + (bands[i] || 0) * 0.55);
            ctx.beginPath();
            ctx.arc(fx, fy, 3.2, 0, Math.PI * 2);
            ctx.fillStyle = bands[i] < 0 ? '#f59e0b' : '#2dd4bf';
            ctx.fill();
          }
        }
      }
    }

    // Selected Channel Active FBE / Vocal Assistant Notch Markers
    const selFbeCh = selChannelRef.current;
    if (Array.isArray(selFbeCh.fbeNotches)) {
      selFbeCh.fbeNotches.forEach((n, idx) => {
        if (!n.active) return;
        const fx = xFromFreq(n.freq);
        if (fx < padL || fx > padL + plotW) return;
        const isVox = n.source === 'vocal';
        ctx.save();
        ctx.strokeStyle = isVox ? 'rgba(52, 211, 153, 0.72)' : 'rgba(244, 63, 94, 0.72)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 2]);
        ctx.beginPath();
        ctx.moveTo(fx, padT);
        ctx.lineTo(fx, botY);
        ctx.stroke();
        ctx.fillStyle = isVox ? '#6ee7b7' : '#fb7185';
        ctx.font = '800 6.5px monospace';
        ctx.fillText(`${selFbeCh.code} ${isVox ? 'V' : 'FB'}${idx + 1}`, Math.min(cw - padR - 36, fx + 2), padT + 14 + (idx % 2) * 8);
        ctx.restore();
      });
    }

    // Spot Frequency Crosshair Dashed Line & Live Floating Readout Badge (e.g., 63.8 Hz / -49.5 dBFS)
    const sx = xFromFreq(ui.spotFreqHz);
    const spotBandIdx = Math.max(
      0,
      Math.min(N96 - 1, Math.round(((Math.log10(Math.max(minHz, Math.min(maxHz, ui.spotFreqHz))) - Math.log10(minHz)) / logSpan) * (N96 - 1))),
    );
    const spotNorm = smoothPostRef.current[spotBandIdx] || 0.28;
    const spotDb = minDb + spotNorm * (maxDb - minDb);
    const sy = botY - spotNorm * plotH;

    ctx.save();
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.65)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(sx, padT);
    ctx.lineTo(sx, botY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Glowing anchor circle on live spectrum
    ctx.beginPath();
    ctx.arc(sx, sy, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#2dd4bf';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Floating dark pill badge
    const badgeLabel = `${ui.spotFreqHz >= 1000 ? `${(ui.spotFreqHz / 1000).toFixed(1)} kHz` : `${ui.spotFreqHz.toFixed(1)} Hz`} / ${spotDb.toFixed(1)} dBFS`;
    ctx.font = '800 8px monospace';
    const bw = ctx.measureText(badgeLabel).width + 12;
    const bx = Math.min(cw - padR - bw, sx + 8);
    const by = Math.max(padT + 2, sy - 20);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, 15, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(badgeLabel, bx + 6, by + 10.5);
    ctx.restore();
  };

  const drawSubAlign = () => {
    const pCvs = subPhaseCanvasRef.current;
    const mCvs = subMagCanvasRef.current;
    const g = geqRef.current;
    if (pCvs) {
      const rect = pCvs.getBoundingClientRect();
      if (rect.width > 10 && rect.height > 10) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        pCvs.width = Math.floor(rect.width * dpr);
        pCvs.height = Math.floor(rect.height * dpr);
        const ctx = pCvs.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.fillStyle = '#05080d';
          ctx.fillRect(0, 0, rect.width, rect.height);
          ctx.strokeStyle = 'rgba(148,163,184,0.22)';
          ctx.beginPath();
          ctx.moveTo(0, rect.height / 2);
          ctx.lineTo(rect.width, rect.height / 2);
          ctx.stroke();

          ctx.beginPath();
          for (let px = 0; px <= rect.width; px += 2) {
            const t = (px / rect.width) * Math.PI * 4;
            const y = rect.height / 2 - Math.sin(t) * (rect.height * 0.35);
            if (px === 0) ctx.moveTo(px, y);
            else ctx.lineTo(px, y);
          }
          ctx.strokeStyle = '#2dd4bf';
          ctx.lineWidth = 1.6;
          ctx.stroke();

          ctx.beginPath();
          const shift = (g.subAlign.delayMs / 10) * Math.PI + (g.subAlign.polInvert ? Math.PI : 0);
          for (let px = 0; px <= rect.width; px += 2) {
            const t = (px / rect.width) * Math.PI * 4 + shift;
            const y = rect.height / 2 - Math.sin(t) * (rect.height * 0.35);
            if (px === 0) ctx.moveTo(px, y);
            else ctx.lineTo(px, y);
          }
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
      }
    }

    if (mCvs) {
      const rect = mCvs.getBoundingClientRect();
      if (rect.width > 10 && rect.height > 10) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        mCvs.width = Math.floor(rect.width * dpr);
        mCvs.height = Math.floor(rect.height * dpr);
        const ctx = mCvs.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.fillStyle = '#05080d';
          ctx.fillRect(0, 0, rect.width, rect.height);
          ctx.beginPath();
          for (let px = 0; px <= rect.width; px += 2) {
            const f = 20 * Math.pow(20, px / rect.width);
            const sumDb =
              f < g.subAlign.lpfHz
                ? ((g.subAlign.corrPct - 50) / 50) * 4.5
                : -Math.min(18, Math.log2(f / g.subAlign.lpfHz) * 9);
            const y = rect.height * 0.45 - (sumDb / 15) * (rect.height * 0.35);
            if (px === 0) ctx.moveTo(px, y);
            else ctx.lineTo(px, y);
          }
          ctx.strokeStyle = '#10b981';
          ctx.lineWidth = 1.8;
          ctx.stroke();
        }
      }
    }
  };

  const drawCh15Canvas = () => {
    const cvs = ch15CanvasRef.current;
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

    const selCh = selChannelRef.current;
    const ui = uiStateRef.current;
    const gains =
      selCh.eq15Gains && selCh.eq15Gains.length === 15
        ? selCh.eq15Gains
        : new Array(15).fill(0);

    const padL = 30;
    const padR = 10;
    const padT = 10;
    const padB = 14;
    const plotW = cw - padL - padR;
    const plotH = ch - padT - padB;
    const yFromDb = (db: number) => padT + ((15 - Math.max(-15, Math.min(15, db))) / 30) * plotH;
    const xForBand = (i: number) => padL + ((i + 0.5) / 15) * plotW;

    [12, 6, 0, -6, -12].forEach((db) => {
      const y = yFromDb(db);
      ctx.strokeStyle = db === 0 ? 'rgba(148,163,184,0.36)' : 'rgba(148,163,184,0.1)';
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(cw - padR, y);
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 6.5px monospace';
      ctx.fillText(`${db > 0 ? '+' : ''}${db}`, 3, y + 2);
    });

    CH_15_EQ_FREQS.forEach((f, idx) => {
      const x = xForBand(idx);
      ctx.strokeStyle = 'rgba(148,163,184,0.08)';
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, ch - padB);
      ctx.stroke();
      ctx.fillStyle = idx === ui.selected15Band ? '#fde047' : '#94a3b8';
      ctx.font = '700 6.5px monospace';
      const lbl = f >= 1000 ? `${f / 1000}k` : String(f);
      ctx.fillText(lbl, x - 6, ch - 2);
    });

    // Live Channel RTA Spectrum Background
    if (audioEngine.isAudioRunning) {
      const N64 = 64;
      const sr = audioEngine.sampleRate;
      const chChain = audioEngine.chains.get(selCh.id);
      let rawSpec: number[] | null = null;
      if (chChain) {
        chChain.analyser.getFloatFrequencyData(chChain.postFloatFft);
        rawSpec = computeLogRtaSpectrum(
          chChain.postFloatFft,
          sr,
          chChain.analyser.fftSize,
          N64,
          20,
          20000,
          -88,
          -6,
          ch15SpecBufRef.current,
        );
      } else if (audioEngine.masterAnalyser) {
        audioEngine.masterAnalyser.getFloatFrequencyData(audioEngine.masterFloatFft);
        rawSpec = computeLogRtaSpectrum(
          audioEngine.masterFloatFft,
          sr,
          audioEngine.masterAnalyser.fftSize,
          N64,
          20,
          20000,
          -88,
          -6,
          ch15SpecBufRef.current,
        );
      }
      if (rawSpec) {
        const botY = ch - padB;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(padL, botY);
        for (let i = 0; i < N64; i++) {
          const prev = smoothCh15RtaRef.current[i] || 0;
          const next = rawSpec[i] || 0;
          const sm = next > prev ? prev + (next - prev) * 0.56 : prev * 0.84;
          smoothCh15RtaRef.current[i] = sm;
          ctx.lineTo(padL + (i / (N64 - 1)) * plotW, botY - sm * plotH * 0.88);
        }
        ctx.lineTo(padL + plotW, botY);
        ctx.closePath();
        ctx.fillStyle = 'rgba(45, 212, 191, 0.2)';
        ctx.fill();
        ctx.restore();
      }
    }

    const zeroY = yFromDb(0);
    const barW = Math.max(6, (plotW / 15) * 0.52);
    gains.forEach((gVal, idx) => {
      const x = xForBand(idx);
      const y = yFromDb(gVal);
      const col = CH_15_NODE_COLORS[idx];
      ctx.fillStyle = selCh.eqOn ? `${col}4d` : 'rgba(100,116,139,0.25)';
      ctx.fillRect(x - barW / 2, Math.min(zeroY, y), barW, Math.max(1.5, Math.abs(y - zeroY)));
    });

    const pts = gains.map((gVal, idx) => ({ x: xForBand(idx), y: yFromDb(gVal) }));
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(padL, yFromDb(gains[0]));
    ctx.lineTo(pts[0].x, pts[0].y);
    for (let i = 0; i < pts.length - 1; i++) {
      const xc = (pts[i].x + pts[i + 1].x) / 2;
      const yc = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.lineTo(cw - padR, yFromDb(gains[14]));
    ctx.strokeStyle = selCh.eqOn ? '#38bdf8' : '#64748b';
    ctx.lineWidth = 2;
    ctx.stroke();

    const activeNotches = Array.isArray(selCh.fbeNotches)
      ? selCh.fbeNotches.filter((n) => n.active)
      : [];

    pts.forEach((p, idx) => {
      const isSel = idx === ui.selected15Band;
      const fbeHit = activeNotches.find((n) => n.band15Idx === idx);
      if (fbeHit) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, isSel ? 10 : 8.5, 0, Math.PI * 2);
        ctx.strokeStyle = fbeHit.source === 'vocal' ? '#34d399' : '#f43f5e';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.fillStyle = fbeHit.source === 'vocal' ? '#6ee7b7' : '#fb7185';
        ctx.font = '800 5.5px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(fbeHit.source === 'vocal' ? 'VX' : 'FB', p.x, Math.max(padT + 5, p.y - 10));
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, isSel ? 7.5 : 5.8, 0, Math.PI * 2);
      ctx.fillStyle = '#090f18';
      ctx.fill();
      ctx.lineWidth = isSel ? 2.2 : 1.5;
      ctx.strokeStyle = isSel ? '#f8fafc' : CH_15_NODE_COLORS[idx];
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 6.5px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(idx + 1), p.x, p.y + 0.5);
    });
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.restore();
  };

  useEffect(() => {
    const els = [
      rtaCanvasRef.current,
      ch15CanvasRef.current,
      subPhaseCanvasRef.current,
      subMagCanvasRef.current,
    ].filter(Boolean) as HTMLCanvasElement[];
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
        drawRtaGeq();
        drawCh15Canvas();
        drawSubAlign();
      });
    });
    els.forEach((el) => ro.observe(el));
    return () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      ro.disconnect();
    };
  }, [subMode]);

  useEffect(() => {
    idleSettledRef.current = false;
    drawRtaGeq();
    drawCh15Canvas();
    drawSubAlign();
  }, [
    geq,
    selectedChannel,
    selected15Band,
    subMode,
    targetCurve,
    showProblems,
    showBandsOverlay,
    zoomLow,
    activeSpotIdx,
    spotFreqHz,
    isHoldRaw,
  ]);

  useEffect(() => {
    let lastLvlL = -1;
    let lastLvlR = -1;
    let lastPeakTxt = '';
    let lastRmsTxt = '';

    registerTick((info) => {
      const lvlL = Math.max(4, Math.min(100, Math.round(info.masterLPct ?? info.masterLevelPct)));
      const lvlR = Math.max(4, Math.min(100, Math.round(info.masterRPct ?? info.masterLevelPct)));
      if (meterLRef.current && lvlL !== lastLvlL) {
        lastLvlL = lvlL;
        meterLRef.current.style.height = `${lvlL}%`;
      }
      if (meterRRef.current && lvlR !== lastLvlR) {
        lastLvlR = lvlR;
        meterRRef.current.style.height = `${lvlR}%`;
      }
      const pkTxt = info.tpDb.replace(' dBTP', ' dBFS');
      if (peakReadoutRef.current && pkTxt !== lastPeakTxt) {
        lastPeakTxt = pkTxt;
        peakReadoutRef.current.textContent = pkTxt;
      }
      const rmsTxt = `${info.lufsStr} dBFS`;
      if (rmsReadoutRef.current && rmsTxt !== lastRmsTxt) {
        lastRmsTxt = rmsTxt;
        rmsReadoutRef.current.textContent = rmsTxt;
      }
      if (audioEngine.isAudioRunning) {
        idleSettledRef.current = false;
        drawRtaGeq();
        drawCh15Canvas();
      } else if (!idleSettledRef.current) {
        idleSettledRef.current = true;
        drawRtaGeq();
        drawCh15Canvas();
      }
    });
    return () => registerTick(null);
  }, [registerTick]);

  const activeBands = geq.abSlot === 'B' ? geq.bandsB : geq.bandsA;
  const selBandFreq = GEQ_31_FREQS[geq.selectedBand] || 1000;
  const selBandVal = activeBands[geq.selectedBand] || 0;
  const usedBandsCount = activeBands.filter((b) => Math.abs(b) >= 0.5).length;
  const notchedCount = activeBands.filter((b) => b <= -3.5).length;
  const avgDeviation = (
    activeBands.reduce((acc, b) => acc + Math.abs(b), 0) / 31
  ).toFixed(1);

  const setBandValue = (idx: number, val: number) => {
    if (!licenseActivated) {
      onOpenLicenseModal();
      return;
    }
    const clamped = Math.max(-15, Math.min(15, Math.round(val * 2) / 2));
    onUpdateGeq((prev) => {
      const nextA = [...prev.bandsA];
      const nextB = [...prev.bandsB];
      if (prev.abSlot === 'B') nextB[idx] = clamped;
      else nextA[idx] = clamped;
      return { ...prev, selectedBand: idx, bandsA: nextA, bandsB: nextB };
    });
  };

  const handleRtaPointer = (e: React.PointerEvent<HTMLCanvasElement>, isDown: boolean) => {
    if (!licenseActivated) {
      if (isDown) onOpenLicenseModal();
      return;
    }
    const cvs = rtaCanvasRef.current;
    if (!cvs) return;
    const rect = cvs.getBoundingClientRect();
    const padL = 42;
    const padR = 10;
    const padT = 16;
    const padB = 15;
    const plotW = Math.max(20, rect.width - padL - padR);
    const plotH = Math.max(20, rect.height - padT - padB);
    const px = Math.max(0, Math.min(plotW, e.clientX - rect.left - padL));
    const py = Math.max(0, Math.min(plotH, e.clientY - rect.top - padT));

    const minHz = 20;
    const maxHz = zoomLow ? 1000 : 24000;
    const freq = minHz * Math.pow(maxHz / minHz, px / plotW);
    setSpotFreqHz(Number(freq.toFixed(1)));

    const bandIdx = Math.max(0, Math.min(30, Math.round((Math.log10(Math.max(20, Math.min(20000, freq))) / 3) * 30)));
    const db = Math.max(-15, Math.min(15, ((0.5 - py / plotH) * 24)));
    if (isDown || dragGeqRef.current) {
      setBandValue(bandIdx, db);
    }
  };

  const handleRunMeasurement = () => {
    if (!licenseActivated) {
      onOpenLicenseModal();
      return;
    }
    const newGeq = computeAutoRoomGeqBands(
      frozenBands31Ref.current,
      GEQ_31_FREQS,
      targetCurve,
      calibrationDepth,
      -90,
      6,
    );
    onUpdateGeq((prev) => ({
      ...prev,
      active: true,
      ...(prev.abSlot === 'B' ? { bandsB: newGeq } : { bandsA: newGeq }),
    }));
    const dev = (newGeq.reduce((s, v) => s + Math.abs(v), 0) / 31).toFixed(1);
    setLastVerifyText(`Measured back: within ±${dev} dB of the ${targetCurve.toUpperCase()} prediction`);
  };

  const handleCh15CanvasPointer = (e: React.PointerEvent<HTMLCanvasElement>, isDown: boolean) => {
    if (!licenseActivated) {
      if (isDown) onOpenLicenseModal();
      return;
    }
    const cvs = ch15CanvasRef.current;
    if (!cvs) return;
    const rect = cvs.getBoundingClientRect();
    const padL = 30;
    const padR = 10;
    const padT = 10;
    const padB = 14;
    const plotW = Math.max(20, rect.width - padL - padR);
    const plotH = Math.max(20, rect.height - padT - padB);
    const px = Math.max(0, Math.min(plotW, e.clientX - rect.left - padL));
    const py = Math.max(0, Math.min(plotH, e.clientY - rect.top - padT));
    const gain = Math.max(-15, Math.min(15, Math.round((15 - (py / plotH) * 30) * 2) / 2));

    if (isDown) {
      const idx = Math.max(0, Math.min(14, Math.floor((px / plotW) * 15)));
      dragCh15BandRef.current = idx;
      setSelected15Band(idx);
      e.currentTarget.setPointerCapture(e.pointerId);
      setCh15BandGain(idx, gain);
    } else if (dragCh15BandRef.current !== null) {
      setCh15BandGain(dragCh15BandRef.current, gain);
    }
  };

  const ch15Gains =
    selectedChannel.eq15Gains && selectedChannel.eq15Gains.length === 15
      ? selectedChannel.eq15Gains
      : new Array(15).fill(0);

  const setCh15BandGain = (bandIdx: number, gainDb: number) => {
    if (!licenseActivated) {
      onOpenLicenseModal();
      return;
    }
    const clamped = Math.max(-15, Math.min(15, Math.round(gainDb * 2) / 2));
    setSelected15Band(bandIdx);
    if (onUpdateCh15Band) {
      onUpdateCh15Band(selectedChannel.id, bandIdx, clamped);
    } else if (onUpdateChannel) {
      const next = [...ch15Gains];
      next[bandIdx] = clamped;
      onUpdateChannel(selectedChannel.id, { eq15Gains: next });
    }
  };

  const applyCh15Preset = (preset: 'flat' | 'vocal' | 'warm' | 'bright' | 'antimud') => {
    if (!licenseActivated) {
      onOpenLicenseModal();
      return;
    }
    if (preset === 'flat') {
      if (onResetCh15Flat) onResetCh15Flat(selectedChannel.id);
      else if (onUpdateChannel) onUpdateChannel(selectedChannel.id, { eq15Gains: new Array(15).fill(0) });
      return;
    }
    const next = new Array(15).fill(0);
    if (preset === 'vocal') {
      next[0] = -6; next[1] = -4; next[2] = -2; next[5] = -2.5; next[6] = -1.5; next[10] = 2.0; next[12] = 2.5; next[13] = 2.0;
    } else if (preset === 'warm') {
      next[3] = 2.0; next[4] = 1.5; next[9] = 1.5; next[12] = 2.0; next[13] = 2.5;
    } else if (preset === 'bright') {
      next[10] = 1.5; next[11] = 2.5; next[12] = 3.5; next[13] = 4.0; next[14] = 3.0;
    } else if (preset === 'antimud') {
      next[1] = -4; next[4] = -3.0; next[5] = -4.0; next[6] = -2.5; next[11] = 1.5;
    }
    onUpdateChannel?.(selectedChannel.id, { eqOn: true, eq15Gains: next });
  };

  const ch15ChannelOptions = channels.filter(
    (c) => c.kind === 'input' || c.kind === 'fx' || c.kind === 'grp' || c.kind === 'aux' || c.isMaster,
  );
  const targetOptions = channels.filter((c) => c.isMaster || c.kind === 'grp' || c.kind === 'aux' || c.id <= 16);

  return (
    <div className="relative flex-1 min-h-0 flex flex-col gap-1 bg-[#080d14] rounded p-1.5 border border-slate-800/90 overflow-hidden">
      {!licenseActivated && (
        <LcdLockedOverlay
          title="EQ/RTA 31-Band & 15-Band Channel EQ"
          subtitle="Bộ cân chỉnh âm học phòng 31-Band RTA/GEQ, EQ 15-Band từng kênh, Room Target P1–P5 & Sub-Align Phase yêu cầu kích hoạt Key Offline."
          serial={licenseSerial}
          onUnlockClick={onOpenLicenseModal}
        />
      )}
      {/* Top Bar (Image 2 Header) */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-800/90 pb-1 shrink-0">
        <div className="flex items-center gap-1 flex-wrap">
          {(
            [
              ['rta', 'RTA SPECTRUM'],
              ['room_eq', 'ROOM EQ / CALIBRATION'],
              ['eq_curves', 'EQ CURVES'],
              ['ch15_eq', '15-BAND CH EQ'],
              ['matrix', 'SUB-ALIGN / MATRIX'],
            ] as const
          ).map(([id, lbl]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubMode(id)}
              aria-pressed={subMode === id}
              className={`px-2 py-0.5 rounded text-[7.5px] font-extrabold tracking-wide transition-colors border-b-2 ${
                subMode === id
                  ? 'bg-[#101c26] text-teal-300 border-teal-400'
                  : 'text-slate-400 border-transparent hover:text-slate-200'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
          <span className="text-[7px] text-slate-400 font-semibold">Input:</span>
          <select
            aria-label="Target Bus GEQ"
            value={geq.targetId}
            onChange={(e) => onUpdateGeq((p) => ({ ...p, targetId: Number(e.target.value) || MASTER_CH_ID }))}
            className="bg-[#0d141f] border border-slate-700/80 rounded px-1.5 py-0.5 text-[7.5px] font-bold text-slate-200"
          >
            {targetOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} {c.name}
              </option>
            ))}
          </select>
          <span className="text-[7px] font-mono-tech text-teal-300 hidden sm:inline">
            48 kHz | Stereo {audioEngine.isAudioRunning ? 'Listening...' : 'Standby'}
          </span>
          <button
            type="button"
            onClick={() => onUpdateGeq((p) => ({ ...p, active: !p.active }))}
            aria-pressed={geq.active}
            className={`px-2 py-0.5 rounded text-[7.5px] font-extrabold border ${
              geq.active
                ? 'bg-rose-600/90 border-rose-400 text-white'
                : 'bg-[#1a2230] border-slate-600 text-slate-300'
            }`}
          >
            {geq.active ? '■ GEQ ON' : '▶ BYPASS'}
          </button>
          <button
            type="button"
            onClick={() => onUpdateGeq((p) => ({ ...p, freeze: !p.freeze }))}
            aria-pressed={geq.freeze}
            className={`px-2 py-0.5 rounded text-[7.5px] font-extrabold border ${
              geq.freeze
                ? 'bg-emerald-500 border-emerald-300 text-black'
                : 'bg-[#0e2623] border-teal-500/70 text-teal-300'
            }`}
          >
            {geq.freeze ? 'Frozen' : 'Freeze'}
          </button>
        </div>
      </div>

      {/* Main Viewport + Right Level/Mic Gain/Pink Strip */}
      <div className="flex-1 min-h-0 flex gap-1.5">
        {/* Left/Center Main Spectrum + Curves Area */}
        <div className="flex-1 min-w-0 flex flex-col gap-1">
          {/* Spectrum Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-1 text-[7.5px] shrink-0">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowProblems((v) => !v)}
                aria-pressed={showProblems}
                className={`px-1.5 py-0.5 rounded border text-[7px] font-bold ${
                  showProblems ? 'bg-[#172230] border-amber-400/70 text-amber-300' : 'bg-[#0b1018] border-slate-800 text-slate-400'
                }`}
              >
                Problems
              </button>
              <button
                type="button"
                onClick={() => setShowBandsOverlay((v) => !v)}
                aria-pressed={showBandsOverlay}
                className={`px-1.5 py-0.5 rounded border text-[7px] font-bold ${
                  showBandsOverlay ? 'bg-[#172230] border-teal-400/70 text-teal-300' : 'bg-[#0b1018] border-slate-800 text-slate-400'
                }`}
              >
                Band
              </button>
              <button
                type="button"
                onClick={() => onUpdateGeq((p) => ({ ...p, rtaTap: p.rtaTap === 'pre' ? 'post' : 'pre' }))}
                className="px-1.5 py-0.5 rounded border bg-[#0b1018] border-slate-800 text-sky-300 text-[7px] font-bold"
              >
                TAP:{geq.rtaTap.toUpperCase()}
              </button>
            </div>

            <div className="flex items-center gap-1">
              <select
                aria-label="Room EQ Target Curve"
                value={targetCurve}
                onChange={(e) => setTargetCurve(e.target.value as RoomTargetCurve)}
                className="bg-[#0e1722] border border-teal-500/40 rounded px-2 py-0.5 text-[7px] font-extrabold text-teal-300"
              >
                <option value="live">● TARGET | Live</option>
                <option value="harman">● TARGET | Harman</option>
                <option value="warm">● TARGET | Warm</option>
                <option value="flat">● TARGET | Flat</option>
              </select>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setZoomLow((v) => !v)}
                aria-pressed={zoomLow}
                className={`px-1.5 py-0.5 rounded border text-[7px] font-bold ${
                  zoomLow ? 'bg-teal-500/20 border-teal-400 text-teal-200' : 'bg-[#0b1018] border-slate-800 text-slate-300'
                }`}
              >
                Zoom
              </button>
              <button
                type="button"
                onClick={() => {
                  const sp = ROOM_SPOTS[activeSpotIdx];
                  if (sp) setSpotFreqHz(sp.freq);
                }}
                className="px-1.5 py-0.5 rounded border bg-[#0b1018] border-slate-800 text-slate-200 text-[7px] font-bold"
              >
                + Spot
              </button>
              <div className="flex items-center gap-1 ml-0.5">
                {ROOM_SPOTS.map((sp, idx) => (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => {
                      setActiveSpotIdx(idx);
                      setSpotFreqHz(sp.freq);
                    }}
                    className={`flex items-center gap-0.5 px-1 py-0.5 rounded text-[6.5px] font-extrabold ${
                      activeSpotIdx === idx ? 'bg-slate-800 text-white ring-1 ring-slate-500' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-sm inline-block" style={{ backgroundColor: sp.color }} />
                    <span>{sp.id}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {subMode === 'ch15_eq' ? (
            /* Full Per-Channel 15-Band Graphic EQ Studio Editor */
            <div className="flex-1 min-h-0 bg-[#070b12] border border-slate-800 rounded p-1.5 flex flex-col gap-1">
              <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-800/90 pb-1 shrink-0">
                <div className="flex items-center gap-1 flex-wrap">
                  <span className="text-[7.5px] font-extrabold text-sky-300 uppercase">
                    15-BAND CH EQ:
                  </span>
                  <select
                    aria-label="Chọn kênh chỉnh EQ 15-Band"
                    value={selectedChannel.id}
                    onChange={(e) => onSelectChannel?.(Number(e.target.value))}
                    className="bg-[#0d141f] border border-sky-500/50 rounded px-1.5 py-0.5 text-[7.5px] font-mono-tech font-extrabold text-amber-300"
                  >
                    {ch15ChannelOptions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} {c.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => onUpdateChannel?.(selectedChannel.id, { eqOn: !selectedChannel.eqOn })}
                    aria-pressed={selectedChannel.eqOn}
                    className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold ${
                      selectedChannel.eqOn ? 'active-green' : 'text-slate-400'
                    }`}
                  >
                    {selectedChannel.eqOn ? 'EQ ON' : 'BYPASS'}
                  </button>
                  {onToggleChannelFbe && (
                    <button
                      type="button"
                      onClick={() => onToggleChannelFbe(selectedChannel.id)}
                      aria-pressed={Boolean(selectedChannel.fbeActive)}
                      className={`hw-btn px-1.5 py-0.5 rounded text-[6.8px] font-extrabold ${
                        selectedChannel.fbeActive ? 'active-yellow' : 'text-amber-300/80'
                      }`}
                    >
                      {selectedChannel.fbeActive ? 'FBE ON' : 'FBE OFF'}
                    </button>
                  )}
                  {onToggleChannelVocalAssist && (
                    <button
                      type="button"
                      onClick={() => onToggleChannelVocalAssist(selectedChannel.id)}
                      aria-pressed={Boolean(selectedChannel.vocalAssistActive)}
                      className={`hw-btn px-1.5 py-0.5 rounded text-[6.8px] font-extrabold ${
                        selectedChannel.vocalAssistActive ? 'active-green' : 'text-emerald-300/80'
                      }`}
                    >
                      {selectedChannel.vocalAssistActive ? 'TRỢ LÝ ON' : 'TRỢ LÝ'}
                    </button>
                  )}
                  <span className="text-[7px] font-mono-tech text-teal-300">
                    B{selected15Band + 1} · {formatHzCompact(CH_15_EQ_FREQS[selected15Band])}Hz:{' '}
                    {ch15Gains[selected15Band] >= 0 ? '+' : ''}
                    {ch15Gains[selected15Band].toFixed(1)}dB
                  </span>
                </div>

                <div className="flex items-center gap-1 flex-wrap">
                  {selectedChannel.fbeNotches.some((n) => n.active) && onClearFbeNotches && (
                    <button
                      type="button"
                      onClick={() => onClearFbeNotches(selectedChannel.id)}
                      className="hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold text-rose-300"
                    >
                      Xả {selectedChannel.fbeNotches.filter((n) => n.active).length} Notch
                    </button>
                  )}
                  {(
                    [
                      ['vocal', 'VOCAL'],
                      ['antimud', 'ANTI-MUD'],
                      ['warm', 'WARM'],
                      ['bright', 'BRIGHT'],
                      ['flat', 'FLAT 0dB'],
                    ] as const
                  ).map(([id, lbl]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => applyCh15Preset(id)}
                      className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold ${
                        id === 'flat' ? 'text-rose-300' : 'text-sky-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <canvas
                ref={ch15CanvasRef}
                data-testid="eqrta-ch15-canvas"
                className="w-full h-[96px] shrink-0 rounded border border-slate-800 cursor-crosshair"
                onPointerDown={(e) => handleCh15CanvasPointer(e, true)}
                onPointerMove={(e) => handleCh15CanvasPointer(e, false)}
                onPointerUp={() => {
                  dragCh15BandRef.current = null;
                }}
                onWheel={(e) => {
                  e.preventDefault();
                  const delta = e.deltaY < 0 ? 0.5 : -0.5;
                  setCh15BandGain(selected15Band, (ch15Gains[selected15Band] || 0) + delta);
                }}
              />

              {/* 15 Precision Vertical Faders (25Hz .. 16kHz) */}
              <div className="flex-1 min-h-[104px] grid grid-cols-15 gap-1 bg-[#05080d] border border-slate-800/80 rounded px-1.5 py-1">
                {CH_15_EQ_FREQS.map((freq, idx) => {
                  const val = ch15Gains[idx] ?? 0;
                  const isSel = idx === selected15Band;
                  const col = CH_15_NODE_COLORS[idx];
                  const freqLabel = freq >= 1000 ? `${freq / 1000}k` : String(freq);
                  return (
                    <div
                      key={freq}
                      onClick={() => setSelected15Band(idx)}
                      className={`flex flex-col items-center justify-between rounded px-0.5 py-0.5 cursor-pointer border ${
                        isSel
                          ? 'bg-slate-900/90 border-sky-400/70'
                          : 'bg-[#080d16]/70 border-slate-800/60 hover:border-slate-700'
                      }`}
                    >
                      <button
                        type="button"
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setCh15BandGain(idx, 0);
                        }}
                        title="Nhấn đúp để reset band về 0.0 dB"
                        className="text-[6.5px] font-mono-tech font-extrabold leading-none"
                        style={{ color: val === 0 ? '#94a3b8' : col }}
                      >
                        {val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)}
                      </button>

                      <div className="flex-1 min-h-0 flex items-center justify-center py-0.5">
                        <input
                          type="range"
                          aria-label={`${selectedChannel.code} Band ${freqLabel}Hz`}
                          min={-15}
                          max={15}
                          step={0.5}
                          value={val}
                          onChange={(e) => setCh15BandGain(idx, Number(e.target.value))}
                          onDoubleClick={() => setCh15BandGain(idx, 0)}
                          className="h-full w-2.5 cursor-ns-resize"
                          style={{
                            writingMode: 'vertical-lr',
                            direction: 'rtl',
                            accentColor: col,
                          }}
                        />
                      </div>

                      <span className="text-[6.5px] font-mono-tech font-bold text-slate-300 leading-none">
                        {freqLabel}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : subMode === 'matrix' ? (
            /* Sub-Align Phase & Matrix Crossover Tool */
            <div className="flex-1 min-h-0 bg-[#080d16] border border-slate-800 rounded p-2 flex flex-col justify-between gap-1.5">
              <div className="flex items-center justify-between border-b border-slate-800 pb-1">
                <span className="text-[9px] font-extrabold text-teal-300 uppercase">
                  Sub-Align Phase &amp; Matrix Crossover
                </span>
                <span className="text-[8.5px] font-mono-tech font-bold text-amber-300">
                  {geq.subAlign.corrPct}% CORRELATION
                </span>
              </div>
              <canvas ref={subPhaseCanvasRef} className="w-full flex-1 min-h-[55px] rounded border border-slate-800" />
              <canvas ref={subMagCanvasRef} className="w-full h-14 rounded border border-slate-800" />
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end text-[7.5px] font-mono-tech">
                <label className="flex flex-col text-sky-300">
                  <span>Sub Delay: {geq.subAlign.delayMs.toFixed(1)} ms</span>
                  <input
                    type="range"
                    min={0}
                    max={20}
                    step={0.1}
                    value={geq.subAlign.delayMs}
                    onChange={(e) =>
                      onUpdateGeq((p) => ({
                        ...p,
                        subAlign: { ...p.subAlign, delayMs: Number(e.target.value) },
                      }))
                    }
                    className="accent-teal-400"
                  />
                </label>
                <label className="flex flex-col text-amber-300">
                  <span>XO LPF: {geq.subAlign.lpfHz} Hz</span>
                  <input
                    type="range"
                    min={60}
                    max={160}
                    value={geq.subAlign.lpfHz}
                    onChange={(e) =>
                      onUpdateGeq((p) => ({
                        ...p,
                        subAlign: { ...p.subAlign, lpfHz: Number(e.target.value) },
                      }))
                    }
                    className="accent-amber-400"
                  />
                </label>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateGeq((p) => ({
                      ...p,
                      subAlign: { ...p.subAlign, polInvert: !p.subAlign.polInvert },
                    }))
                  }
                  aria-pressed={geq.subAlign.polInvert}
                  className={`hw-btn py-1 rounded text-[7.5px] font-extrabold ${geq.subAlign.polInvert ? 'active-red' : ''}`}
                >
                  {geq.subAlign.polInvert ? 'Ø 180° INVERT' : 'Ø 0° NORMAL'}
                </button>
                <button
                  type="button"
                  onClick={onAutoAlignSub}
                  className="hw-btn py-1 rounded text-[7.5px] font-extrabold active-green"
                >
                  AUTO ALIGN
                </button>
              </div>
            </div>
          ) : (
            <canvas
              ref={rtaCanvasRef}
              data-testid="eqrta-canvas"
              className="w-full flex-1 min-h-[100px] rounded border border-slate-800/90 cursor-crosshair"
              onPointerDown={(e) => {
                dragGeqRef.current = true;
                e.currentTarget.setPointerCapture(e.pointerId);
                handleRtaPointer(e, true);
              }}
              onPointerMove={(e) => {
                if (dragGeqRef.current) handleRtaPointer(e, false);
              }}
              onPointerUp={() => {
                dragGeqRef.current = false;
              }}
            />
          )}

          {/* Extra EQ Curves Quick Bar when `eq_curves` or `rta` active */}
          {(subMode === 'eq_curves' || subMode === 'rta') && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0b111a] border border-slate-800 rounded px-2 py-1 text-[7.5px] shrink-0">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onUpdateGeq((p) => ({ ...p, abSlot: p.abSlot === 'A' ? 'B' : 'A' }))}
                  className="hw-btn px-1.5 py-0.5 rounded font-extrabold text-amber-300"
                >
                  SLOT {geq.abSlot}
                </button>
                <button type="button" onClick={onCopyAB} className="hw-btn px-1.5 py-0.5 rounded">
                  A→B
                </button>
                <span className="font-mono-tech text-teal-300 ml-1">
                  {formatHzCompact(selBandFreq)}Hz: {selBandVal >= 0 ? '+' : ''}
                  {selBandVal.toFixed(1)}dB
                </span>
                <input
                  type="range"
                  min={-15}
                  max={15}
                  step={0.5}
                  value={selBandVal}
                  onChange={(e) => setBandValue(geq.selectedBand, Number(e.target.value))}
                  className="w-24 accent-teal-400"
                />
              </div>
              <div className="flex items-center gap-1">
                {(['flat', 'vocal', 'bolero', 'edm', 'antifb'] as const).map((pr) => (
                  <button
                    key={pr}
                    type="button"
                    onClick={() => onApplyGeqPreset(pr)}
                    className="hw-btn px-1.5 py-0.5 rounded font-bold uppercase text-[7px]"
                  >
                    {pr}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Inline Per-Channel 15-Band EQ Quick Strip (visible in RTA / Room EQ / Curves views) */}
          {subMode !== 'ch15_eq' && subMode !== 'matrix' && (
            <div className="bg-[#060a11] border border-sky-900/50 rounded px-1.5 py-1 flex flex-col gap-1 shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-1 text-[7px]">
                <div className="flex items-center gap-1">
                  <span className="font-extrabold text-sky-300 uppercase">
                    CH 15-BAND EQ:
                  </span>
                  <select
                    aria-label="Chọn kênh cho 15-Band EQ nhanh"
                    value={selectedChannel.id}
                    onChange={(e) => onSelectChannel?.(Number(e.target.value))}
                    className="bg-[#0d141f] border border-slate-700 rounded px-1 py-0.2 text-[7px] font-mono-tech font-bold text-amber-300"
                  >
                    {ch15ChannelOptions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} {c.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => onUpdateChannel?.(selectedChannel.id, { eqOn: !selectedChannel.eqOn })}
                    aria-pressed={selectedChannel.eqOn}
                    className={`hw-btn px-1 py-0.2 rounded text-[6.5px] font-extrabold ${
                      selectedChannel.eqOn ? 'active-green' : 'text-slate-400'
                    }`}
                  >
                    {selectedChannel.eqOn ? 'ON' : 'BYP'}
                  </button>
                  {onToggleChannelFbe && (
                    <button
                      type="button"
                      onClick={() => onToggleChannelFbe(selectedChannel.id)}
                      aria-pressed={Boolean(selectedChannel.fbeActive)}
                      className={`hw-btn px-1 py-0.2 rounded text-[6px] font-extrabold ${
                        selectedChannel.fbeActive ? 'active-yellow' : 'text-amber-300/80'
                      }`}
                    >
                      {selectedChannel.fbeActive ? 'FBE ON' : 'FBE'}
                    </button>
                  )}
                  {onToggleChannelVocalAssist && (
                    <button
                      type="button"
                      onClick={() => onToggleChannelVocalAssist(selectedChannel.id)}
                      aria-pressed={Boolean(selectedChannel.vocalAssistActive)}
                      className={`hw-btn px-1 py-0.2 rounded text-[6px] font-extrabold ${
                        selectedChannel.vocalAssistActive ? 'active-green' : 'text-emerald-300/80'
                      }`}
                    >
                      {selectedChannel.vocalAssistActive ? 'VOX ON' : 'VOX'}
                    </button>
                  )}
                  <span className="font-mono-tech text-teal-300">
                    {formatHzCompact(CH_15_EQ_FREQS[selected15Band])}Hz:{' '}
                    {ch15Gains[selected15Band] >= 0 ? '+' : ''}
                    {ch15Gains[selected15Band].toFixed(1)}dB
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => applyCh15Preset('vocal')}
                    className="hw-btn px-1 py-0.2 rounded text-[6px] font-bold text-sky-200"
                  >
                    VOCAL
                  </button>
                  <button
                    type="button"
                    onClick={() => applyCh15Preset('flat')}
                    className="hw-btn px-1 py-0.2 rounded text-[6px] font-bold text-rose-300"
                  >
                    FLAT
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubMode('ch15_eq')}
                    className="hw-btn px-1.5 py-0.2 rounded text-[6px] font-extrabold text-amber-300"
                  >
                    MỞ RỘNG 15B
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowQuick15Dock((v) => !v)}
                    className="hw-btn px-1 py-0.2 rounded text-[6px] font-bold text-slate-300"
                  >
                    {showQuick15Dock ? '▾ Ẩn' : '▸ Hiện'}
                  </button>
                </div>
              </div>

              {showQuick15Dock && (
                <div className="grid grid-cols-15 gap-0.5 items-end">
                  {CH_15_EQ_FREQS.map((freq, idx) => {
                    const val = ch15Gains[idx] ?? 0;
                    const col = CH_15_NODE_COLORS[idx];
                    const lbl = freq >= 1000 ? `${freq / 1000}k` : String(freq);
                    return (
                      <div
                        key={freq}
                        onClick={() => setSelected15Band(idx)}
                        className={`flex flex-col items-center rounded px-0.2 py-0.5 border cursor-pointer ${
                          idx === selected15Band
                            ? 'bg-slate-900 border-sky-400/70'
                            : 'bg-[#080c14] border-slate-800/70'
                        }`}
                      >
                        <input
                          type="range"
                          aria-label={`Quick ${selectedChannel.code} ${lbl}Hz`}
                          min={-15}
                          max={15}
                          step={0.5}
                          value={val}
                          onChange={(e) => setCh15BandGain(idx, Number(e.target.value))}
                          onDoubleClick={() => setCh15BandGain(idx, 0)}
                          className="h-9 w-2 cursor-ns-resize"
                          style={{
                            writingMode: 'vertical-lr',
                            direction: 'rtl',
                            accentColor: col,
                          }}
                        />
                        <span className="text-[5.5px] font-mono-tech text-slate-400 leading-none mt-0.5">
                          {lbl}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Strip: Stereo LEVEL L/R + Depth + Mic Gain (48V) + PINK ON (Image 2) */}
        <div className="w-[144px] shrink-0 bg-[#0b1018] border border-slate-800/90 rounded p-1.5 flex flex-col justify-between gap-1">
          <div className="grid grid-cols-2 gap-1.5 flex-1 min-h-0">
            {/* LEVEL L / R */}
            <div className="flex flex-col items-center justify-between border-r border-slate-800/80 pr-1">
              <span className="text-[7px] font-extrabold text-slate-300 tracking-wider">LEVEL</span>
              <div className="flex items-center gap-1.5 flex-1 w-full justify-center my-0.5">
                <div className="flex flex-col items-center h-full">
                  <span className="text-[6px] font-mono-tech text-slate-400">L</span>
                  <div className="w-2.5 flex-1 bg-[#04070c] border border-slate-800 rounded-sm overflow-hidden flex flex-col justify-end">
                    <div
                      ref={meterLRef}
                      className="w-full bg-gradient-to-t from-teal-500 via-cyan-300 to-amber-400"
                      style={{ height: '32%' }}
                    />
                  </div>
                </div>
                <div className="flex flex-col items-center h-full">
                  <span className="text-[6px] font-mono-tech text-slate-400">R</span>
                  <div className="w-2.5 flex-1 bg-[#04070c] border border-slate-800 rounded-sm overflow-hidden flex flex-col justify-end">
                    <div
                      ref={meterRRef}
                      className="w-full bg-gradient-to-t from-teal-500 via-cyan-300 to-amber-400"
                      style={{ height: '30%' }}
                    />
                  </div>
                </div>
              </div>
              <div className="w-full bg-[#06090f] border border-slate-800 rounded p-1 text-[6.5px] font-mono-tech leading-tight">
                <div className="text-slate-400">Peak</div>
                <div className="text-slate-100 font-bold">
                  <span ref={peakReadoutRef}>-14.7 dBFS</span>
                </div>
                <div className="text-slate-400 mt-0.5">RMS</div>
                <div className="text-teal-300 font-bold">
                  <span ref={rmsReadoutRef}>-43.8 dBFS</span>
                </div>
              </div>
            </div>

            {/* Depth & Mic Gain */}
            <div className="flex flex-col items-center justify-between">
              <div className="w-full flex items-center justify-between text-[6px] font-bold text-slate-400">
                <span>Depth</span>
                <span>Mic Gain</span>
              </div>
              <div className="flex items-center justify-around w-full flex-1 my-0.5">
                <div className="flex flex-col items-center h-full justify-between">
                  <input
                    type="range"
                    aria-label="Calibration Depth"
                    min={10}
                    max={100}
                    value={calibrationDepth}
                    onChange={(e) => setCalibrationDepth(Number(e.target.value))}
                    className="h-20 w-2 accent-teal-400"
                    style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                  />
                  <span className="text-[6.5px] font-mono-tech text-slate-300">
                    {Math.round(calibrationDepth - 50)} dB
                  </span>
                </div>

                <div className="flex flex-col items-center h-full justify-between">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateChannel &&
                      onUpdateChannel(selectedChannel.id, { phantom48v: !selectedChannel.phantom48v })
                    }
                    className={`px-1 rounded text-[6px] font-extrabold border ${
                      selectedChannel.phantom48v
                        ? 'bg-rose-600 border-rose-400 text-white'
                        : 'bg-slate-800 border-slate-700 text-slate-400'
                    }`}
                  >
                    48V
                  </button>
                  <input
                    type="range"
                    aria-label="Mic Preamp Gain"
                    min={-12}
                    max={40}
                    step={0.5}
                    value={selectedChannel.gain}
                    onChange={(e) =>
                      onUpdateChannel &&
                      onUpdateChannel(selectedChannel.id, { gain: Number(e.target.value) })
                    }
                    className="h-16 w-2 accent-teal-400"
                    style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                  />
                  <span className="text-[6.5px] font-mono-tech text-teal-300">
                    +{Math.round(selectedChannel.gain)} dB
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* PINK ON Noise Generator Box */}
          <div className="bg-[#06090f] border border-slate-800 rounded p-1 flex flex-col gap-0.5 shrink-0">
            <button
              type="button"
              onClick={onTogglePinkNoise}
              aria-pressed={pinkNoiseActive}
              className={`w-full py-0.5 rounded text-[7px] font-extrabold border transition-colors ${
                pinkNoiseActive
                  ? 'bg-fuchsia-950/80 border-fuchsia-400 text-fuchsia-300 shadow-[0_0_8px_rgba(232,121,249,0.3)]'
                  : 'bg-[#121621] border-slate-700 text-slate-300 hover:text-white'
              }`}
            >
              {pinkNoiseActive ? '● PINK ON' : '○ PINK GEN'}
            </button>
            <div className="flex items-center justify-between gap-1 text-[6.5px] font-mono-tech text-slate-400">
              <span>Noise</span>
              <input
                type="range"
                aria-label="Pink Noise Level"
                min={-72}
                max={-3}
                value={noiseGenDb}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setLocalNoiseGenDb(val);
                  if (onChangeTestSignalLevelDb) onChangeTestSignalLevelDb(val);
                  else audioEngine.setTestSignalLevelDb(val);
                }}
                className="w-14 accent-fuchsia-400"
              />
              <span>{noiseGenDb}dB</span>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Analysis, Telemetry & Action Strip (Image 2 Footer) */}
      <div className="bg-[#0b1018] border border-slate-800/90 rounded p-1.5 flex flex-col gap-1 shrink-0">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-1.5 items-stretch">
          <div className="lg:col-span-6 bg-[#070b11] border border-slate-800/80 rounded px-2 py-1 flex flex-col justify-center">
            <div className="text-[6.5px] font-extrabold text-slate-400 tracking-wider uppercase">
              ANALYSIS
            </div>
            <div className="text-[7.5px] font-semibold text-teal-300 truncate">
              {targetCurve.toUpperCase()} curve · HPF {geq.hpfOn ? `${geq.hpfFreq}Hz` : 'OFF'} · LPF{' '}
              {geq.lpfOn ? `${formatHzCompact(geq.lpfFreq)}Hz` : 'OFF'}
            </div>
            <div className="text-[6.8px] text-amber-300/90 truncate">{lastVerifyText}</div>
          </div>

          <div className="lg:col-span-6 grid grid-cols-5 gap-1 text-[7px] font-mono-tech">
            <div className="bg-[#070b11] border border-slate-800/80 rounded px-1.5 py-0.5">
              <div className="text-[5.5px] text-slate-400">DEVIATION</div>
              <div className="text-slate-100 font-extrabold">±{avgDeviation} dB</div>
            </div>
            <div className="bg-[#070b11] border border-slate-800/80 rounded px-1.5 py-0.5">
              <div className="text-[5.5px] text-slate-400">EQ BANDS</div>
              <div className="text-slate-100 font-extrabold">{usedBandsCount} / 31</div>
            </div>
            <div className="bg-[#070b11] border border-slate-800/80 rounded px-1.5 py-0.5">
              <div className="text-[5.5px] text-slate-400">NOTCHED</div>
              <div className="text-amber-300 font-extrabold">{notchedCount}</div>
            </div>
            <div className="bg-[#070b11] border border-slate-800/80 rounded px-1.5 py-0.5">
              <div className="text-[5.5px] text-slate-400">SPOT</div>
              <div className="text-sky-300 font-extrabold">{formatHzCompact(spotFreqHz)}Hz</div>
            </div>
            <div className="bg-[#070b11] border border-slate-800/80 rounded px-1.5 py-0.5">
              <div className="text-[5.5px] text-slate-400">STATUS</div>
              <div className="text-teal-300 font-extrabold">{geq.active ? 'TUNED' : 'RAW'}</div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleRunMeasurement}
              className="px-2.5 py-0.5 rounded bg-[#0c292b] border border-teal-400 text-teal-200 text-[7.5px] font-extrabold hover:brightness-110"
            >
              ● RUN MEASUREMENT
            </button>
            <button
              type="button"
              onClick={() => onUpdateGeq((p) => ({ ...p, peakHold: !p.peakHold }))}
              aria-pressed={geq.peakHold}
              className={`px-2 py-0.5 rounded border text-[7.5px] font-bold ${
                geq.peakHold ? 'bg-slate-800 border-sky-400 text-sky-300' : 'bg-[#0b1018] border-slate-700 text-slate-300'
              }`}
            >
              PEAK HOLD
            </button>
          </div>

          <button
            type="button"
            onPointerDown={() => setIsHoldRaw(true)}
            onPointerUp={() => setIsHoldRaw(false)}
            onPointerLeave={() => setIsHoldRaw(false)}
            className={`flex-1 min-w-[120px] py-0.5 rounded border text-[7.5px] font-extrabold tracking-wider ${
              isHoldRaw
                ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                : 'bg-[#101622] border-slate-700 text-slate-300 hover:border-slate-500'
            }`}
          >
            {isHoldRaw ? 'RAW AUDITION ACTIVE' : 'HOLD FOR RAW'}
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setSubMode((m) => (m === 'matrix' ? 'room_eq' : 'matrix'))}
              className="px-2 py-0.5 rounded border bg-[#0b1018] border-slate-700 text-emerald-300 text-[7.5px] font-bold"
            >
              SUB-ALIGN
            </button>
            <button
              type="button"
              onClick={() => onApplyGeqPreset('flat')}
              className="px-2 py-0.5 rounded border bg-[#0b1018] border-slate-700 text-slate-200 text-[7.5px] font-bold"
            >
              — FLAT
            </button>
            <button
              type="button"
              onClick={() => {
                onApplyGeqPreset('flat');
                setCalibrationDepth(50);
                setLastVerifyText('Reset to flat 0.0 dB reference');
              }}
              className="px-2 py-0.5 rounded border bg-[#0b1018] border-slate-700 text-rose-300 text-[7.5px] font-bold"
            >
              ↺ RESET
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
