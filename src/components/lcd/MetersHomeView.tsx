import React, { useEffect, useRef, useState } from 'react';
import { CH_15_EQ_FREQS, CH_15_NODE_COLORS } from '../../data/consolePresets';
import { MixerChannel, ProQBand } from '../../types/mixer';
import { evalProQBandDb, formatHzCompact } from '../../utils/dspMath';
import { audioEngine } from '../../audio/audioEngine';

export interface MeterTickPayload {
  tpDb: string;
  lufsStr: string;
  isClip: boolean;
  masterLevelPct: number;
  selectedInPct: number;
  selectedOutPct: number;
  selectedGrPct: number;
  chLevels: Map<number, number>;
  chGrs: Map<number, number>;
}

interface MetersHomeViewProps {
  channels: MixerChannel[];
  proQBands: ProQBand[];
  selectedProQIdx: number;
  selectedChannel: MixerChannel;
  onSelectProQBand: (idx: number) => void;
  onUpdateProQBand: (idx: number, patch: Partial<ProQBand>) => void;
  onSelectChannel: (chId: number) => void;
  onUpdateCh15Band: (chId: number, bandIdx: number, gainDb: number) => void;
  onResetCh15Flat: (chId: number) => void;
  onUpdateGeqBand: (idx: number, db: number) => void;
  geqBands: number[];
  geqActive: boolean;
  onSelectGeqBand: (idx: number) => void;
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
  geqBands,
  geqActive,
  onSelectGeqBand,
  registerTick,
}) => {
  const [topRightMode, setTopRightMode] = useState<'ir_phase' | 'proq_rta'>('ir_phase');
  const [bottomEqMode, setBottomEqMode] = useState<'ch15' | 'geq31'>('ch15');
  const [selected15Idx, setSelected15Idx] = useState<number>(5);

  const bridgeBarRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const tpRef = useRef<HTMLSpanElement | null>(null);
  const lufsRef = useRef<HTMLSpanElement | null>(null);
  const proqCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bottomCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const peakHoldRef = useRef<number[]>(new Array(31).fill(0));
  const dragProQRef = useRef(false);
  const drag15IdxRef = useRef<number | null>(null);
  const dragGeqRef = useRef(false);

  const propsRef = useRef({
    proQBands,
    selectedProQIdx,
    selectedChannel,
    geqBands,
    geqActive,
    topRightMode,
    bottomEqMode,
    selected15Idx,
  });
  propsRef.current = {
    proQBands,
    selectedProQIdx,
    selectedChannel,
    geqBands,
    geqActive,
    topRightMode,
    bottomEqMode,
    selected15Idx,
  };

  const drawIrPhase = (ctx: CanvasRenderingContext2D, cw: number, ch: number) => {
    ctx.fillStyle = '#070b11';
    ctx.fillRect(0, 0, cw, ch);

    const splitY = Math.floor(ch * 0.38);
    const irH = splitY - 4;
    const phaTop = splitY + 4;
    const phaH = ch - phaTop - 12;

    const waveData = audioEngine.masterTimeData;
    const isRunning = Boolean(audioEngine.masterAnalyser && audioEngine.isAudioRunning);
    if (isRunning && audioEngine.masterAnalyser) {
      audioEngine.masterAnalyser.getFloatTimeDomainData(waveData);
    }

    // --- TOP PANE: IMPULSE RESPONSE (LIN) ---
    ctx.save();
    ctx.strokeStyle = 'rgba(148,163,184,0.12)';
    ctx.lineWidth = 1;
    const irZeroY = irH * 0.5;
    [-100, -50, 0, 50, 100].forEach((pct) => {
      const y = irZeroY - (pct / 100) * (irH * 0.44);
      ctx.beginPath();
      ctx.moveTo(26, y);
      ctx.lineTo(cw - 6, y);
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 6.5px monospace';
      ctx.fillText(`${pct}%`, 2, y + 2.5);
    });

    const irPlotLeft = 26;
    const irPlotW = cw - 32;
    for (let ms = -40; ms <= 40; ms += 5) {
      const x = irPlotLeft + ((ms + 40) / 80) * irPlotW;
      ctx.strokeStyle = ms === 0 ? 'rgba(239,68,68,0.85)' : 'rgba(148,163,184,0.1)';
      ctx.lineWidth = ms === 0 ? 1.4 : 1;
      ctx.beginPath();
      ctx.moveTo(x, 2);
      ctx.lineTo(x, irH);
      ctx.stroke();
      ctx.fillStyle = ms === 0 ? '#ef4444' : '#94a3b8';
      ctx.font = ms === 0 ? '800 7px monospace' : '700 6.5px monospace';
      ctx.fillText(ms === 0 ? '0.00' : String(ms), x - 6, irH + 2);
    }

    // Green Impulse Response trace
    ctx.beginPath();
    const peakOffsetMs = 0;
    const energy = isRunning
      ? Math.min(1.0, 0.72 + Math.abs(waveData[0] || 0) * 1.4)
      : 0.96;
    for (let px = 0; px <= irPlotW; px++) {
      const ms = -40 + (px / irPlotW) * 80;
      const dist = ms - peakOffsetMs;
      let amp = 0;
      if (Math.abs(dist) < 1.2) {
        amp = Math.exp(-dist * dist * 18) * Math.cos(dist * 12) * energy;
      } else if (isRunning) {
        const sIdx = Math.min(waveData.length - 1, Math.floor((px / irPlotW) * waveData.length));
        amp = waveData[sIdx] * 0.18 * Math.exp(-Math.abs(dist) * 0.08);
      }
      const x = irPlotLeft + px;
      const y = irZeroY - amp * (irH * 0.45);
      if (px === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 8px monospace';
    ctx.fillText('IMPULSE RESPONSE (LIN)  Đỉnh: 0.00 ms', 30, 11);
    ctx.restore();

    // Divider line
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, splitY + 2);
    ctx.lineTo(cw, splitY + 2);
    ctx.stroke();

    // --- BOTTOM PANE: PHA (Phase) ---
    ctx.save();
    const phaZeroY = phaTop + phaH * 0.5;
    for (let deg = -180; deg <= 180; deg += 30) {
      const y = phaZeroY - (deg / 180) * (phaH * 0.46);
      ctx.strokeStyle = deg === 0 ? 'rgba(148,163,184,0.28)' : 'rgba(148,163,184,0.09)';
      ctx.beginPath();
      ctx.moveTo(26, y);
      ctx.lineTo(cw - 6, y);
      ctx.stroke();
      if (deg % 60 === 0 || deg === 30 || deg === -30) {
        ctx.fillStyle = '#94a3b8';
        ctx.font = '700 6.5px monospace';
        ctx.fillText(String(deg), 3, y + 2.5);
      }
    }

    const phaFreqs = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
    phaFreqs.forEach((f) => {
      const x = irPlotLeft + ((Math.log10(f) - Math.log10(20)) / 3) * irPlotW;
      ctx.strokeStyle = 'rgba(148,163,184,0.09)';
      ctx.beginPath();
      ctx.moveTo(x, phaTop);
      ctx.lineTo(x, phaTop + phaH);
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 6.5px monospace';
      ctx.fillText(f >= 1000 ? `${f / 1000}k` : String(f), x - 6, ch - 2);
    });

    const sel = propsRef.current.selectedChannel;
    const eq15 = sel.eq15Gains || [];
    ctx.beginPath();
    for (let px = 0; px <= irPlotW; px += 2) {
      const f = 20 * Math.pow(10, (px / irPlotW) * 3);
      let phaseDeg = 0;
      if (sel.eqOn) {
        eq15.forEach((g, idx) => {
          if (Math.abs(g) < 0.05) return;
          const fc = CH_15_EQ_FREQS[idx];
          const oct = Math.log2(f / fc);
          phaseDeg += -g * 5.2 * (oct / (1 + oct * oct * 1.4));
        });
      }
      if (sel.hpfOn && f < sel.hpfFreq * 2) {
        phaseDeg += Math.min(75, Math.max(0, (1 - f / (sel.hpfFreq * 2)) * 55));
      }
      if (isRunning) {
        const wIdx = Math.min(waveData.length - 1, Math.floor((px / irPlotW) * waveData.length));
        phaseDeg += waveData[wIdx] * 6;
      }
      phaseDeg = Math.max(-175, Math.min(175, phaseDeg));
      const x = irPlotLeft + px;
      const y = phaZeroY - (phaseDeg / 180) * (phaH * 0.46);
      if (px === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 8px monospace';
    ctx.fillText('PHA (Phase)', 30, phaTop + 10);
    ctx.restore();
  };

  const drawProQ = () => {
    const cvs = proqCanvasRef.current;
    if (!cvs) return;
    const rect = cvs.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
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

    if (propsRef.current.topRightMode === 'ir_phase') {
      drawIrPhase(ctx, cw, ch);
      return;
    }

    const bg = ctx.createLinearGradient(0, 0, 0, ch);
    bg.addColorStop(0, '#070a10');
    bg.addColorStop(1, '#0c111b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);

    const { proQBands: bands, selectedProQIdx: selIdx } = propsRef.current;
    const xFromFreq = (f: number) => ((Math.log10(Math.max(20, Math.min(20000, f))) - Math.log10(20)) / 3) * cw;
    const yFromDb = (db: number) => ch * 0.5 - (db / 18) * (ch * 0.42);

    ctx.strokeStyle = 'rgba(148,163,184,0.1)';
    ctx.lineWidth = 1;
    [30, 50, 100, 200, 500, 1000, 2000, 5000, 10000].forEach((f) => {
      const x = xFromFreq(f);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, ch - 12);
      ctx.stroke();
      ctx.fillStyle = '#64748b';
      ctx.font = '700 8px monospace';
      ctx.fillText(f >= 1000 ? `${f / 1000}k` : String(f), x + 2, ch - 3);
    });
    [-12, -6, 0, 6, 12].forEach((db) => {
      const y = yFromDb(db);
      ctx.strokeStyle = db === 0 ? 'rgba(148,163,184,0.3)' : 'rgba(148,163,184,0.08)';
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(cw, y);
      ctx.stroke();
    });

    const barW = cw / 31;
    const fft = audioEngine.masterFft;
    if (audioEngine.masterAnalyser && audioEngine.isAudioRunning) {
      audioEngine.masterAnalyser.getByteFrequencyData(fft);
    }
    const sr = audioEngine.sampleRate;
    for (let i = 0; i < 31; i++) {
      const freq = 20 * Math.pow(1000, i / 30);
      let norm = 0.08;
      if (audioEngine.isAudioRunning && audioEngine.masterAnalyser) {
        const bin = Math.min(fft.length - 1, Math.max(1, Math.round((freq / (sr / 2)) * fft.length)));
        norm = fft[bin] / 255;
      }
      peakHoldRef.current[i] = Math.max(norm, (peakHoldRef.current[i] || 0) * 0.988);
      const bh = Math.max(2, norm * (ch - 14) * 0.86);
      const bx = i * barW + 1;
      const bw = Math.max(2, barW - 2.2);
      ctx.fillStyle = 'rgba(56,189,248,0.28)';
      ctx.fillRect(bx, ch - 12 - bh, bw, bh);

      const py = ch - 12 - peakHoldRef.current[i] * (ch - 14) * 0.86;
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(bx, py, bw, 1.5);
    }

    const zeroY = yFromDb(0);
    bands.forEach((b) => {
      ctx.beginPath();
      ctx.moveTo(0, zeroY);
      for (let px = 0; px <= cw; px += 4) {
        const f = 20 * Math.pow(10, (px / cw) * 3);
        const y = yFromDb(evalProQBandDb(b, f));
        ctx.lineTo(px, y);
      }
      ctx.lineTo(cw, zeroY);
      ctx.closePath();
      ctx.fillStyle = b.fill;
      ctx.fill();
    });

    ctx.beginPath();
    for (let px = 0; px <= cw; px += 3) {
      const f = 20 * Math.pow(10, (px / cw) * 3);
      let totalDb = 0;
      bands.forEach((b) => {
        totalDb += evalProQBandDb(b, f);
      });
      const y = yFromDb(totalDb);
      if (px === 0) ctx.moveTo(px, y);
      else ctx.lineTo(px, y);
    }
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 2;
    ctx.stroke();

    const waveData = audioEngine.masterTimeData;
    const isRunning = Boolean(audioEngine.masterAnalyser && audioEngine.isAudioRunning);
    if (isRunning && audioEngine.masterAnalyser) {
      audioEngine.masterAnalyser.getFloatTimeDomainData(waveData);
    }
    ctx.save();
    ctx.beginPath();
    const stepSamples = Math.max(1, Math.floor(waveData.length / Math.max(64, cw)));
    let firstPt = true;
    for (let px = 0; px <= cw; px += 2) {
      const sIdx = Math.min(waveData.length - 1, Math.floor((px / cw) * (waveData.length - stepSamples)));
      const sample = isRunning ? waveData[sIdx] : 0;
      const wy = zeroY - Math.max(-1, Math.min(1, sample * 1.45)) * (ch * 0.44);
      if (firstPt) {
        ctx.moveTo(px, wy);
        firstPt = false;
      } else {
        ctx.lineTo(px, wy);
      }
    }
    ctx.strokeStyle = isRunning ? '#34d399' : 'rgba(52, 211, 153, 0.35)';
    ctx.lineWidth = isRunning ? 1.5 : 1;
    ctx.stroke();
    ctx.restore();

    bands.forEach((b, idx) => {
      const x = xFromFreq(b.freq);
      const y = yFromDb(b.gain);
      const active = idx === selIdx;
      if (b.halo || active) {
        ctx.beginPath();
        ctx.arc(x, y, active ? 10 : 7.5, 0, Math.PI * 2);
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(x, y, active ? 5 : 4, 0, Math.PI * 2);
      ctx.fillStyle = b.color;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    });
  };

  const drawBottomEq = () => {
    const cvs = bottomCanvasRef.current;
    if (!cvs) return;
    const rect = cvs.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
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

    ctx.fillStyle = '#06080d';
    ctx.fillRect(0, 0, cw, ch);

    if (propsRef.current.bottomEqMode === 'geq31') {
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
        ctx.fillStyle = active
          ? GEQ_RAINBOW_COLORS[Math.min(GEQ_RAINBOW_COLORS.length - 1, Math.floor((i / 31) * GEQ_RAINBOW_COLORS.length))]
          : '#475569';
        if (db !== 0) {
          const top = Math.min(midY, y);
          const barH = Math.max(2, Math.abs(y - midY));
          ctx.globalAlpha = 0.35;
          ctx.fillRect(x - stepX * 0.28, top, stepX * 0.56, barH);
          ctx.globalAlpha = 1;
        }
        if (i % 2 === 0) {
          ctx.fillStyle = '#94a3b8';
          ctx.font = '700 7px monospace';
          ctx.fillText(GEQ_31_LABELS[i], x - 6, ch - 3);
        }
      }
      ctx.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.strokeStyle = active ? '#38bdf8' : '#64748b';
      ctx.lineWidth = 2;
      ctx.stroke();
      pts.forEach((p, i) => {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
        ctx.fillStyle = GEQ_RAINBOW_COLORS[Math.min(GEQ_RAINBOW_COLORS.length - 1, Math.floor((i / 31) * GEQ_RAINBOW_COLORS.length))];
        ctx.fill();
      });
      return;
    }

    // Image 1 Style: Full-Width 15-Node Rainbow Per-Channel Parametric EQ
    const { selectedChannel: selCh, selected15Idx: selNodeIdx } = propsRef.current;
    const gains = selCh.eq15Gains && selCh.eq15Gains.length === 15 ? selCh.eq15Gains : new Array(15).fill(0);
    const padLeft = 32;
    const padRight = 14;
    const padTop = 10;
    const padBot = 14;
    const plotW = cw - padLeft - padRight;
    const plotH = ch - padTop - padBot;

    const yFromDb = (db: number) => padTop + ((8 - db) / 28) * plotH; // +8dB top to -20dB bottom
    const xForNode = (i: number) => padLeft + ((i + 0.35) / 15.2) * plotW;

    // dB Grid (6dB, 0dB, -6dB, -12dB, -18dB)
    [6, 0, -6, -12, -18].forEach((db) => {
      const y = yFromDb(db);
      ctx.strokeStyle = db === 0 ? 'rgba(148,163,184,0.28)' : 'rgba(148,163,184,0.1)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(cw - padRight, y);
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 7.5px monospace';
      ctx.fillText(`${db}dB`, 3, y + 2.5);
    });

    // Vertical grid lines & freq labels
    CH_15_EQ_FREQS.forEach((f, idx) => {
      const x = xForNode(idx);
      ctx.strokeStyle = 'rgba(148,163,184,0.08)';
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, ch - padBot);
      ctx.stroke();
      if (idx % 2 === 0 || f >= 5000) {
        ctx.fillStyle = '#94a3b8';
        ctx.font = '700 7px monospace';
        const lbl = f >= 1000 ? `${f / 1000}kHz` : `${f}`;
        ctx.fillText(lbl, x - 9, ch - 3);
      }
    });

    // Bright green smooth spline curve (Image 1)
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
    ctx.strokeStyle = selCh.eqOn ? '#4ade80' : '#64748b';
    ctx.lineWidth = 2.2;
    if (selCh.eqOn) {
      ctx.shadowColor = '#22c55e';
      ctx.shadowBlur = 7;
    }
    ctx.stroke();
    ctx.restore();

    // 15 Glowing Rainbow Circular Numbered Nodes (1..15)
    pts.forEach((p, idx) => {
      const col = CH_15_NODE_COLORS[idx];
      const isSel = idx === selNodeIdx;
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, isSel ? 8.5 : 7, 0, Math.PI * 2);
      ctx.fillStyle = '#090d14';
      ctx.fill();
      ctx.lineWidth = isSel ? 2.4 : 1.8;
      ctx.strokeStyle = col;
      ctx.shadowColor = col;
      ctx.shadowBlur = isSel ? 10 : 5;
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 7.5px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(idx + 1), p.x, p.y + 0.5);
    });
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  };

  useEffect(() => {
    drawProQ();
    drawBottomEq();
  }, [proQBands, selectedProQIdx, selectedChannel, geqBands, geqActive, topRightMode, bottomEqMode, selected15Idx]);

  useEffect(() => {
    registerTick((info) => {
      if (tpRef.current) tpRef.current.textContent = info.tpDb;
      if (lufsRef.current) lufsRef.current.textContent = info.lufsStr;
      bridgeBarRefs.current.forEach((el, chId) => {
        const lvl = info.chLevels.get(chId) ?? 0;
        el.style.height = `${Math.max(4, Math.min(100, Math.round(lvl)))}%`;
      });
      drawProQ();
      drawBottomEq();
    });
    return () => registerTick(null);
  }, [registerTick]);

  const bridgeChannels = channels.filter((c) => (c.id >= 1 && c.id <= 16) || (c.id >= 33 && c.id <= 36) || c.isMaster);

  const handleProQPointer = (e: React.PointerEvent<HTMLCanvasElement>, isDown: boolean) => {
    if (topRightMode !== 'proq_rta') return;
    const cvs = proqCanvasRef.current;
    if (!cvs) return;
    const rect = cvs.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    const freq = Math.max(20, Math.min(20000, 20 * Math.pow(10, (x / rect.width) * 3)));
    const gain = Math.max(-15, Math.min(15, ((rect.height * 0.5 - y) / (rect.height * 0.42)) * 18));

    if (isDown) {
      let closestIdx = selectedProQIdx;
      let bestDist = 1e9;
      proQBands.forEach((b, idx) => {
        const bx = ((Math.log10(b.freq) - Math.log10(20)) / 3) * rect.width;
        const by = rect.height * 0.5 - (b.gain / 18) * (rect.height * 0.42);
        const d = Math.hypot(bx - x, by - y);
        if (d < bestDist) {
          bestDist = d;
          closestIdx = idx;
        }
      });
      onSelectProQBand(closestIdx);
      dragProQRef.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    } else if (dragProQRef.current) {
      onUpdateProQBand(selectedProQIdx, { freq, gain });
    }
  };

  const handleBottomPointer = (e: React.PointerEvent<HTMLCanvasElement>, isDown: boolean) => {
    const cvs = bottomCanvasRef.current;
    if (!cvs) return;
    const rect = cvs.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width - 1, e.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));

    if (bottomEqMode === 'geq31') {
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

    // 15-node Per-Channel EQ interaction
    const padLeft = 32;
    const padRight = 14;
    const padTop = 10;
    const padBot = 14;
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
    <div className="meters-dash-grid">
      <div className="meters-dash-row-top">
        {/* Top-Left: Channel & Bus Meter Bridge */}
        <div className="studio-lcd-panel">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[8.5px] font-extrabold text-amber-300 uppercase">
              Meter Bridge
            </span>
            <span className="text-[7.5px] font-mono-tech text-slate-400">
              CH01-16 • FX • LR
            </span>
          </div>
          <div className="flex-1 min-h-0 flex items-end gap-[2px] bg-[#04060a] border border-slate-800/80 rounded p-1">
            {bridgeChannels.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onSelectChannel(c.id)}
                title={`${c.code} ${c.name}`}
                aria-label={`Select meter ${c.code} ${c.name}`}
                className={`flex-1 h-full flex flex-col justify-end items-center rounded-sm p-0.5 cursor-pointer ${c.id === selectedChannel.id ? 'bg-sky-900/40 ring-1 ring-sky-400/60' : 'hover:bg-slate-800/40'}`}
              >
                <div className="w-full flex-1 bg-black/80 rounded-sm overflow-hidden flex flex-col justify-end">
                  <div
                    ref={(el) => {
                      if (el) bridgeBarRefs.current.set(c.id, el);
                      else bridgeBarRefs.current.delete(c.id);
                    }}
                    className="w-full bg-gradient-to-t from-emerald-500 via-yellow-400 to-red-500"
                    style={{ height: '8%' }}
                  />
                </div>
                <span className="text-[5.5px] font-mono-tech text-slate-400 mt-0.5 leading-none">
                  {c.isMaster ? 'LR' : c.id <= 16 ? c.id : c.code.replace('FX', 'F')}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Top-Right: Upgraded Pro-Q RTA -> Impulse Response (LIN) & Phase (Ảnh 3) + Pro-Q RTA toggle */}
        <div className="studio-lcd-panel">
          <div className="flex items-center justify-between mb-1 gap-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[8.5px] font-extrabold text-emerald-300 uppercase truncate">
                {topRightMode === 'ir_phase' ? 'PRO-Q RTA • IR & PHA' : 'Pro-Q RTA • Master Wave'}
              </span>
              <button
                type="button"
                onClick={() => setTopRightMode('ir_phase')}
                aria-pressed={topRightMode === 'ir_phase'}
                className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold ${topRightMode === 'ir_phase' ? 'active-green' : ''}`}
              >
                IR / PHASE
              </button>
              <button
                type="button"
                onClick={() => setTopRightMode('proq_rta')}
                aria-pressed={topRightMode === 'proq_rta'}
                className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold ${topRightMode === 'proq_rta' ? 'active-blue' : ''}`}
              >
                RTA WAVE
              </button>
            </div>
            <div className="flex items-center gap-2 text-[7.5px] font-mono-tech shrink-0">
              <span className="text-emerald-300">
                TP: <span ref={tpRef}>-14.2 dBTP</span>
              </span>
              <span className="text-sky-300">
                LUFS: <span ref={lufsRef}>-16.4</span>
              </span>
            </div>
          </div>
          <canvas
            ref={proqCanvasRef}
            data-testid="proq-canvas"
            className="w-full flex-1 min-h-0 rounded border border-slate-800 cursor-crosshair"
            onPointerDown={(e) => handleProQPointer(e, true)}
            onPointerMove={(e) => handleProQPointer(e, false)}
            onPointerUp={() => {
              dragProQRef.current = false;
            }}
            onWheel={(e) => {
              if (topRightMode !== 'proq_rta') return;
              e.preventDefault();
              const cur = proQBands[selectedProQIdx];
              if (!cur) return;
              const nextQ = Math.max(0.4, Math.min(12, cur.q + (e.deltaY < 0 ? 0.25 : -0.25)));
              onUpdateProQBand(selectedProQIdx, { q: nextQ });
            }}
          />
        </div>
      </div>

      {/* Bottom Full-Width Row: Stretched Per-Channel 15-Node EQ (Ảnh 1) / 31-Band Master GEQ */}
      <div className="meters-dash-row-bot">
        <div className="studio-lcd-panel">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
            <div className="flex items-center gap-2">
              <span className="text-[8.5px] font-extrabold text-emerald-300 uppercase">
                {bottomEqMode === 'ch15'
                  ? `EQ 15-BAND • ${selectedChannel.code} (${selectedChannel.name})`
                  : '31-Band Master GEQ'}
              </span>
              <button
                type="button"
                onClick={() => setBottomEqMode('ch15')}
                aria-pressed={bottomEqMode === 'ch15'}
                className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold ${bottomEqMode === 'ch15' ? 'active-green' : ''}`}
              >
                CH EQ (15-NODE)
              </button>
              <button
                type="button"
                onClick={() => setBottomEqMode('geq31')}
                aria-pressed={bottomEqMode === 'geq31'}
                className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold ${bottomEqMode === 'geq31' ? 'active-blue' : ''}`}
              >
                31-BAND MASTER GEQ
              </button>
            </div>

            <div className="flex items-center gap-2 text-[7px] font-mono-tech">
              {bottomEqMode === 'ch15' ? (
                <>
                  <span className="text-amber-300 font-bold">
                    NODE {selected15Idx + 1}: {formatHzCompact(CH_15_EQ_FREQS[selected15Idx])}Hz ({cur15Gain >= 0 ? '+' : ''}
                    {cur15Gain.toFixed(1)}dB)
                  </span>
                  <button
                    type="button"
                    onClick={() => onResetCh15Flat(selectedChannel.id)}
                    className="hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold text-rose-300"
                  >
                    FLAT {selectedChannel.code}
                  </button>
                </>
              ) : (
                <span className="text-slate-400">
                  Kéo trực tiếp để chỉnh • {geqActive ? 'ON' : 'BYPASS'}
                </span>
              )}
            </div>
          </div>
          <canvas
            ref={bottomCanvasRef}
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
  );
};
